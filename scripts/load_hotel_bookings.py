#!/usr/bin/env python3
"""
Load a local hotel_bookings.csv into the DuckDB table that dbt's mart_ml_features reads.

    python scripts/load_hotel_bookings.py --csv data/raw/hotel_bookings.csv --database data/searchflow.duckdb

Run it from the project root, after ingestion has created the database, then run
`dbt build --select mart_ml_features`: the transformation DAG leaves that model out. The database
must be the file your dbt profile uses.
Pause everything else that uses the database first, such as the DAGs and the Kafka consumer:
DuckDB allows one writing process. Nothing is downloaded: the CSV must already be there.

- It creates hotel_bookings.hotel_bookings with only the 17 columns the model uses.
- An existing table is refused. Add --replace to swap it for the contents of the CSV.
- The whole CSV is checked before the database is opened, and the load is one transaction,
  so a bad file or a failed load leaves the database as it was.
- A CSV that was cut off between two rows looks valid. Compare the printed row count with the
  source: dbt's _sources.yml gives 119,390 for the full dataset.
- Only children may be missing: an empty field, NA or NULL is stored as NULL.
- Errors name the line and column, never the value.
"""

import argparse
import csv
import re
import sys
from contextlib import closing

import duckdb

TABLE = "hotel_bookings.hotel_bookings"
MISSING_CHILDREN = ("", "NA", "NULL")

COUNT = ("BIGINT", int, re.compile(r"[0-9]{1,15}"))
FLAG = ("BIGINT", int, re.compile(r"[01]"))
AMOUNT = ("DOUBLE", float, re.compile(r"-?[0-9]{1,15}(\.[0-9]{1,15})?"))
# The model silently encodes text it does not know as 0, so refuse stray spaces and NULL markers
TEXT = ("VARCHAR", str, re.compile(r"(?!(NA|N/A|NULL)\Z)\S(.*\S)?", re.IGNORECASE))

# mart_ml_features has an enforced contract, so these types must stay exactly as they are
COLUMNS = {
    "is_canceled": FLAG,
    "lead_time": COUNT,
    "stays_in_weekend_nights": COUNT,
    "stays_in_week_nights": COUNT,
    "adults": COUNT,
    "children": COUNT,
    "babies": COUNT,
    "market_segment": TEXT,
    "is_repeated_guest": FLAG,
    "previous_cancellations": COUNT,
    "previous_bookings_not_canceled": COUNT,
    "booking_changes": COUNT,
    "deposit_type": TEXT,
    "days_in_waiting_list": COUNT,
    "customer_type": TEXT,
    "adr": AMOUNT,
    "total_of_special_requests": COUNT,
}


class LoadError(Exception):
    """A problem to show to the user. The message must not contain CSV values."""


def convert(column, text, line):
    if column == "children" and text in MISSING_CHILDREN:
        return None
    _, to_python, pattern = COLUMNS[column]
    if not pattern.fullmatch(text):
        raise LoadError(f"Invalid value at line {line}, column {column}.")
    return to_python(text)


def read_bookings(csv_path):
    rows = []
    try:
        with open(csv_path, encoding="utf-8-sig", newline="") as file:
            reader = csv.reader(file, strict=True)
            header = next(reader, [])
            wrong = [column for column in COLUMNS if header.count(column) != 1]
            if wrong:
                raise LoadError(f"The CSV header must have each of these exactly once: {', '.join(wrong)}.")
            positions = {column: header.index(column) for column in COLUMNS}
            for record in reader:
                line = reader.line_num
                if len(record) != len(header):
                    raise LoadError(f"Line {line} has {len(record)} fields, the header has {len(header)}.")
                rows.append([convert(column, record[i], line) for column, i in positions.items()])
    except (OSError, UnicodeDecodeError, csv.Error) as error:
        raise LoadError(f"Cannot read the CSV file ({type(error).__name__}).") from None
    if not rows:
        raise LoadError("The CSV file has no bookings.")
    return rows


def check_database(database):
    """Stop before duckdb.connect, which creates a missing file and may turn an empty one into a database."""
    try:
        with open(database, "rb") as file:
            start = file.read(12)
    except OSError as error:
        raise LoadError(
            f"Cannot read the database file ({type(error).__name__}). Check --database, or run ingestion first."
        ) from None
    # A DuckDB file starts with an 8-byte checksum and this marker
    if start[8:] != b"DUCK":
        raise LoadError("The file given as --database is not a DuckDB database.")


def write_bookings(rows, database, replace):
    check_database(database)
    try:
        connection = duckdb.connect(database)
    except duckdb.Error as error:
        raise LoadError(f"Cannot open the database ({type(error).__name__}). It may be in use or damaged.") from None

    # Closing the connection without a commit rolls everything back
    with closing(connection):
        try:
            connection.begin()
            exists = connection.execute(
                """
                SELECT count(*) FROM information_schema.tables
                WHERE table_catalog = current_database()
                  AND lower(table_schema || '.' || table_name) = ?
                """,
                [TABLE],
            ).fetchone()[0]
            if exists and not replace:
                raise LoadError(f"{TABLE} already exists and was left alone. To replace a table, add --replace.")
            create = "CREATE OR REPLACE TABLE" if replace else "CREATE TABLE"
            columns = ", ".join(f"{column} {kind[0]}" for column, kind in COLUMNS.items())
            connection.execute("CREATE SCHEMA IF NOT EXISTS hotel_bookings")
            connection.execute(f"{create} {TABLE} ({columns})")
            connection.executemany(f"INSERT INTO {TABLE} VALUES ({', '.join('?' * len(COLUMNS))})", rows)
        except duckdb.Error as error:
            raise LoadError(f"The load failed ({type(error).__name__}). Nothing was changed.") from None
        try:
            connection.commit()
        except duckdb.Error as error:
            raise LoadError(
                f"The commit failed ({type(error).__name__}). Check {TABLE} before trying again."
            ) from None


def main(argv=None):
    parser = argparse.ArgumentParser(description="Load a local hotel_bookings.csv into DuckDB for dbt.")
    parser.add_argument("--csv", required=True, help="hotel_bookings.csv that is already on this computer")
    parser.add_argument("--database", required=True, help="existing DuckDB file that dbt uses")
    parser.add_argument("--replace", action="store_true", help=f"replace {TABLE} if it exists")
    args = parser.parse_args(argv)
    try:
        rows = read_bookings(args.csv)
        write_bookings(rows, args.database, args.replace)
    except LoadError as error:
        print(f"[ERROR] {error}", file=sys.stderr)
        return 1
    print(f"[OK] Loaded {len(rows):,} rows into {TABLE}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
