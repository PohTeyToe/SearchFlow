#!/usr/bin/env python3
"""Append new JSONL events to DuckDB without replacing earlier batches."""

from pathlib import Path

import duckdb


def load_jsonl_to_duckdb(data: Path = Path("data")) -> dict[str, int]:
    """Return total rows per table. The first stored payload for an ID wins."""
    data.mkdir(exist_ok=True)
    results = {}
    with duckdb.connect(str(data / "searchflow.duckdb")) as conn:
        conn.execute("CREATE SCHEMA IF NOT EXISTS raw")
        for name in ("search_events", "click_events", "conversion_events"):
            # Create even absent streams so a search-only batch is queryable.
            conn.execute(f"""
                CREATE TABLE IF NOT EXISTS raw.{name} (
                    event_id VARCHAR PRIMARY KEY,
                    payload JSON NOT NULL,
                    ingested_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    source_file VARCHAR,
                    batch_id VARCHAR
                )
            """)
            path = data / "raw" / f"{name}.jsonl"
            if path.exists() and path.stat().st_size:
                # Older local imports lack the primary key and metadata columns.
                # Exclude stored IDs and select one row per ID within the file.
                conn.execute(
                    f"""
                    INSERT INTO raw.{name} (event_id, payload, ingested_at)
                    WITH incoming AS (
                        SELECT json->>'event_id' AS id, json AS payload,
                               ROW_NUMBER() OVER () AS line_no
                        FROM read_ndjson_objects(?, ignore_errors=true)
                        WHERE json_valid(json)
                    )
                    SELECT id, payload, CURRENT_TIMESTAMP
                    FROM incoming
                    WHERE TRIM(id) <> ''
                      AND NOT EXISTS (
                          SELECT 1 FROM raw.{name} stored WHERE stored.event_id = id
                      )
                    QUALIFY ROW_NUMBER() OVER (PARTITION BY id ORDER BY line_no) = 1
                    """,
                    [str(path)],
                )
            count = conn.execute(f"SELECT COUNT(*) FROM raw.{name}").fetchone()[0]
            results[name] = count
            print(f"{count:,} rows in raw.{name}")
    return results


if __name__ == "__main__":
    load_jsonl_to_duckdb()
