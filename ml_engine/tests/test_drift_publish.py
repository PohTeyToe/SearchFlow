"""Tests for how the drift check publishes ``latest_result.json``.

Runs the real ``check_drift`` on synthetic rows. Feature engineering and drift
detection are stubbed, so no Evidently or MLflow is needed.
"""

import importlib.util
import json
import sys
from pathlib import Path
from types import ModuleType
from unittest.mock import MagicMock

import pytest

CHECK_FILE = Path(__file__).resolve().parents[1] / "src" / "monitoring" / "check_drift.py"

PREVIOUS = b'{"drift_detected": true, "drift_score": 0.75}'
RESULT = {
    "drift_detected": True,
    "drift_score": 0.5,
    "per_feature": {"caf\u00e9_nights": {"drift_detected": True, "p_value": 1e-07}},
    "timestamp": "2026-01-02T03:04:05+00:00",
}
ROWS = """\
adults,children,babies,arrival_date_year,arrival_date_week_number,is_canceled
2,0,0,2015,1,0
1,,0,2015,2,1
2,1,0,2015,3,0
2,0,1,2016,1,1
1,0,0,2016,2,0
"""


def _stub_module(monkeypatch, name, **attrs):
    module = ModuleType(name)
    vars(module).update(attrs)
    monkeypatch.setitem(sys.modules, name, module)


@pytest.fixture
def report_dir(tmp_path):
    path = tmp_path / "reports"
    path.mkdir()
    return path


@pytest.fixture
def detector():
    fake = MagicMock()
    fake.check.return_value.to_dict.return_value = RESULT
    return fake


@pytest.fixture
def check(monkeypatch, tmp_path, report_dir, detector):
    """The real module, loaded against stubs, and a call on synthetic data."""
    _stub_module(monkeypatch, "src.models.churn", engineer_features=lambda df: df)
    _stub_module(
        monkeypatch, "src.monitoring.drift", DriftDetector=lambda **kwargs: detector
    )
    spec = importlib.util.spec_from_file_location("check_drift_under_test", CHECK_FILE)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)

    data_path = tmp_path / "bookings.csv"
    data_path.write_text(ROWS)
    return lambda: module.check_drift(str(data_path), str(report_dir))


@pytest.mark.parametrize("previous", [None, PREVIOUS], ids=["first", "replace"])
def test_success_publishes_result(check, detector, report_dir, previous):
    result_path = report_dir / "latest_result.json"
    if previous is not None:
        result_path.write_bytes(previous)

    assert check() == RESULT

    assert result_path.read_bytes() == json.dumps(RESULT, indent=2).encode()
    assert [p.name for p in report_dir.iterdir()] == ["latest_result.json"]
    detector.log_to_mlflow.assert_called_once()
