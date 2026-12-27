"""An unrelated booking cannot suppress a follow-up on an abandoned search."""

import duckdb
from src.syncs.email_triggers_sync import EmailTriggersSync


def test_only_linked_bookings_suppress_abandoned_searches(tmp_path):
    path = str(tmp_path / "warehouse.duckdb")
    with duckdb.connect(path) as conn:
        conn.execute("""
            CREATE SCHEMA main_staging;
            CREATE SCHEMA main_intermediate;
            CREATE TABLE main_staging.stg_search_events AS
                SELECT user_id, 'Rome' AS search_query, now() AS event_timestamp, 's' AS session_id
                FROM (VALUES ('orphan'), ('booked')) AS t(user_id);
            CREATE TABLE main_staging.stg_conversion_events AS
                SELECT user_id, now() AS event_timestamp FROM main_staging.stg_search_events;
            CREATE TABLE main_intermediate.int_user_journeys AS
                SELECT user_id, IF(user_id = 'booked', now(), NULL) AS conversion_timestamp
                FROM main_staging.stg_search_events
        """)
    rows = EmailTriggersSync(path, {})._find_abandoned_searches()
    assert [row["user_id"] for row in rows] == ["orphan"]
