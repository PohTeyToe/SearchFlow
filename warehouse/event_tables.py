"""Create raw event tables and upgrade warehouses from the original file loader."""

EVENT_TABLES = ("raw.search_events", "raw.click_events", "raw.conversion_events")

COLUMNS = """(
    event_id VARCHAR PRIMARY KEY,
    payload JSON NOT NULL,
    ingested_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    source_file VARCHAR,
    batch_id VARCHAR
)"""


def ensure_event_table(conn, table: str) -> None:
    """Call before insertion on a writer connection outside any transaction.

    The original CREATE TABLE AS import had no primary key. Keep the newest
    payload per ID as staging does, using physical order to resolve ties.
    A failed conversion or constraint check leaves the original table intact.
    """
    if table not in EVENT_TABLES:
        raise ValueError(f"Unknown raw event table: {table}")
    conn.execute("CREATE SCHEMA IF NOT EXISTS raw")
    conn.execute(f"CREATE TABLE IF NOT EXISTS {table} {COLUMNS}")
    columns = conn.execute(f"PRAGMA table_info('{table}')").fetchall()
    if [row[1] for row in columns if row[5]] == ["event_id"]:
        return

    names = {row[1] for row in columns}
    source = "source_file" if "source_file" in names else "NULL"
    batch = "batch_id" if "batch_id" in names else "NULL"
    conn.execute("BEGIN TRANSACTION")
    try:
        conn.execute(f"""
            CREATE TEMP TABLE legacy_events AS
            SELECT event_id, payload, ingested_at, {source} AS source_file, {batch} AS batch_id
            FROM {table}
            WHERE regexp_matches(event_id, '[^[:space:]]')
            QUALIFY ROW_NUMBER() OVER (
                PARTITION BY event_id ORDER BY ingested_at DESC NULLS LAST, rowid DESC
            ) = 1
        """)
        conn.execute(f"CREATE OR REPLACE TABLE {table} {COLUMNS}")
        conn.execute(f"INSERT INTO {table} SELECT * FROM legacy_events")
        conn.execute("DROP TABLE legacy_events")
        conn.execute("COMMIT")
    except Exception:
        conn.execute("ROLLBACK")
        raise
