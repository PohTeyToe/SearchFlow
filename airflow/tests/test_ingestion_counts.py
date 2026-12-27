"""What the ingestion DAG adds from a growing event file, and what it reports.

Runs the real ``ingest_events`` on synthetic events in a temporary folder and
DuckDB file. Airflow is stubbed, so it does not need to be installed.
"""

import importlib.util
import json
import sys
from pathlib import Path
from types import ModuleType
from unittest.mock import MagicMock

import duckdb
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

    def run(*event_ids, text=""):
        if event_ids or text:
            with open(tmp_path / "search_events.jsonl", "a") as f:
                for event_id in event_ids:
                    f.write(json.dumps({"event_id": event_id}) + "\n")
                f.write(text)
        task = MagicMock()
        result = dag.ingest_events("search", run_id="test", task_instance=task)
        task.xcom_push.assert_called_once_with(key="search_rows", value=result["rows_ingested"])
        return result["rows_ingested"]

    return run


def test_missing_stream_still_has_a_table_and_zero_count(ingest, tmp_path):
    # A fresh warehouse may have searches long before its first conversion.
    assert ingest() == 0
    assert rows(tmp_path) == []
    assert ingest("late") == 1
    (tmp_path / "search_events.jsonl").unlink()
    assert ingest() == 0
    assert [key for key, _ in rows(tmp_path)] == ["late"]


def test_blank_ids_are_not_events(ingest):
    assert ingest("  ", "\t", None, "", "a") == 1


def test_unchanged_file_reports_no_new_events(ingest):
    assert ingest("a", "b") == 2
    assert ingest() == 0


def test_only_appended_events_are_counted(ingest):
    assert ingest("a", "b") == 2
    assert ingest("c") == 1


def test_repeated_event_is_counted_once(ingest):
    assert ingest("a", "a") == 1


def rows(tmp_path):
    with duckdb.connect(str(tmp_path / "test.duckdb")) as conn:
        return conn.execute("SELECT event_id, payload FROM raw.search_events ORDER BY ALL").fetchall()


def test_line_still_being_written_is_added_once_complete(ingest, tmp_path):
    line = json.dumps({"event_id": "b", "query": "caf\u00e9", "price": 12.50})
    assert ingest("a", text=line[:20]) == 1
    assert ingest(text=line[20:] + "\n") == 1
    assert rows(tmp_path)[1] == ("b", line)  # payload is stored as written


def test_unusable_lines_do_not_stop_the_others(ingest, tmp_path):
    assert ingest("a", text='{"event_id": "cut\n\n5\n{"event_id": "x"}{"event_id": "y"}\n{"event_id": null}\n{"event_id": ""}\n') == 1
    assert ingest("b") == 1
    assert [event_id for event_id, _ in rows(tmp_path)] == ["a", "b"]


def test_a_run_uses_a_fixed_number_of_statements(ingest, monkeypatch):
    """Every run reads the whole file, so one statement per line outgrows the 5-minute schedule."""
    connect, statements = duckdb.connect, []

    class Counting:
        def __init__(self, path):
            self.conn = connect(path)

        def execute(self, *args):
            statements.append(args[0])
            return self.conn.execute(*args)

        def close(self):
            self.conn.close()

    monkeypatch.setattr(duckdb, "connect", Counting)
    ingest("a")
    few = len(statements)
    ingest(*(f"e{i}" for i in range(50)))
    assert len(statements) == 2 * few
