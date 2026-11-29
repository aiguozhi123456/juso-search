"""Stopgap for the CPython Windows self-pipe busy-spin (gh-156333 / gh-156344).

On Windows asyncio builds the event loop's self-wakeup pipe as an emulated
``127.0.0.1`` ``socketpair()``. When that pair reaches EOF gracefully — host
suspend/resume, network-stack teardown, a VPN/AV filter resetting loopback
connections — the Proactor loop re-arms a ``recv`` that completes immediately
with ``b''`` and repeats forever: the process stays alive, pins a full CPU
core, logs nothing, and serves nothing. The Selector loop has the same
failure via a permanently-readable socket. Tracked upstream as
python/cpython#156333 (Proactor) and #156344 (Selector), with fix PRs
gh-156343 / gh-156345 pending; surfaced through stdio MCP servers as
modelcontextprotocol/python-sdk#3411, where one dead pair takes down every
idle asyncio server on the machine at once.

Until a fixed CPython ships, this module patches the two private self-pipe
read paths to rebuild the socketpair on EOF/error instead of spinning or
going deaf. Call :func:`install_selfpipe_guard` before the event loop is
created (``__main__.py`` does so at the top of ``main()``).

This pokes asyncio privates. Remove the module and its call site once the
minimum supported Python ships the upstream fix.
"""

from __future__ import annotations

import sys

if sys.platform == "win32":  # pragma: no branch - trivial platform gate
    import asyncio.proactor_events
    import asyncio.selector_events
    import signal
    import socket
    import threading

    # Originals captured at import time, before any patching: this module is
    # imported exactly once, so these are always the pristine implementations.
    _ORIG_LOOP_SELF_READING = asyncio.proactor_events.BaseProactorEventLoop._loop_self_reading
    _ORIG_READ_FROM_SELF = asyncio.selector_events.BaseSelectorEventLoop._read_from_self


def _patched() -> bool:
    """True when both loop classes currently carry the patched read paths."""
    if sys.platform != "win32":
        return False
    proactor = asyncio.proactor_events.BaseProactorEventLoop._loop_self_reading
    selector = asyncio.selector_events.BaseSelectorEventLoop._read_from_self
    return proactor is not _ORIG_LOOP_SELF_READING or selector is not _ORIG_READ_FROM_SELF


def _rebuild_self_pipe(loop, reason: str) -> None:
    """Swap ``loop``'s dead self-pipe socketpair for a fresh, healthy one.

    Shared by both loop types: create the new pair, re-point the signal
    wakeup fd (main thread only — the loops register it there), close the old
    sockets, then log one diagnostic line. Callers re-arm their own read on
    the new pair afterwards.
    """
    ssock, csock = socket.socketpair()
    ssock.setblocking(False)
    csock.setblocking(False)
    if threading.current_thread() is threading.main_thread():
        try:
            old_fd = loop._csock.fileno() if loop._csock is not None else -1
            previous = signal.set_wakeup_fd(csock.fileno())
            if previous not in (-1, old_fd):
                # The wakeup fd belonged to someone else; give it back rather
                # than silently stealing it.
                signal.set_wakeup_fd(previous)
        except (OSError, ValueError):
            pass
    old_ssock, old_csock = loop._ssock, loop._csock
    loop._ssock, loop._csock = ssock, csock
    if getattr(loop, "_self_reading_future", None) is not None:
        loop._self_reading_future = None
    old_ssock.close()
    old_csock.close()
    sys.stderr.write(
        f"juso-search: event loop self-pipe was dead ({reason}); rebuilt\n"
    )
    sys.stderr.flush()


def install_selfpipe_guard() -> bool:
    """Patch asyncio's self-pipe read paths on Windows.

    Returns True when the patch was applied, False when skipped (non-Windows
    platform, or the patch is already in place). Idempotent and safe to call
    before any event loop exists: patching the class methods applies to every
    loop created afterwards.
    """
    if sys.platform != "win32" or _patched():
        return False

    def _loop_self_reading(self, f=None):
        if (
            f is not None
            and not f.cancelled()
            and getattr(self, "_self_reading_future", None) is f
            and self._ssock is not None
            and self._csock is not None
        ):
            exc = f.exception()
            if isinstance(exc, OSError) or (exc is None and not f.result()):
                # Either the recv completed "successfully" with b'' (EOF) or
                # with an OSError. The stock code re-arms on the former
                # forever and goes deaf on the latter; both mean the pair is
                # dead, so rebuild and arm a fresh read.
                _rebuild_self_pipe(self, "EOF" if exc is None else repr(exc))
                f = None  # make the original arm a read on the new pair
        return _ORIG_LOOP_SELF_READING(self, f)

    def _read_from_self(self):
        if self._ssock is None or self._csock is None:
            return
        while True:
            try:
                data = self._ssock.recv(4096)
                if not data:
                    # EOF: the stock implementation just breaks, leaving the
                    # permanently-readable dead fd registered, which spins
                    # select(). Treat it as a dead pair and rebuild.
                    raise ConnectionResetError("self-pipe EOF")
                self._process_self_data(data)
            except InterruptedError:
                continue
            except BlockingIOError:
                break
            except OSError as exc:
                self._remove_reader(self._ssock.fileno())
                _rebuild_self_pipe(self, repr(exc))
                self._add_reader(self._ssock.fileno(), self._read_from_self)
                break

    asyncio.proactor_events.BaseProactorEventLoop._loop_self_reading = _loop_self_reading
    asyncio.selector_events.BaseSelectorEventLoop._read_from_self = _read_from_self
    return True
