#!/usr/bin/env python3
"""Append new JSONL events to DuckDB without replacing earlier batches."""

import sys
from pathlib import Path

import duckdb

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from warehouse.event_tables import EVENT_TABLES, ensure_event_table


def load_jsonl_to_duckdb(data: Path = Path("data")) -> dict[str, int]:
    """Return total rows per table. The first stored payload for an ID wins."""
    data.mkdir(exist_ok=True)
    results = {}
    with duckdb.connect(str(data / "searchflow.duckdb")) as conn:
        for table in EVENT_TABLES:
            ensure_event_table(conn, table)
            name = table.split(".")[1]
            path = data / "raw" / f"{name}.jsonl"
            if path.exists() and path.stat().st_size:
                # Choose the first payload within the file and ignore stored IDs.
                conn.execute(
                    f"""
                    INSERT OR IGNORE INTO {table} (event_id, payload)
                    WITH incoming AS (
                        SELECT json->>'event_id' AS id, json AS payload,
                               ROW_NUMBER() OVER () AS line_no
                        FROM read_ndjson_objects(?, ignore_errors=true)
                        WHERE json_valid(json)
                    )
                    SELECT id, payload
                    FROM incoming
                    WHERE regexp_matches(id, '[^[:space:]]')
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
