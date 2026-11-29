"""Self-pipe guard: rebuilds the loop's self-pipe on EOF instead of spinning.

The rebuild tests exercise real asyncio loops with an injected EOF on the
self-pipe socketpair (``SHUT_WR`` on the write end leaves the read end
completing with ``b''``, the exact condition behind python/cpython#156333 /
#156344). They are Windows-only; the no-op contract runs everywhere.
"""

from __future__ import annotations

import asyncio
import socket
import sys
import threading
import time

import pytest

from juso_search import selfpipe_guard

WIN = sys.platform == "win32"


@pytest.fixture
def unpatched():
    """Force pristine asyncio read paths for the test, then restore the state.

    Other suites call ``main()`` in-process (exit-code tests), which installs
    the guard as a side effect; this keeps install/rebuild assertions
    order-independent.
    """
    if WIN:
        proactor_cls = asyncio.proactor_events.BaseProactorEventLoop
        selector_cls = asyncio.selector_events.BaseSelectorEventLoop
        saved = (proactor_cls._loop_self_reading, selector_cls._read_from_self)
        proactor_cls._loop_self_reading = selfpipe_guard._ORIG_LOOP_SELF_READING
        selector_cls._read_from_self = selfpipe_guard._ORIG_READ_FROM_SELF
    yield
    if WIN:
        proactor_cls._loop_self_reading, selector_cls._read_from_self = saved


def test_install_noop_off_windows(monkeypatch):
    monkeypatch.setattr(sys, "platform", "linux")
    assert selfpipe_guard.install_selfpipe_guard() is False
    assert selfpipe_guard._patched() is False


@pytest.mark.skipif(not WIN, reason="patches Windows asyncio internals")
def test_install_is_idempotent(unpatched):
    assert selfpipe_guard._patched() is False
    assert selfpipe_guard.install_selfpipe_guard() is True
    assert selfpipe_guard._patched() is True
    assert selfpipe_guard.install_selfpipe_guard() is False


def _induce_self_pipe_eof(loop, timeout: float = 5.0):
    """Kill the self-pipe's write end and wait until the loop rebuilds it."""
    old_ssock = loop._ssock
    loop._csock.shutdown(socket.SHUT_WR)
    deadline = time.monotonic() + timeout
    while loop._ssock is old_ssock:
        if time.monotonic() > deadline:
            raise AssertionError("self-pipe was not rebuilt within timeout")
        yield


def _assert_loop_alive_after_rebuild(loop):
    """A rebuilt pair must still deliver cross-thread wakeups (writes to _csock)."""
    fired = threading.Event()

    async def verify():
        loop.call_soon_threadsafe(fired.set)
        deadline = time.monotonic() + 5
        while not fired.is_set():
            if time.monotonic() > deadline:
                pytest.fail("loop stopped processing cross-thread wakeups after rebuild")
            await asyncio.sleep(0.01)

    loop.run_until_complete(verify())


@pytest.mark.skipif(not WIN, reason="Windows proactor internals")
def test_proactor_rebuilds_self_pipe_on_eof(capsys, unpatched):
    assert selfpipe_guard.install_selfpipe_guard() is True
    loop = asyncio.ProactorEventLoop()
    try:
        # run_forever itself arms the self-reading future (_run_forever_setup).

        async def induce():
            for _ in _induce_self_pipe_eof(loop):
                await asyncio.sleep(0.02)
            assert loop._ssock is not loop._csock  # sanity on the fresh pair

        loop.run_until_complete(induce())
        _assert_loop_alive_after_rebuild(loop)
    finally:
        loop.close()
    assert "rebuilt" in capsys.readouterr().err


@pytest.mark.skipif(not WIN, reason="Windows selector internals")
def test_selector_rebuilds_self_pipe_on_eof(capsys, unpatched):
    assert selfpipe_guard.install_selfpipe_guard() is True
    loop = asyncio.SelectorEventLoop()
    try:
        async def induce():
            for _ in _induce_self_pipe_eof(loop):
                await asyncio.sleep(0.02)

        loop.run_until_complete(induce())
        _assert_loop_alive_after_rebuild(loop)
    finally:
        loop.close()
    assert "rebuilt" in capsys.readouterr().err
