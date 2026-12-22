"""Sends a Windows screen to the pages, as fast as each of them can draw.

A page confirms every picture it has drawn. Until then at most one more is under
way, and what changes meanwhile is collected. So a slow display gets fewer
pictures, but never old ones.

If the extra monitor is chosen (see virtual.py), it is part of the desktop only
while a display shows it, so that no window gets lost on it.
"""

from __future__ import annotations

import asyncio
import io
import logging
import struct
import time
from collections.abc import Callable
from dataclasses import dataclass, field

from PIL import Image, ImageChops

from . import display, virtual

log = logging.getLogger("hubmods.stream")

Box = tuple[int, int, int, int]  # left, top, right, bottom

UNDER_WAY = 2
QUICK, CALM = 1 / 30, 1 / 8  # seconds between looks, while something moves and otherwise
CALM_AFTER = 1.0
BLOCK = 16  # JPEG packs squares of this size
STILL = 0.4  # seconds without a change, after which the picture is sent once more, but sharp
SHARP = 92
PREVIEW = 0.5  # the preview in the window shows itself, so keep that slow
LOOK_AGAIN = 2.0  # for screens that were plugged in, removed or changed
HOLD = 0.1
AWAY = 20.0  # the extra monitor waits so long for a display that loads its page again
LARGEST = (1920, 1200)
NO_ROOM = (1024, 600)
NOT_THERE = 0.5  # seconds until the next look for a screen that is missing


@dataclass(eq=False)
class Viewer:
    """A page that shows the screen."""

    send: Callable[[bytes | dict], None]
    preview: bool = False
    room: tuple[int, int] = NO_ROOM  # its size in pixels
    under_way: int = 0
    changed: Box | None = None
    rough: Box | None = None  # sent in the chosen quality, but not yet sharp
    next_at: float = 0.0
    fingers: dict[int, int] = field(default_factory=dict)  # its own number: the one Windows knows


def join(a: Box | None, b: Box | None) -> Box | None:
    """The smallest box around both."""
    if a and b:
        return min(a[0], b[0]), min(a[1], b[1]), max(a[2], b[2]), max(a[3], b[3])
    return a or b


def whole_blocks(box: Box, size: tuple[int, int]) -> Box:
    """`box` with a margin, so that it covers whole blocks. Otherwise its edges leave traces."""
    low = [(at - BLOCK // 2) // BLOCK * BLOCK for at in box[:2]]
    high = [-(-(at + BLOCK // 2) // BLOCK) * BLOCK for at in box[2:]]
    return max(0, low[0]), max(0, low[1]), min(size[0], high[0]), min(size[1], high[1])


def pack(image: Image.Image, box: Box, quality: int) -> bytes:
    out = io.BytesIO()
    # Without mixing the colours of neighbours, coloured text stays sharp.
    image.crop(box).save(out, "JPEG", quality=quality, subsampling=0 if quality >= 80 else 2)
    left, top, right, bottom = box
    return struct.pack("<BB4H", 3, 0, left, top, right - left, bottom - top) + out.getvalue()


class ScreenStream:
    def __init__(self, choice: dict, windows=display, extra=virtual) -> None:
        self.choice = choice  # the "display" setting
        self.place: list[int] | None = None  # where the user put the extra monitor
        self.on_place: Callable[[list[int]], None] = lambda place: None
        self._extra = extra
        self._extra_on, self._extra_size = False, (0, 0)
        self.viewers: list[Viewer] = []
        self._windows = windows
        self._on = asyncio.Event()
        self._monitor: display.Monitor | None = None
        self._size = (0, 0)
        self._touch: display.Touch | None = None

    # ---- from the engine and the pages

    def turn(self, on: bool) -> None:
        if on:
            self._on.set()
        else:
            self._on.clear()

    def join(self, viewer: Viewer) -> None:
        self.viewers.append(viewer)
        if self._size[0]:
            viewer.send(self._about())
            viewer.changed = (0, 0, *self._size)

    def leave(self, viewer: Viewer) -> None:
        if viewer in self.viewers:
            self.viewers.remove(viewer)
            for number in list(viewer.fingers):
                self.finger(viewer, number, "up", 0, 0)

    @staticmethod
    def drawn(viewer: Viewer) -> None:
        viewer.under_way = max(0, viewer.under_way - 1)

    def finger(self, viewer: Viewer, number: int, kind: str, x: float, y: float) -> None:
        """`x` and `y` go from 0 to 1 across the picture."""
        monitor = self._monitor
        if monitor is None or not (self.choice["touch"] or kind == "up"):
            return
        if kind == "down":
            used = {each for other in self.viewers for each in other.fingers.values()}
            free = next((each for each in range(display.FINGERS) if each not in used), None)
            if free is None or number in viewer.fingers:
                return
            viewer.fingers[number] = free
        slot = viewer.fingers.get(number)
        if slot is None:
            return
        if kind == "up":
            del viewer.fingers[number]
        at = (
            monitor.left + min(monitor.width - 1, int(x * monitor.width)),
            monitor.top + min(monitor.height - 1, int(y * monitor.height)),
        )
        self._windows.thread.submit(self._pass_on, slot, kind, at)

    # ---- on the display thread

    def _pass_on(self, slot: int, kind: str, at: tuple[int, int]) -> None:
        if self._touch is None:
            self._touch = self._windows.Touch()
        self._touch.finger(slot, kind, at)

    def _hold(self) -> None:
        if self._touch:
            self._touch.hold()

    def _lift_all(self) -> None:
        if self._touch:
            self._touch.lift_all()

    def _arrange(self, wanted: str, room: tuple[int, int], watched: bool) -> display.Monitor | None:
        """The screen to show now. Adds the extra monitor to the desktop, or takes it away."""
        if wanted != virtual.EXTRA or not watched:
            self._put_away()
        if wanted != virtual.EXTRA:
            return display.choose(self._windows.monitors(), wanted)
        # Never another screen instead: the user did not choose to show that one.
        screen = self._extra.find() if watched and self._extra.ours() else None
        if screen is None:
            return None
        name, attached = screen
        size = self._extra.size_for(room)
        # Only when needed, or the user could not disconnect it or change its size in Windows.
        if not self._extra_on or (attached and size != self._extra_size):
            self._extra.turn_on(size, tuple(self.place or self._beside()))
        self._extra_on, self._extra_size = True, size
        return next((each for each in self._windows.monitors() if each.device == name), None)

    def _beside(self) -> tuple[int, int]:
        """To the right of all screens."""
        return max((each.left + each.width for each in self._windows.monitors()), default=0), 0

    def _put_away(self) -> None:
        if self._extra_on:
            self._extra_on = False
            self._extra.turn_off()

    def _tidy(self) -> None:
        """Puts away an extra monitor that is left from a HubMods that could not do it."""
        if self._extra.ours():
            self._extra.turn_off()

    def _look(self, grabber, before: Image.Image | None) -> tuple[Image.Image | None, Box | None]:
        """A new picture, and where it differs from the one before."""
        image = grabber.grab()
        if image is None:
            return None, None
        if before is None:
            return image, (0, 0, *image.size)
        return image, ImageChops.difference(image, before).getbbox()

    # ----

    async def _run(self, function, *arguments):
        return await asyncio.get_running_loop().run_in_executor(self._windows.thread, function, *arguments)

    def _about(self) -> dict:
        return {"t": "screen", "w": self._size[0], "h": self._size[1]}

    def _room(self) -> tuple[int, int]:
        rooms = [viewer.room for viewer in self.viewers if not viewer.preview] or [NO_ROOM]
        return tuple(min(largest, max(side)) for largest, side in zip(LARGEST, zip(*rooms)))

    async def run(self) -> None:
        """Until cancelled. Does nothing while turned off or while nobody looks."""
        holding = asyncio.create_task(self._keep_holding())
        try:
            await self._try(self._tidy)
            while True:
                await self._on.wait()
                try:
                    await self._show()
                finally:
                    self._monitor, self._size = None, (0, 0)
                    for viewer in self.viewers:
                        viewer.changed, viewer.rough, viewer.under_way = None, None, 0
                        viewer.fingers.clear()
                    await self._run(self._lift_all)
        finally:
            holding.cancel()

    async def _show(self) -> None:
        grabber, image, look_again, moved = None, None, 0.0, time.monotonic()
        seen = -AWAY  # when a display last showed it. The preview does not count
        problem = ""
        try:
            while self._on.is_set():
                started = time.monotonic()
                if any(not viewer.preview for viewer in self.viewers):
                    seen = started
                if not self.viewers and not self._extra_on:
                    await asyncio.sleep(CALM)
                    continue
                if started >= look_again or grabber is None:
                    look_again = started + LOOK_AGAIN
                    room, wanted = self._room(), self.choice["monitor"]
                    try:
                        monitor = await self._run(self._arrange, wanted, room, started - seen < AWAY)
                    except virtual.ScreenError as error:
                        monitor = None
                        if problem != str(error):
                            problem = str(error)
                            log.warning("the extra monitor: %s", problem)
                    if monitor is None:
                        if grabber:
                            await self._run(grabber.close)
                        grabber, image, self._monitor = None, None, None
                        await asyncio.sleep(NOT_THERE)
                        continue
                    if wanted == virtual.EXTRA and self.place != [monitor.left, monitor.top]:
                        self.place = [monitor.left, monitor.top]
                        self.on_place(self.place)
                    size = display.fit((monitor.width, monitor.height), room)
                    if grabber is None or (monitor, size) != (self._monitor, self._size):
                        if grabber:
                            await self._run(grabber.close)
                        grabber = await self._run(self._windows.Grabber, monitor, size)
                        self._monitor, self._size, image = monitor, size, None
                        log.info("showing %s, %d x %d as %d x %d", monitor.device, monitor.width, monitor.height, *size)
                        for viewer in self.viewers:
                            viewer.send(self._about())
                            viewer.changed = (0, 0, *size)
                new, box = await self._run(self._look, grabber, image)
                if new is not None:
                    image = new
                    if box:
                        moved = started
                        for viewer in self.viewers:
                            viewer.changed = join(viewer.changed, box)
                    await self._send(image, started, started - moved > STILL)
                pace = QUICK if started - moved < CALM_AFTER else CALM
                await asyncio.sleep(max(0.001, pace - (time.monotonic() - started)))
        finally:
            if grabber:
                await self._run(grabber.close)
            await self._try(self._put_away)

    async def _try(self, function) -> None:
        try:
            await self._run(function)
        except virtual.ScreenError as error:
            log.warning("the extra monitor: %s", error)

    async def _send(self, image: Image.Image, now: float, still: bool) -> None:
        packed: dict[tuple[Box, int], bytes] = {}
        for viewer in list(self.viewers):
            if viewer.under_way >= UNDER_WAY or now < viewer.next_at:
                continue
            if viewer.changed:
                box, quality = whole_blocks(viewer.changed, image.size), self.choice["quality"]
                viewer.rough = join(viewer.rough, box)
            elif still and viewer.rough and not viewer.preview:
                box, quality, viewer.rough = viewer.rough, SHARP, None
            else:
                continue
            viewer.changed = None
            viewer.under_way += 1
            if viewer.preview:
                viewer.next_at = now + PREVIEW
            if (box, quality) not in packed:
                packed[box, quality] = await self._run(pack, image, box, quality)
            viewer.send(packed[box, quality])

    async def _keep_holding(self) -> None:
        while True:
            await asyncio.sleep(HOLD)
            if any(viewer.fingers for viewer in self.viewers):
                await self._run(self._hold)
