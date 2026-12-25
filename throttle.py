"""Slows down password guessing. Same rules as HonLib's access.py."""

import ipaddress
import threading
import time


class Throttle:
    """Makes repeated wrong guesses from one address wait, longer each time.

    Kept in memory: a restart forgets it, which costs a guesser nothing useful
    and lets a locked-out owner back in.
    """

    FREE = 5
    FIRST_WAIT = 5
    LONGEST_WAIT = 300
    FORGET_AFTER = 3600
    LIMIT = 5000

    def __init__(self, clock=time.monotonic):
        self._clock = clock
        self._lock = threading.Lock()
        self._tries = {}  # key -> (count, when the last one was, when the next may be)

    @staticmethod
    def key(address):
        try:
            ip = ipaddress.ip_address(address or "")
        except ValueError:
            return address or ""
        ip = getattr(ip, "ipv4_mapped", None) or ip
        # One IPv6 household or phone holds a whole /64 of addresses.
        return str(ip) if ip.version == 4 else str(ipaddress.ip_network((ip, 64), strict=False))

    def attempt(self, address):
        """Seconds to wait, or 0 to go ahead. Going ahead counts as a wrong
        guess until `passed` says otherwise, so guesses made at the same moment
        can't all slip through."""
        key, now = self.key(address), self._clock()
        with self._lock:
            count, last, until = self._tries.get(key, (0, now, 0))
            if now < until:
                return int(until - now) + 1
            if now - last > self.FORGET_AFTER:
                count = 0
            count += 1
            wait = 0 if count < self.FREE else min(self.LONGEST_WAIT, self.FIRST_WAIT * 2 ** min(count - self.FREE, 10))
            self._tries.pop(key, None)
            self._tries[key] = (count, now, now + wait)
            while len(self._tries) > self.LIMIT:
                self._tries.pop(next(iter(self._tries)))
            return 0

    def passed(self, address):
        with self._lock:
            self._tries.pop(self.key(address), None)


def wait_text(seconds):
    if seconds < 90:
        return f"Too many wrong passwords. Try again in {seconds} second{'' if seconds == 1 else 's'}."
    return f"Too many wrong passwords. Try again in {round(seconds / 60)} minutes."
