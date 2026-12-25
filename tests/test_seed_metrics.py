"""A run of seed_metrics.py must leave seed_targets.json as Git tracks it."""

import runpy
import sys
import time
import types
from pathlib import Path
from unittest.mock import MagicMock

ROOT = Path(__file__).resolve().parents[1]


def test_run_leaves_the_tracked_targets_file_unchanged(tmp_path, monkeypatch):
    script = tmp_path / "scripts" / "seed_metrics.py"
    targets = tmp_path / "monitoring" / "prometheus" / "seed_targets.json"
    for path in (script, targets):
        path.parent.mkdir(parents=True)
        path.write_bytes((ROOT / path.relative_to(tmp_path)).read_bytes())
    before = targets.read_bytes()

    during = []

    def stop(seconds):
        during.append(targets.read_text())
        raise KeyboardInterrupt

    names = ("Counter", "Gauge", "Histogram", "Summary", "start_http_server")
    stub = types.SimpleNamespace(**{name: MagicMock() for name in names})
    monkeypatch.setitem(sys.modules, "prometheus_client", stub)
    monkeypatch.setattr(time, "sleep", stop)
    monkeypatch.setattr(sys, "argv", ["seed_metrics.py"])
    runpy.run_path(str(script), run_name="__main__")

    assert during == ['[{"targets": ["host.docker.internal:9999"]}]']
    assert targets.read_bytes() == before
