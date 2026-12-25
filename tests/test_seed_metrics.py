"""What seed_metrics.py leaves in seed_targets.json, using a copy of it in a temporary folder.

Nothing real is touched: prometheus_client, the clock and the folder are synthetic.
"""

import importlib.util
import signal
import sys
import types
from pathlib import Path

import pytest
import yaml

ROOT = Path(__file__).parents[1]
SCRIPT = ROOT / "scripts" / "seed_metrics.py"
PLACEHOLDER = b"[]\n"
OURS = b'[{"targets": ["host.docker.internal:9999"]}]\n'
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


@pytest.mark.parametrize("left_by_a_killed_run", [PLACEHOLDER, OURS])
def test_targets_are_listed_during_the_run_and_emptied_after_it(load, target, left_by_a_killed_run):
    target.write_bytes(left_by_a_killed_run)
    seen = []
    load(lambda: seen.append(target.read_bytes())).main()

    assert seen == [OURS]
    assert target.read_bytes() == PLACEHOLDER


@pytest.mark.parametrize("name", SIGNALS)
def test_stop_signal_empties_the_targets(load, target, name):
    def stop():
        number = getattr(signal, name)
        if signal.getsignal(number) in (signal.SIG_DFL, signal.default_int_handler):
            pytest.fail(f"{name} would interrupt the test run")
        signal.raise_signal(number)

    module = load(stop)
    module.main()

    assert module.time.sleeps == 1
    assert target.read_bytes() == PLACEHOLDER


def test_prometheus_can_read_the_targets_and_reach_the_host():
    """Without the mount, the seeded metrics never reach Prometheus or Grafana."""
    service = yaml.safe_load((ROOT / "docker-compose.yml").read_text())["services"]["prometheus"]
    config = yaml.safe_load((ROOT / "monitoring" / "prometheus" / "prometheus.yml").read_text())
    seed = next(job for job in config["scrape_configs"] if job["job_name"] == "seed-metrics")
    watched = Path(seed["file_sd_configs"][0]["files"][0])

    folders = {target: ROOT / source for source, target, *_ in (v.split(":") for v in service["volumes"])}
    assert (folders[str(watched.parent)] / watched.name).read_text() == "[]\n"
    assert "host.docker.internal:host-gateway" in service["extra_hosts"]
