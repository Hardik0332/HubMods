"""Decides when the Hub shows a dim clock instead of the deck."""

from __future__ import annotations

import ctypes

NO_SECONDS = 2


def _minutes(time: str) -> int:
    hours, minutes = time.split(":")
    return int(hours) * 60 + int(minutes)


def is_between(now: int, start: str, end: str) -> bool:
    """`now` in minutes since midnight. The span may pass midnight; equal times mean all day."""
    first, last = _minutes(start), _minutes(end)
    if first < last:
        return first <= now < last
    return now >= first or now < last


def time_text() -> str:
    """The time, written the way Windows is set to write it."""
    text = ctypes.create_unicode_buffer(80)
    ctypes.windll.kernel32.GetTimeFormatEx(None, NO_SECONDS, None, None, text, len(text))
    return text.value


class Idle:
    """Knows how long nobody has touched the deck."""

    def __init__(self, now: float) -> None:
        self._touched = now

    def touch(self, now: float) -> None:
        self._touched = now

    def wants_clock(self, now: float, minute: int, rule: dict) -> bool:
        """`rule` is the "clock" setting, `minute` the time of day in minutes."""
        if rule["when"] == "never" or now - self._touched < rule["after"] * 60:
            return False
        return rule["when"] == "always" or is_between(minute, rule["from"], rule["to"])
