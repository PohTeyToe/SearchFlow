"""Print the row count of each raw table in data/searchflow.duckdb, under the current folder.

Exits with status 1 if the database or a table cannot be read. An empty table is not an error.
"""

import sys

import duckdb

DB_PATH = "data/searchflow.duckdb"
RAW_TABLES = ("raw.search_events", "raw.click_events", "raw.conversion_events")


def open_database():
    """Open the database read-only, so that a check never creates or changes it."""
    try:
        return duckdb.connect(DB_PATH, read_only=True)
    except (duckdb.IOException, duckdb.CatalogException) as e:
        # Missing, locked or not a database
        sys.exit(f"Cannot open {DB_PATH}: {e}")
    except duckdb.Error as e:
        # Replaying a leftover .wal file can fail with a message that quotes stored values
        sys.exit(f"Cannot open {DB_PATH}: {type(e).__name__}")


def print_counts(conn, relations):
    """Print one line per table or view. Returns False if any of them could not be read."""
    ok = True
    for relation in relations:
        try:
            count = conn.execute(f"SELECT COUNT(*) FROM {relation}").fetchone()[0]
            print(f"{relation}: {count:,} rows")
        except duckdb.Error as e:
            # The message can quote stored values, so print only the type
            print(f"{relation}: {type(e).__name__}")
            ok = False
    return ok


if __name__ == "__main__":
    with open_database() as conn:
        ok = print_counts(conn, RAW_TABLES)
    sys.exit(0 if ok else 1)
