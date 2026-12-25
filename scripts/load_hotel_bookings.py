#!/usr/bin/env python3
"""
Load a local hotel_bookings.csv into the DuckDB table that dbt's mart_ml_features reads.

    python scripts/load_hotel_bookings.py --csv data/raw/hotel_bookings.csv --database data/searchflow.duckdb

Run it from the project root. Then build the model, which the transformation DAG leaves out:

    cd dbt_transform && dbt deps && dbt build --select mart_ml_features

The database must be the file your dbt profile uses. Pause everything else that uses it first, such
as the DAGs and the Kafka consumer: DuckDB allows one writing process.

It creates hotel_bookings.hotel_bookings with only the 17 columns the model uses, and replaces the
table if it exists. If the CSV cannot be read, the old table stays. The full dataset has 119,390 rows.
"""

import argparse

import duckdb

# mart_ml_features has an enforced contract, so these types must stay exactly as they are
COLUMNS = {
    "is_canceled": "BIGINT",
    "lead_time": "BIGINT",
    "stays_in_weekend_nights": "BIGINT",
    "stays_in_week_nights": "BIGINT",
    "adults": "BIGINT",
    "children": "BIGINT",
    "babies": "BIGINT",
    "market_segment": "VARCHAR",
    "is_repeated_guest": "BIGINT",
    "previous_cancellations": "BIGINT",
    "previous_bookings_not_canceled": "BIGINT",
    "booking_changes": "BIGINT",
    "deposit_type": "VARCHAR",
    "days_in_waiting_list": "BIGINT",
    "customer_type": "VARCHAR",
    "adr": "DOUBLE",
    "total_of_special_requests": "BIGINT",
}


def load(csv_path, database):
    """Replace the table with the CSV's rows and return how many there are."""
    with duckdb.connect(database) as conn:
        conn.execute("CREATE SCHEMA IF NOT EXISTS hotel_bookings")
        return conn.execute(
            f"""
            CREATE OR REPLACE TABLE hotel_bookings.hotel_bookings AS
            SELECT {", ".join(COLUMNS)}
            FROM read_csv(?, header=true, delim=',', nullstr=['', 'NA', 'NULL'], types={COLUMNS})
            """,
            [csv_path],
        ).fetchone()[0]


def main():
    parser = argparse.ArgumentParser(description="Load a local hotel_bookings.csv into DuckDB for dbt.")
    parser.add_argument("--csv", required=True, help="hotel_bookings.csv that is already on this computer")
    parser.add_argument("--database", required=True, help="DuckDB file that dbt uses")
    args = parser.parse_args()
    print(f"[OK] Loaded {load(args.csv, args.database):,} rows into hotel_bookings.hotel_bookings")


if __name__ == "__main__":
    main()
