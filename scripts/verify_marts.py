"""Print the row count of every event table and view that dbt reads or builds, then funnel totals.

Reads data/searchflow.duckdb under the current folder. Exits with status 1 if the database, a table
or a view cannot be read. An empty one is not an error.
"""

import sys

import duckdb
from verify_data import RAW_TABLES, open_database, print_counts

# main_ml.mart_ml_features is left out: it needs the hotel dataset, which the event pipeline does not load
DBT_MODELS = (
    "main_staging.stg_search_events",
    "main_staging.stg_click_events",
    "main_staging.stg_conversion_events",
    "main_intermediate.int_search_sessions",
    "main_intermediate.int_user_journeys",
    "main_analytics.fct_search_funnel",
    "main_analytics.dim_users",
    "main_marketing.mart_user_segments",
    "main_marketing.mart_recommendations",
)


def print_funnel_totals(conn):
    """Print totals over the whole funnel table. Returns False if it could not be read."""
    try:
        latest, sessions, searches, clicks, conversions, clicked, converted = conn.execute("""
            SELECT MAX(funnel_date),
                   COALESCE(SUM(total_sessions), 0), COALESCE(SUM(total_searches), 0),
                   COALESCE(SUM(total_clicks), 0), COALESCE(SUM(total_conversions), 0),
                   COALESCE(SUM(click_through_rate * total_searches), 0),
                   COALESCE(SUM(conversion_rate * total_clicks), 0)
            FROM main_analytics.fct_search_funnel
        """).fetchone()
    except duckdb.Error as e:
        print(f"Funnel totals: {type(e).__name__}")
        return False

    # The mart stores unrounded rates per slice. Weight each by its parent
    # count so repeat clicks and bookings affect volumes only.
    ctr = clicked / searches if searches else 0
    cvr = converted / clicks if clicks else 0
    print(
        f"Funnel totals up to {latest or 'no date'}: {sessions:,} sessions, {searches:,} searches, {clicks:,} clicks, "
        f"{conversions:,} conversions (CTR: {ctr:.2%}, CVR: {cvr:.2%})"
    )
    return True


if __name__ == "__main__":
    with open_database() as conn:
        counts_ok = print_counts(conn, RAW_TABLES + DBT_MODELS)
        totals_ok = print_funnel_totals(conn)
    sys.exit(0 if counts_ok and totals_ok else 1)
