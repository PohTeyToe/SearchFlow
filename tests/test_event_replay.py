"""Exercise the file loader and actual dbt SQL against an isolated DuckDB."""

import json
from pathlib import Path

import duckdb
import jinja2
import pytest

from scripts.load_to_duckdb import load_jsonl_to_duckdb

MODELS = Path(__file__).resolve().parents[1] / "dbt_transform/models"


def append(folder: Path, kind: str, key: str | None, **fields: object) -> None:
    event = {
        "event_id": key,
        "timestamp": "2026-01-02T10:00:00",
        "session_id": "visit",
        "user_id": "traveler",
        **fields,
    }
    with (folder / f"{kind}_events.jsonl").open("a") as stream:
        print(json.dumps(event), file=stream)


@pytest.fixture
def raw(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    folder = tmp_path / "data/raw"
    folder.mkdir(parents=True)
    return folder


def test_replay_keeps_earlier_batches_and_ignores_missing_ids(raw):
    append(raw, "search", "a")
    append(raw, "search", "a")
    append(raw, "search", None)
    append(raw, "search", "")
    append(raw, "search", " \t")
    load_jsonl_to_duckdb()
    (raw / "search_events.jsonl").write_text("")
    append(raw, "search", "b", timestamp="2025-12-31T23:59:00")
    load_jsonl_to_duckdb()
    load_jsonl_to_duckdb()
    with duckdb.connect("data/searchflow.duckdb") as db:
        assert db.sql("SELECT event_id FROM raw.search_events ORDER BY 1").fetchall() == [
            ("a",), ("b",)
        ]
        assert db.execute("SELECT count(*) FROM raw.click_events").fetchone() == (0,)
        assert db.execute("SELECT count(*) FROM raw.conversion_events").fetchone() == (0,)


def create_models(db, *extra):
    for name in (
        "stg_search_events", "stg_click_events", "stg_conversion_events",
        "int_search_sessions", "fct_search_funnel", "dim_users", *extra,
    ):
        template = jinja2.Template(next(MODELS.rglob(name + ".sql")).read_text())
        sql = template.render(
            config=lambda **kwargs: "", ref=lambda model: model,
            source=lambda schema, table: f"{schema}.{table}",
        )
        db.execute(f"CREATE OR REPLACE TEMP VIEW {name} AS {sql}")


def funnel():
    load_jsonl_to_duckdb()
    # Only these three dbt directives occur in this path. Run the SQL unchanged.
    with duckdb.connect("data/searchflow.duckdb") as db:
        create_models(db)
        return db.sql("""
            SELECT total_searches, total_clicks, total_conversions, total_revenue,
                   click_through_rate, conversion_rate, search_to_conversion_rate,
                   avg_ctr, lifetime_ctr, lifetime_conversion_rate
            FROM fct_search_funnel CROSS JOIN dim_users
        """).fetchall()


def test_search_grain_and_late_parents(raw):
    append(raw, "search", "a")
    append(raw, "search", "b")
    append(raw, "click", "c1", search_event_id="a")
    append(raw, "click", "c2", search_event_id="a")
    append(raw, "click", "c2", search_event_id="a")
    append(raw, "click", "c3", search_event_id="late")
    append(raw, "click", "c4", search_event_id="b", session_id="wrong")
    append(raw, "conversion", "order1", click_event_id="c1", booking_value=10)
    append(raw, "conversion", "order2", click_event_id="c2", booking_value=20)
    append(raw, "conversion", "order3", click_event_id="c3", booking_value=40)
    append(raw, "conversion", "order4", click_event_id="absent", booking_value=80)
    assert funnel() == [(2, 2, 2, 30, 0.5, 1, 0.5, 0.5, 0.5, 1)]
    append(raw, "search", "late", timestamp="2026-01-02T09:59:00")
    expected = [(3, 3, 3, 70, 2/3, 1, 2/3, 2/3, 2/3, 1)]
    assert funnel() == expected
    assert funnel() == expected


def test_two_bookings_advance_one_click_once(raw):
    append(raw, "search", "s")
    append(raw, "click", "c", search_event_id="s")
    append(raw, "conversion", "a", click_event_id="c", booking_value=10)
    append(raw, "conversion", "b", click_event_id="c", booking_value=25)
    assert funnel() == [(1, 1, 2, 35, 1, 1, 1, 1, 1, 1)]


def test_only_linked_bookings_end_abandonment(raw):
    from datetime import datetime, timezone

    now = datetime.now(timezone.utc).isoformat()
    append(raw, "search", "old", timestamp="2020-01-01T00:00:00", session_id="first")
    append(raw, "search", "recent", timestamp=now)
    append(raw, "click", "hit", search_event_id="recent", timestamp=now)
    append(raw, "conversion", "orphan", click_event_id="missing", timestamp=now)
    append(raw, "conversion", "wrong", click_event_id="hit", session_id="different", timestamp=now)

    def segment():
        load_jsonl_to_duckdb()
        with duckdb.connect("data/searchflow.duckdb") as db:
            create_models(db, "int_user_journeys", "mart_user_segments")
            return db.execute("SELECT segment, lifetime_conversions FROM mart_user_segments").fetchone()

    assert segment() == ("abandoned_search", 0)
    append(raw, "conversion", "valid", click_event_id="hit", timestamp=now, booking_value=10)
    assert segment() == ("regular", 1)


def test_a_booking_after_signing_in_ends_abandonment(raw):
    from datetime import datetime, timezone

    now = datetime.now(timezone.utc).isoformat()
    append(raw, "search", "old", timestamp="2020-01-01T00:00:00", session_id="first")
    append(raw, "search", "signed-in", timestamp=now)
    append(raw, "search", "signed-out", timestamp=now, user_id=None)
    append(raw, "click", "hit", search_event_id="signed-out", timestamp=now)
    append(raw, "conversion", "order", click_event_id="hit", timestamp=now, booking_value=10)
    load_jsonl_to_duckdb()
    with duckdb.connect("data/searchflow.duckdb") as db:
        create_models(db, "int_user_journeys", "mart_user_segments")
        assert db.execute(
            "SELECT DISTINCT user_id FROM int_user_journeys WHERE search_event_id = 'signed-out'"
        ).fetchall() == [("traveler",)]
        assert db.execute("SELECT segment FROM mart_user_segments").fetchall() == [("regular",)]
