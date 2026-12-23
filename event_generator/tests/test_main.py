"""Tests for the CLI entry point: startup, and session continuity across rate windows."""

import ast
import random
import re
import signal
import subprocess
import sys
from itertools import chain
from pathlib import Path

import pytest
from click.testing import CliRunner
from src import main as main_module
from src.config import Config, cfg
from src.generator import EventGenerator
from src.publishers import Publisher

COMPONENT = Path(__file__).resolve().parent.parent


class FakeClock:
    """Stands in for the time module, so a one-second window takes no real time."""

    def __init__(self) -> None:
        self.now = 1000.0

    def time(self) -> float:
        return self.now

    def sleep(self, seconds: float) -> None:
        self.now += seconds


class FakePublisher(Publisher):
    """Records each event and the second it was published in."""

    def __init__(self, clock: FakeClock, stop_after: int | None = None, seconds_per_event: float = 0) -> None:
        self.clock = clock
        self.seconds_per_event = seconds_per_event
        self.stop_after = stop_after
        self.events: list[dict] = []
        self.windows: dict[float, int] = {}
        self.closed = False

    def publish(self, event: dict) -> None:
        self.events.append(event)
        assert len(self.events) <= 1000, "runaway: the rate limit never let the clock advance"
        self.windows[self.clock.now] = self.windows.get(self.clock.now, 0) + 1
        if len(self.events) == self.stop_after:
            main_module.signal_handler(signal.SIGTERM, None)
        self.clock.now += self.seconds_per_event

    def close(self) -> None:
        self.closed = True


class ScriptedGenerator:
    """Seven-event sessions that end in the booking."""

    def __init__(self) -> None:
        self.started = 0

    def generate_session(self):
        self.started += 1
        for kind in ["search", "click", "search", "click", "search", "click", "conversion"]:
            yield {"event_type": kind, "session_id": self.started}


def scripted_events(count: int) -> list[dict]:
    generator = ScriptedGenerator()
    return list(chain.from_iterable(generator.generate_session() for _ in range(count // 7 + 1)))[:count]


@pytest.fixture
def clock(monkeypatch) -> FakeClock:
    clock = FakeClock()
    monkeypatch.setattr(main_module, "time", clock)
    monkeypatch.setattr(main_module, "shutdown_requested", False)
    return clock


# ------------------------------------------------------------------
# Startup
# ------------------------------------------------------------------


class TestStartup:
    def test_module_starts(self) -> None:
        result = subprocess.run(
            [sys.executable, "-m", "src.main", "--help"],
            cwd=COMPONENT, capture_output=True, text=True, encoding="utf-8", timeout=60,
        )
        assert result.returncode == 0, result.stderr
        assert "--mode" in result.stdout

    def test_requirements_cover_every_import(self) -> None:
        imported = set()
        for path in (COMPONENT / "src").glob("*.py"):
            for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
                if isinstance(node, ast.Import):
                    imported |= {alias.name.split(".")[0] for alias in node.names}
                elif isinstance(node, ast.ImportFrom) and node.level == 0:
                    imported.add(node.module.split(".")[0])
        lines = (COMPONENT / "requirements.txt").read_text(encoding="utf-8").splitlines()
        required = {re.split(r"[^\w-]", line)[0].replace("-", "_") for line in lines}
        assert imported - set(sys.stdlib_module_names) <= required

    @pytest.mark.parametrize(("args", "expected"), [
        (["--mode", "once", "--count", "23", "--rate", "5"], [5, 5, 5, 5, 3]),
        (["--mode", "continuous", "--duration", "3", "--rate", "5"], [5, 5, 5]),
        (["--mode", "burst", "--count", "23"], [23]),
    ])
    def test_cli_runs_each_mode(self, monkeypatch, clock, args, expected) -> None:
        publisher = FakePublisher(clock)
        monkeypatch.setattr(main_module, "create_publisher", lambda output: publisher)
        monkeypatch.setattr(main_module.signal, "signal", lambda *_: None)
        monkeypatch.setattr(cfg, "events_per_second", cfg.events_per_second)
        result = CliRunner().invoke(main_module.main, args)
        assert result.exit_code == 0, result.output
        assert list(publisher.windows.values()) == expected
        assert publisher.closed


# ------------------------------------------------------------------
# Session continuity
# ------------------------------------------------------------------


class TestSessionContinuity:
    # Rates below, equal to and above the session length; totals on and off a session boundary
    @pytest.mark.parametrize("rate", [1, 5, 7, 20])
    @pytest.mark.parametrize("count", [0, 1, 14, 23, 40])
    def test_batch_is_one_unbroken_stream(self, monkeypatch, clock, rate, count) -> None:
        monkeypatch.setattr(cfg, "events_per_second", rate)
        generator, publisher = ScriptedGenerator(), FakePublisher(clock)
        main_module.run_batch(generator, publisher, count)

        assert publisher.events == scripted_events(count)
        assert generator.started == -(-count // 7)
        full, rest = divmod(count, rate)
        assert list(publisher.windows.values()) == [rate] * full + ([rest] if rest else [])

    @pytest.mark.parametrize("rate", [1, 5, 7, 20])
    def test_continuous_is_one_unbroken_stream(self, monkeypatch, clock, rate) -> None:
        monkeypatch.setattr(cfg, "events_per_second", rate)
        generator, publisher = ScriptedGenerator(), FakePublisher(clock)
        main_module.run_continuous(generator, publisher, duration=14)

        assert publisher.events == scripted_events(14 * rate)
        assert generator.started == 2 * rate
        assert list(publisher.windows.values()) == [rate] * 14

    @pytest.mark.parametrize("run", [
        lambda g, p: main_module.run_batch(g, p, 100),
        lambda g, p: main_module.run_continuous(g, p, None),
    ])
    def test_shutdown_finishes_the_current_window(self, monkeypatch, clock, run) -> None:
        monkeypatch.setattr(cfg, "events_per_second", 5)
        publisher = FakePublisher(clock, stop_after=8)
        run(ScriptedGenerator(), publisher)
        assert publisher.events == scripted_events(10)

    @pytest.mark.parametrize("run", [
        lambda g, p: main_module.run_batch(g, p, 15),
        lambda g, p: main_module.run_continuous(g, p, 3),
    ])
    def test_time_spent_publishing_counts_toward_the_window(self, monkeypatch, clock, run) -> None:
        monkeypatch.setattr(cfg, "events_per_second", 5)
        publisher = FakePublisher(clock, seconds_per_event=0.125)
        run(ScriptedGenerator(), publisher)
        assert publisher.events == scripted_events(15)
        assert clock.now == 1003.0

    def test_burst_publishes_the_exact_count(self, clock) -> None:
        generator, publisher = ScriptedGenerator(), FakePublisher(clock)
        main_module.run_burst(generator, publisher, 23)
        assert publisher.events == scripted_events(23)
        assert generator.started == 4

    def test_real_sessions_keep_their_bookings(self, monkeypatch, clock) -> None:
        state = random.getstate()
        random.seed(42)
        generator = EventGenerator(Config(click_through_rate=0.9, conversion_rate=0.9))
        sessions: list[list[dict]] = []
        generate_session = generator.generate_session

        def recorded_session():
            sessions.append(list(generate_session()))
            yield from sessions[-1]

        monkeypatch.setattr(generator, "generate_session", recorded_session)
        monkeypatch.setattr(cfg, "events_per_second", 10)
        publisher = FakePublisher(clock)
        main_module.run_batch(generator, publisher, 1000)
        random.setstate(state)

        assert len(publisher.events) == 1000
        # Only the last session may be cut short, by the requested count
        assert publisher.events == list(chain.from_iterable(sessions))[:1000]
        assert len(list(chain.from_iterable(sessions[:-1]))) < 1000
