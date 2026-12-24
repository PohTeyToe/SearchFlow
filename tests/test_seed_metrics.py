"""Ownership of seed_targets.json, using a copy of the script in a temporary folder.

Nothing real is touched: prometheus_client, the clock and the folder are synthetic.
"""

import importlib.util
import os
import shutil
import signal
import sys
import types
from pathlib import Path

import pytest

SCRIPT = Path(__file__).parents[1] / "scripts" / "seed_metrics.py"
PLACEHOLDER = b"[]\n"
OURS = b'[{"targets": ["host.docker.internal:9999"]}]'
OTHER = b'[{"targets": ["host.docker.internal:9998"]}]'
SIGNALS = [s for s in ("SIGINT", "SIGTERM", "SIGHUP") if hasattr(signal, s)]


class Metric:
    def __init__(self, *args, **kwargs):
        pass

    def labels(self, **kwargs):
        return self

    def inc(self, amount=1):
        pass

    def set(self, value):
        pass

    def observe(self, value):
        pass


class Clock:
    """Fake time module. Runs `action` once, at the first sleep."""

    def __init__(self, action=lambda: None):
        self.now = 1000.0
        self.sleeps = 0
        self.action = action

    def time(self):
        return self.now

    def sleep(self, seconds):
        self.now += seconds
        self.sleeps += 1
        if self.sleeps == 1:
            self.action()


@pytest.fixture
def load(tmp_path, monkeypatch):
    """Return a loader for independent copies of the script, like separate processes."""
    stub = types.ModuleType("prometheus_client")
    stub.Counter = stub.Gauge = stub.Histogram = stub.Summary = Metric
    stub.start_http_server = lambda port: None
    monkeypatch.setitem(sys.modules, "prometheus_client", stub)
    monkeypatch.setattr(sys, "argv", ["seed_metrics.py", "--duration", "30"])
    copy = tmp_path / "scripts" / "seed_metrics.py"
    copy.parent.mkdir()
    copy.write_bytes(SCRIPT.read_bytes())
    (tmp_path / "monitoring" / "prometheus").mkdir(parents=True)

    def _load(action=lambda: None):
        spec = importlib.util.spec_from_file_location("seed_metrics_copy", copy)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        module.time = Clock(action)
        return module

    # Start from Python's defaults, whatever the test runner inherited
    previous = {}
    for name in SIGNALS:
        default = signal.default_int_handler if name == "SIGINT" else signal.SIG_DFL
        previous[name] = signal.signal(getattr(signal, name), default)
    yield _load
    for name, handler in previous.items():
        signal.signal(getattr(signal, name), handler)


@pytest.fixture
def target(tmp_path, load):
    path = tmp_path / "monitoring" / "prometheus" / "seed_targets.json"
    path.write_bytes(PLACEHOLDER)
    return path


def folder(target):
    return sorted(p.name for p in target.parent.iterdir())


def assert_restored(target):
    assert target.read_bytes() == PLACEHOLDER
    assert folder(target) == [target.name]


def send(name):
    """Raise a real signal, but never one that would kill the test process."""
    number = getattr(signal, name)
    handler = signal.getsignal(number)
    if not callable(handler) or handler is signal.default_int_handler:
        pytest.fail(f"{name} would interrupt the test run")
    signal.raise_signal(number)


@pytest.mark.parametrize("original", [PLACEHOLDER, b"[]\r\n"])
def test_placeholder_is_restored_exactly(load, target, capsys, original):
    target.write_bytes(original)
    os.chmod(target, 0o640)
    os.utime(target, ns=(10**18, 10**18))
    before = target.stat()
    seen = []
    load(lambda: seen.append(target.read_bytes())).main()
    after = target.stat()
    assert seen == [OURS]
    assert target.read_bytes() == original
    assert (after.st_mode, after.st_mtime_ns) == (before.st_mode, before.st_mtime_ns)
    assert folder(target) == [target.name]
    assert "restored to the placeholder" in capsys.readouterr().out


def test_absent_file_is_absent_again(load, target, capsys):
    target.unlink()
    seen = []
    load(lambda: seen.append(target.read_bytes())).main()
    assert seen == [OURS]
    assert folder(target) == []
    assert "removed, shutting down" in capsys.readouterr().out


@pytest.mark.parametrize("failing_call", [1, 2])
def test_print_failure_still_restores(load, target, failing_call):
    seed = load()
    calls = []

    def broken_print(*args, **kwargs):
        calls.append(args)
        if len(calls) == failing_call:
            raise BrokenPipeError

    seed.print = broken_print
    with pytest.raises(BrokenPipeError):
        seed.main()
    assert_restored(target)


@pytest.mark.parametrize("content", [b"", b"[]", b"[]\n\n", OURS, OTHER])
def test_unexpected_file_is_refused(load, target, content):
    target.write_bytes(content)
    with pytest.raises(SystemExit, match="Refusing"):
        load().main()
    assert target.read_bytes() == content
    assert folder(target) == [target.name]


def test_symlink_is_refused(load, target, tmp_path):
    real = tmp_path / "elsewhere.json"
    real.write_bytes(PLACEHOLDER)
    target.unlink()
    target.symlink_to(real)
    with pytest.raises(SystemExit, match="Refusing"):
        load().main()
    assert target.is_symlink()
    assert real.read_bytes() == PLACEHOLDER
    assert folder(target) == [target.name]


def test_directory_is_refused(load, target):
    target.unlink()
    target.mkdir()
    with pytest.raises(SystemExit, match="Refusing"):
        load().main()
    assert target.is_dir()
    assert folder(target) == [target.name]


@pytest.mark.parametrize("start", [PLACEHOLDER, None])
def test_second_run_with_the_same_payload_is_refused(load, target, start):
    if start is None:
        target.unlink()
    seen = []

    def second_run():
        with pytest.raises(SystemExit, match="Refusing"):
            load().main()
        seen.append(target.read_bytes())

    load(second_run).main()
    assert seen == [OURS]
    if start is None:
        assert folder(target) == []
    else:
        assert_restored(target)


@pytest.mark.parametrize("content", [OURS, OTHER, PLACEHOLDER])
@pytest.mark.parametrize("start", [PLACEHOLDER, None])
def test_replacement_during_the_run_is_left_alone(
    load, target, capsys, start, content
):
    if start is None:
        target.unlink()

    def replace():
        new = target.with_name("new")
        new.write_bytes(content)
        os.replace(new, target)

    load(replace).main()
    assert target.read_bytes() == content
    assert folder(target) == [target.name]
    assert "left alone" in capsys.readouterr().out


def test_rewrite_in_place_with_the_same_payload_is_left_alone(load, target):
    def rewrite():
        target.write_bytes(OURS)
        os.utime(target, ns=(10**18, 10**18))  # do not depend on clock resolution

    load(rewrite).main()
    assert target.read_bytes() == OURS
    assert folder(target) == [target.name]


def test_deletion_during_the_run_is_left_alone(load, target):
    load(target.unlink).main()
    assert folder(target) == []


def test_losing_the_hold_never_deletes_the_tracked_file(load, target):
    hold = target.with_name("seed_targets.json.hold")
    with pytest.raises(FileNotFoundError):
        load(lambda: shutil.rmtree(hold)).main()
    assert target.read_bytes() == OURS


@pytest.mark.parametrize("name", SIGNALS)
def test_signal_while_running_stops_and_restores(load, target, name):
    seed = load(lambda: send(name))
    seed.main()
    assert seed.time.sleeps == 1
    assert_restored(target)


@pytest.mark.parametrize("name", SIGNALS)
def test_signals_during_setup_and_cleanup_do_not_interrupt_them(
    load, target, monkeypatch, name
):
    real_replace = os.replace
    moves = []

    def interrupted_replace(src, dst):
        send(name)
        real_replace(src, dst)
        send(name)
        moves.append(dst)

    monkeypatch.setattr(os, "replace", interrupted_replace)
    seed = load()
    seed.main()
    assert moves == [target, target]
    assert seed.time.sleeps == 0
    assert_restored(target)


def test_ignored_signal_stays_ignored(load, target):
    signal.signal(signal.SIGINT, signal.SIG_IGN)
    load().main()
    assert signal.getsignal(signal.SIGINT) == signal.SIG_IGN
    assert_restored(target)


@pytest.mark.parametrize("start", [PLACEHOLDER, None])
def test_interrupted_write_never_reaches_the_target(load, target, monkeypatch, start):
    if start is None:
        target.unlink()

    def partial_write(path, text):
        path.write_bytes(text[:5].encode())
        raise OSError("disk full")

    monkeypatch.setattr(Path, "write_text", partial_write)
    with pytest.raises(OSError, match="disk full"):
        load().main()
    if start is None:
        assert folder(target) == []
    else:
        assert_restored(target)


def test_hold_left_by_a_killed_run_is_refused_and_named(load, target):
    hold = target.with_name("seed_targets.json.hold")
    hold.mkdir()
    target.write_bytes(OURS)
    with pytest.raises(SystemExit) as refusal:
        load().main()
    assert str(hold) in str(refusal.value)
    assert target.read_bytes() == OURS
    assert hold.is_dir()
