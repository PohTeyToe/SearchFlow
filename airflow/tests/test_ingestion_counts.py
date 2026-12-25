"""The ingestion DAG must report the rows it adds, not the lines it reads.

Runs the real ``ingest_events`` on synthetic events in a temporary folder and
DuckDB file. Airflow is stubbed, so it does not need to be installed.
"""

import importlib.util
import json
import sys
from pathlib import Path
from types import ModuleType
from unittest.mock import MagicMock

import pytest

DAG_FILE = Path(__file__).resolve().parents[1] / "dags" / "ingestion_dag.py"


@pytest.fixture
def ingest(monkeypatch, tmp_path):
    """Append events to the search file, run its task and return the reported count."""
    for name, attr in [
        ("airflow", "DAG"),
        ("airflow.operators.empty", "EmptyOperator"),
        ("airflow.operators.python", "PythonOperator"),
    ]:
        stub = ModuleType(name)
        setattr(stub, attr, MagicMock())
        monkeypatch.setitem(sys.modules, name, stub)
    spec = importlib.util.spec_from_file_location("ingestion_dag_under_test", DAG_FILE)
    dag = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(dag)

    # The DAG reads the fixed folder /data/raw, which is its only use of Path
    monkeypatch.setattr(dag, "Path", lambda _: tmp_path)
    monkeypatch.setenv("DUCKDB_PATH", str(tmp_path / "test.duckdb"))

    def run(*event_ids):
        with open(tmp_path / "search_events.jsonl", "a") as f:
            for event_id in event_ids:
                f.write(json.dumps({"event_id": event_id}) + "\n")
        task = MagicMock()
        result = dag.ingest_events("search", run_id="test", task_instance=task)
        task.xcom_push.assert_called_once_with(key="search_rows", value=result["rows_ingested"])
        return result["rows_ingested"]

    return run


def test_unchanged_file_reports_no_new_events(ingest):
    assert ingest("a", "b") == 2
    assert ingest() == 0


def test_only_appended_events_are_counted(ingest):
    assert ingest("a", "b") == 2
    assert ingest("c") == 1


def test_repeated_event_is_counted_once(ingest):
    assert ingest("a", "a") == 1
