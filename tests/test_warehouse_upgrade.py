"""Open a warehouse produced by the old CTAS loader through each real writer."""

import importlib.util
import json
import sys
from pathlib import Path
from unittest.mock import MagicMock

import duckdb
import pytest

from scripts.load_to_duckdb import load_jsonl_to_duckdb

ROOT = Path(__file__).resolve().parents[1]


@pytest.fixture
def legacy(tmp_path):
    folder = tmp_path / "raw"
    folder.mkdir()
    with duckdb.connect(str(tmp_path / "searchflow.duckdb")) as conn:
        conn.execute("CREATE SCHEMA raw")
        # No primary key, metadata columns, or default for ingested_at.
        conn.execute("""
            CREATE TABLE raw.search_events AS
            SELECT event_id, payload::JSON AS payload, seen::TIMESTAMPTZ AS ingested_at
            FROM (VALUES
                ('a', '{"version":2}', '2026-01-02'),
                ('a', '{"version":1}', '2026-01-01'),
                ('b', '{"version":1}', '2026-01-01'),
                (chr(9), '{}', '2026-01-01'), (NULL, '{}', '2026-01-01'), ('   ', '{}', '2026-01-01'), ('', '{}', '2026-01-01')
            ) t(event_id, payload, seen)
        """)
        conn.execute("CREATE VIEW existing AS SELECT event_id, payload FROM raw.search_events")
    return tmp_path


def airflow_writer(monkeypatch, db, folder):
    for name in ("airflow", "airflow.operators", "airflow.operators.empty", "airflow.operators.python"):
        monkeypatch.setitem(sys.modules, name, MagicMock())
    spec = importlib.util.spec_from_file_location("upgrade_test_dag", ROOT / "airflow/dags/ingestion_dag.py")
    dag = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(dag)
    monkeypatch.setattr(dag, "Path", lambda _: folder)
    monkeypatch.setenv("DUCKDB_PATH", str(db))
    return lambda: dag.ingest_events("search", run_id="upgrade", task_instance=MagicMock())


@pytest.mark.parametrize("writer", ["manual", "airflow", "kafka"])
def test_legacy_table_survives_replay(legacy, monkeypatch, writer):
    db = legacy / "searchflow.duckdb"
    events = [{"event_id": key, "version": 3} for key in ("a", "new", "new")]
    folder = legacy / "raw"
    (folder / "search_events.jsonl").write_text("".join(json.dumps(e) + "\n" for e in events))
    if writer == "manual":
        def write():
            load_jsonl_to_duckdb(legacy)
    elif writer == "airflow":
        write = airflow_writer(monkeypatch, db, folder)
    else:
        from kafka_consumer.src import consumer

        monkeypatch.setattr(consumer.config, "DUCKDB_PATH", str(db))
        client = object.__new__(consumer.SearchFlowConsumer)
        client._batch = [
            {"topic": "searchflow.search-events", "partition": 0, "offset": i, "event": event}
            for i, event in enumerate(events)
        ]
        write = client._insert_batch

    for _ in range(2):
        write()
        with duckdb.connect(str(db)) as conn:
            assert conn.execute("""
                SELECT event_id, (payload->>'version')::INT FROM existing ORDER BY event_id
            """).fetchall() == [("a", 2), ("b", 1), ("new", 3)]
            assert conn.execute("SELECT count(ingested_at) FROM raw.search_events").fetchone() == (3,)
            assert conn.execute("""
                SELECT constraint_column_names FROM duckdb_constraints()
                WHERE schema_name = 'raw' AND table_name = 'search_events' AND constraint_type = 'PRIMARY KEY'
            """).fetchall() == [(["event_id"],)]
            assert conn.execute("SELECT source_file, batch_id FROM raw.search_events WHERE event_id = 'a'").fetchone() == (None, None)


def test_bad_legacy_payload_rolls_back_the_entire_upgrade(legacy):
    from warehouse.event_tables import ensure_event_table

    with duckdb.connect(str(legacy / "searchflow.duckdb")) as conn:
        conn.execute("INSERT INTO raw.search_events VALUES ('bad', NULL, now())")
        with pytest.raises(duckdb.ConstraintException):
            ensure_event_table(conn, "raw.search_events")
        assert conn.execute("SELECT count(*) FROM raw.search_events").fetchone() == (8,)
        assert len(conn.execute("SELECT * FROM raw.search_events").description) == 3
