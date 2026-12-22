"""Other screens that show the deck in their browser: Echo Show, tablets, phones.

A deck can start programs on this PC, so a screen has to be allowed once. It
shows a code, the window shows the same code, and the user compares them. The
screen then keeps a secret, of which only a fingerprint is saved here.
"""

from __future__ import annotations

import hashlib
import logging
import secrets
import time
from collections.abc import Callable
from dataclasses import dataclass, field

log = logging.getLogger("hubmods.screens")

WAITING_AT_MOST = 5
GONE_SECONDS = 10  # a waiting screen asks every two seconds

KINDS = (  # what the browser calls itself, and what people call it
    ("Kepler", "Echo Show"), ("; AEO", "Echo Show"), ("Silk", "Echo Show or Fire tablet"), ("iPad", "iPad"),
    ("iPhone", "iPhone"), ("Android", "Android device"), ("CrOS", "Chromebook"), ("Macintosh", "Mac or iPad"),
    ("Windows", "Windows PC"), ("Linux", "Linux device"),
)  # fmt: skip


def name_for(agent: str) -> str:
    return next((name for sign, name in KINDS if sign in agent), "Browser")


def _fingerprint(secret: str) -> str:
    return hashlib.sha256(secret.encode()).hexdigest()


@dataclass
class _Waiting:
    name: str
    code: str
    seen: float
    answer: str | None = None  # the secret to keep, or "" if refused


@dataclass
class Screens:
    known: list[dict]  # {id, name, key}
    save: Callable[[list[dict]], None]
    clock: Callable[[], float] = time.monotonic
    _waiting: dict[str, _Waiting] = field(default_factory=dict)  # by the ticket the screen got

    # ---- for the screen

    def ask(self, agent: str) -> tuple[str, str] | None:
        """(ticket, code) for a new screen, or None if too many are waiting."""
        self._clean()
        if len(self._waiting) >= WAITING_AT_MOST:
            return None
        taken = {each.code for each in self._waiting.values()}
        code = next(code for code in iter(lambda: f"{secrets.randbelow(10000):04}", None) if code not in taken)
        ticket = secrets.token_urlsafe(24)
        self._waiting[ticket] = _Waiting(name_for(agent), code, self.clock())
        log.info("a new screen (%s) asks to show the deck", name_for(agent))
        return ticket, code

    def answer(self, ticket: str) -> str | None:
        """The secret once the screen is allowed, "" if it is not wanted, None while undecided."""
        self._clean()
        waiting = self._waiting.get(ticket)
        if waiting is None:
            return ""
        waiting.seen = self.clock()
        if waiting.answer is not None:
            del self._waiting[ticket]
        return waiting.answer

    def find(self, secret: str) -> str | None:
        """The id of the allowed screen that keeps this secret."""
        key = _fingerprint(secret)
        return next((each["id"] for each in self.known if secrets.compare_digest(each["key"], key)), None)

    # ---- for the window

    @property
    def waiting(self) -> list[dict]:
        self._clean()
        return [{"code": each.code, "name": each.name} for each in self._waiting.values() if each.answer is None]

    def allow(self, code: str) -> None:
        for waiting in self._waiting.values():
            if waiting.code == code and waiting.answer is None:
                waiting.answer = secrets.token_urlsafe(32)
                screen = {"id": secrets.token_hex(4), "name": waiting.name, "key": _fingerprint(waiting.answer)}
                self.known = [*self.known, screen]
                self.save(self.known)
                log.info("allowed a new screen: %s", waiting.name)

    def refuse(self, code: str) -> None:
        for waiting in self._waiting.values():
            if waiting.code == code and waiting.answer is None:
                waiting.answer = ""

    def forget(self, id: str) -> None:
        self.known = [each for each in self.known if each["id"] != id]
        self.save(self.known)

    def _clean(self) -> None:
        now = self.clock()
        self._waiting = {t: each for t, each in self._waiting.items() if now - each.seen < GONE_SECONDS}
