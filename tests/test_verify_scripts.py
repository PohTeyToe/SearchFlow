"""Run scripts/verify_data.py and scripts/verify_marts.py as commands on synthetic DuckDB files."""

import subprocess
import sys
from pathlib import Path

import duckdb
import pytest

SCRIPTS = Path(__file__).resolve().parents[1] / "scripts"

# In every event_id, user_id and payload, so it shows up if a command prints stored values
PRIVATE = "private-value"

RAW_COUNTS = """\
raw.search_events: 1,234 rows
raw.click_events: 20 rows
raw.conversion_events: 3 rows
"""
ALL_COUNTS = RAW_COUNTS + """\
main_staging.stg_search_events: 1,234 rows
main_staging.stg_click_events: 20 rows
main_staging.stg_conversion_events: 3 rows
main_intermediate.int_search_sessions: 1 rows
main_intermediate.int_user_journeys: 1,234 rows
main_analytics.fct_search_funnel: 2 rows
main_analytics.dim_users: 7 rows
main_marketing.mart_user_segments: 7 rows
main_marketing.mart_recommendations: 4 rows
"""
FUNNEL_TOTALS = (
    "Funnel totals up to 2026-01-02: 1,010 sessions, 2,000 searches, 500 clicks, 50 conversions "
    "(CTR: 25.00%, CVR: 10.00%)\n"
)
RELATIONS = [line.split(":")[0] for line in ALL_COUNTS.splitlines()]


def _run(script, folder):
    return subprocess.run(
        [sys.executable, "-B", str(SCRIPTS / script)], cwd=folder, capture_output=True, text=True, timeout=60
    )


def _assert_failed_cleanly(result):
    assert result.returncode == 1
    assert "Traceback" not in result.stderr
    assert PRIVATE not in result.stdout + result.stderr


@pytest.fixture
def change(tmp_path):
    """Build the database under tmp_path, and return a function that runs SQL on it."""
    (tmp_path / "data").mkdir()

    def run_sql(*statements):
        with duckdb.connect(str(tmp_path / "data" / "searchflow.duckdb")) as conn:
            for statement in statements:
                conn.execute(statement)

    run_sql(*(f"CREATE SCHEMA {name}" for name in dict.fromkeys(r.split(".")[0] for r in RELATIONS)))
    for kind, rows in {"search": 1234, "click": 20, "conversion": 3}.items():
        run_sql(
            f"""
            CREATE TABLE raw.{kind}_events AS
            SELECT '{PRIVATE}-' || i AS event_id,
                ('{{"user_id": "{PRIVATE}", "timestamp": "2026-01-02 10:00:00"}}')::JSON AS payload
            FROM range({rows}) t(i)
            """,
            # dbt puts the database name in the views it creates
            f"""
            CREATE VIEW main_staging.stg_{kind}_events AS
            SELECT event_id, CAST(json_extract_string(payload, '$.timestamp') AS TIMESTAMP) AS event_timestamp
            FROM searchflow.raw.{kind}_events
            """,
        )
    run_sql(
        """
        CREATE VIEW main_intermediate.int_search_sessions AS
        SELECT DISTINCT event_timestamp AS session_start FROM searchflow.main_staging.stg_search_events
        """,
        """
        CREATE VIEW main_intermediate.int_user_journeys AS
        SELECT event_id AS search_event_id FROM searchflow.main_staging.stg_search_events
        """,
        """
        CREATE TABLE main_analytics.fct_search_funnel AS
        SELECT * FROM (VALUES
            (DATE '2026-01-01', 1000::BIGINT, 1900::BIGINT, 480::BIGINT, 45::BIGINT, 0.2526, 0.0938),
            (DATE '2026-01-02', 10, 100, 20, 5, 0.2, 0.25)
        ) t(funnel_date, total_sessions, total_searches, total_clicks, total_conversions,
            click_through_rate, conversion_rate)
        """,
        f"CREATE TABLE main_analytics.dim_users AS SELECT '{PRIVATE}-' || i AS user_id FROM range(7) t(i)",
        "CREATE TABLE main_marketing.mart_user_segments AS SELECT user_id FROM main_analytics.dim_users",
        "CREATE TABLE main_marketing.mart_recommendations AS SELECT user_id FROM main_analytics.dim_users LIMIT 4",
    )
    return run_sql


@pytest.mark.parametrize(
    ("script", "expected"), [("verify_data.py", RAW_COUNTS), ("verify_marts.py", ALL_COUNTS + FUNNEL_TOTALS)]
)
def test_counts(change, tmp_path, script, expected):
    result = _run(script, tmp_path)
    assert (result.returncode, result.stdout, result.stderr) == (0, expected, "")


@pytest.mark.parametrize("script", ["verify_data.py", "verify_marts.py"])
def test_empty_relations_are_not_an_error(change, tmp_path, script):
    change(*(f"DELETE FROM {name}" for name in RELATIONS if name.startswith(("raw.", "main_analytics.", "main_marketing."))))
    result = _run(script, tmp_path)
    assert (result.returncode, result.stderr) == (0, "")
    checked = RELATIONS[:3] if script == "verify_data.py" else RELATIONS
    assert result.stdout.splitlines()[: len(checked)] == [f"{name}: 0 rows" for name in checked]
    if script == "verify_marts.py":
        assert result.stdout.endswith(
            "\nFunnel totals up to no date: 0 sessions, 0 searches, 0 clicks, 0 conversions (CTR: 0.00%, CVR: 0.00%)\n"
        )


@pytest.mark.parametrize(
    ("script", "missing"),
    [("verify_data.py", name) for name in RELATIONS[:3]] + [("verify_marts.py", name) for name in RELATIONS],
)
def test_missing_relation_fails(change, tmp_path, script, missing):
    kind = "VIEW" if missing.startswith(("main_staging.", "main_intermediate.")) else "TABLE"
    change(f"DROP {kind} {missing}")
    result = _run(script, tmp_path)
    _assert_failed_cleanly(result)
    lines = result.stdout.splitlines()
    assert f"{missing}: CatalogException" in lines
    # The other relations are still checked
    assert [line.split(":")[0] for line in lines[:12]] == (RELATIONS[:3] if script == "verify_data.py" else RELATIONS)


def test_view_on_a_changed_table_fails(change, tmp_path):
    change("ALTER TABLE raw.click_events RENAME COLUMN payload TO body")
    result = _run("verify_marts.py", tmp_path)
    _assert_failed_cleanly(result)
    assert "raw.click_events: 20 rows\n" in result.stdout
    assert "main_staging.stg_click_events: BinderException\n" in result.stdout


def test_bad_stored_value_is_not_printed(change, tmp_path):
    """DuckDB quotes the value it could not convert. The DISTINCT in the synthetic view makes the count convert it."""
    change(f"""UPDATE raw.search_events SET payload = '{{"timestamp": "{PRIVATE}"}}' WHERE event_id = '{PRIVATE}-5'""")
    result = _run("verify_marts.py", tmp_path)
    _assert_failed_cleanly(result)
    assert "main_intermediate.int_search_sessions: ConversionException\n" in result.stdout


def test_funnel_without_a_needed_column_fails(change, tmp_path):
    change("ALTER TABLE main_analytics.fct_search_funnel DROP COLUMN total_clicks")
    result = _run("verify_marts.py", tmp_path)
    _assert_failed_cleanly(result)
    assert "main_analytics.fct_search_funnel: 2 rows\n" in result.stdout
    assert result.stdout.endswith("\nFunnel totals: BinderException\n")


def test_funnel_totals_weight_parent_rates_instead_of_dividing_event_volumes(change, tmp_path):
    # First day: two clicks on one search, two bookings on one click.
    # Second day: one click on a different search, no bookings.
    change("""
        UPDATE main_analytics.fct_search_funnel
        SET total_sessions = 1, total_searches = 2, total_clicks = 2, total_conversions = 2,
            click_through_rate = 0.5, conversion_rate = 0.5
        WHERE funnel_date = '2026-01-01'
    """, """
        UPDATE main_analytics.fct_search_funnel
        SET total_sessions = 1, total_searches = 8, total_clicks = 1, total_conversions = 0,
            click_through_rate = 0.125, conversion_rate = 0
        WHERE funnel_date = '2026-01-02'
    """)
    result = _run("verify_marts.py", tmp_path)
    assert (result.returncode, result.stderr) == (0, "")
    assert result.stdout.endswith("10 searches, 3 clicks, 2 conversions (CTR: 20.00%, CVR: 33.33%)\n")


def test_nulls_in_the_funnel_count_as_zero(change, tmp_path):
    change("UPDATE main_analytics.fct_search_funnel SET total_clicks = NULL, click_through_rate = NULL")
    result = _run("verify_marts.py", tmp_path)
    assert (result.returncode, result.stderr) == (0, "")
    assert result.stdout.endswith(" 0 clicks, 50 conversions (CTR: 0.00%, CVR: 0.00%)\n")


@pytest.mark.parametrize("has_data_folder", [True, False])
@pytest.mark.parametrize("script", ["verify_data.py", "verify_marts.py"])
def test_missing_database_is_not_created(tmp_path, script, has_data_folder):
    if has_data_folder:
        (tmp_path / "data").mkdir()
    before = list(tmp_path.rglob("*"))
    result = _run(script, tmp_path)
    _assert_failed_cleanly(result)
    assert result.stdout == ""
    assert result.stderr.startswith("Cannot open data/searchflow.duckdb: ")
    assert list(tmp_path.rglob("*")) == before
