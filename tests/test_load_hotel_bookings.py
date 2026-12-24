"""Load synthetic hotel bookings and run the real mart_ml_features SELECT on them. dbt is not needed."""

import csv
import importlib.util
import io
import re
import subprocess
import sys
from pathlib import Path

import duckdb
import pytest

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "scripts" / "load_hotel_bookings.py"
ML_MART = ROOT / "dbt_transform" / "models" / "marts" / "ml"

spec = importlib.util.spec_from_file_location("load_hotel_bookings", SCRIPT)
loader = importlib.util.module_from_spec(spec)
spec.loader.exec_module(loader)

# In every row, so it shows up if an error prints CSV contents
PRIVATE = "private-value"

BOOKING = {
    "country": PRIVATE,
    "total_of_special_requests": "1",
    "is_canceled": "0",
    "lead_time": "40",
    "stays_in_weekend_nights": "1",
    "stays_in_week_nights": "1",
    "adults": "1",
    "children": "2",
    "babies": "0",
    "agent": "NULL",
    "market_segment": "Aviation",
    "is_repeated_guest": "0",
    "previous_cancellations": "0",
    "previous_bookings_not_canceled": "0",
    "booking_changes": "0",
    "deposit_type": "No Deposit",
    "days_in_waiting_list": "0",
    "customer_type": "Contract",
    "adr": "75.5",
}
BOOKINGS = [
    BOOKING
    | {"lead_time": "10", "stays_in_week_nights": "2", "adults": "2", "children": "NA", "is_repeated_guest": "1"}
    | {"previous_cancellations": "3", "previous_bookings_not_canceled": "4", "booking_changes": "5"}
    | {"days_in_waiting_list": "6", "total_of_special_requests": "7"}
    | {"market_segment": "Online TA", "customer_type": "Transient"},
    BOOKING
    | {"lead_time": "20", "stays_in_weekend_nights": "0", "stays_in_week_nights": "0", "children": "NULL"}
    | {"babies": "1", "adr": "-6.38", "is_canceled": "1"}
    | {"deposit_type": "Non Refund", "market_segment": "Groups", "customer_type": "Transient-Party"},
    BOOKING
    | {"lead_time": "30", "stays_in_weekend_nights": "2", "stays_in_week_nights": "0", "children": ""}
    | {"babies": "1", "adr": "100"}
    | {"deposit_type": "Refundable", "market_segment": "Direct", "customer_type": "Group"},
    BOOKING,
    # No guests, so the model leaves it out
    BOOKING | {"lead_time": "50", "adults": "0", "children": "NA"},
]
# Every mart column after booking_id, whose order is not fixed
FEATURES = [
    (10, 3, 75.5, 1, 3, 4, 5, 7, 6, 2, 0, 6, 2, 1 / 3, 0),
    (20, 0, -6.38, 0, 0, 0, 0, 1, 0, 2, 1, 4, 3, 0.0, 1),
    (30, 2, 100.0, 0, 0, 0, 0, 1, 0, 2, 2, 3, 1, 1.0, 0),
    (40, 2, 75.5, 0, 0, 0, 0, 1, 0, 3, 0, 0, 0, 0.5, 0),
]


def _csv_text(bookings):
    text = io.StringIO()
    writer = csv.DictWriter(text, fieldnames=list(BOOKING), lineterminator="\n")
    writer.writeheader()
    writer.writerows(bookings)
    return text.getvalue()


def _mart_sql():
    """The model as dbt would run it: without its config block and with the source name filled in."""
    sql = (ML_MART / "mart_ml_features.sql").read_text(encoding="utf-8")
    sql, configs = re.subn(r"\{\{\s*config\(.*?\)\s*\}\}", "", sql, flags=re.DOTALL)
    source = "{{ source('hotel_bookings', 'hotel_bookings') }}"
    assert (configs, sql.count(source)) == (1, 1)
    sql = sql.replace(source, "hotel_bookings.hotel_bookings")
    assert "{{" not in sql and "{%" not in sql
    return sql


@pytest.fixture
def paths(tmp_path):
    """A valid CSV, and a database that has raw events but no hotel table."""
    csv_path, database = tmp_path / "hotel_bookings.csv", tmp_path / "searchflow.duckdb"
    csv_path.write_text(_csv_text(BOOKINGS), encoding="utf-8")
    with duckdb.connect(str(database)) as conn:
        conn.execute("CREATE SCHEMA raw")
        conn.execute("CREATE TABLE raw.search_events AS SELECT 'e1' AS event_id")
    return csv_path, database


def _add_old_table(database):
    with duckdb.connect(str(database)) as conn:
        conn.execute("CREATE SCHEMA hotel_bookings")
        conn.execute("CREATE TABLE hotel_bookings.hotel_bookings AS SELECT 'old' AS marker")


def _contents(database):
    """Every table with its rows."""
    with duckdb.connect(str(database)) as conn:
        names = conn.execute(
            "SELECT schema_name || '.' || table_name FROM duckdb_tables() WHERE NOT internal ORDER BY 1"
        ).fetchall()
        return {name: conn.execute(f"SELECT * FROM {name} ORDER BY ALL").fetchall() for (name,) in names}


def _args(paths, *extra):
    csv_path, database = paths
    return ["--csv", str(csv_path), "--database", str(database), *extra]


def _assert_fails(capsys, args, expected):
    assert loader.main(args) == 1
    output = capsys.readouterr()
    assert output.out == ""
    assert expected in output.err
    assert PRIVATE not in output.err


def test_command_loads_what_the_mart_needs(paths):
    result = subprocess.run(
        [sys.executable, "-B", str(SCRIPT), *_args(paths)], capture_output=True, text=True, timeout=60
    )
    assert (result.returncode, result.stderr) == (0, "")
    assert result.stdout == "[OK] Loaded 5 rows into hotel_bookings.hotel_bookings\n"

    contract = re.findall(
        r"- name: (\w+)\n +data_type: (\w+)", (ML_MART / "_ml.yml").read_text(encoding="utf-8")
    )
    assert len(contract) == 16
    with duckdb.connect(str(paths[1])) as conn:
        children = conn.execute("SELECT children FROM hotel_bookings.hotel_bookings ORDER BY lead_time").fetchall()
        assert children == [(None,), (None,), (None,), (2,), (None,)]
        conn.execute(f"CREATE TABLE mart AS {_mart_sql()}")
        assert [row[1:3] for row in conn.execute("PRAGMA table_info('mart')").fetchall()] == contract
        mart = conn.execute("SELECT * FROM mart ORDER BY lead_time").fetchall()
    assert [row[1:] for row in mart] == FEATURES
    assert sorted(row[0] for row in mart) == [1, 2, 3, 4]


def test_existing_table_is_replaced_only_on_request(paths, capsys):
    _add_old_table(paths[1])
    before = _contents(paths[1])
    _assert_fails(capsys, _args(paths), "already exists")
    assert _contents(paths[1]) == before

    assert loader.main(_args(paths, "--replace")) == 0
    after = _contents(paths[1])
    assert len(after.pop("hotel_bookings.hotel_bookings")) == 5
    assert after == {"raw.search_events": [("e1",)]}


@pytest.mark.parametrize(
    ("column", "value"),
    [
        ("lead_time", PRIVATE),
        ("lead_time", ""),
        ("lead_time", "NA"),
        ("lead_time", "-1"),
        ("lead_time", "1.5"),
        ("lead_time", " 1"),
        ("lead_time", "1\n"),
        ("lead_time", "\u0661"),
        ("lead_time", "9" * 16),
        ("adults", "NULL"),
        ("children", "null"),
        ("children", "1.0"),
        ("is_canceled", "2"),
        ("is_repeated_guest", ""),
        ("adr", ""),
        ("adr", "nan"),
        ("adr", "inf"),
        ("adr", "1,5"),
        ("deposit_type", ""),
        ("deposit_type", "Non Refund "),
        ("market_segment", "NA"),
        ("market_segment", "n/a"),
        ("customer_type", "NULL"),
        ("customer_type", "null"),
    ],
)
def test_bad_value_changes_nothing(paths, capsys, column, value):
    _add_old_table(paths[1])
    before = _contents(paths[1])
    paths[0].write_text(_csv_text([BOOKING, BOOKING | {column: value}]), encoding="utf-8")
    # A quoted line break makes the record end one line later
    line = 3 + value.count("\n")
    _assert_fails(capsys, _args(paths, "--replace"), f"line {line}, column {column}.")
    assert _contents(paths[1]) == before


GOOD = _csv_text(BOOKINGS)


@pytest.mark.parametrize(
    ("content", "expected"),
    [
        (b"", "exactly once: is_canceled, lead_time"),
        (GOOD.splitlines()[0].encode(), "no bookings"),
        (GOOD.replace("adr", "ADR", 1).encode(), "exactly once: adr."),
        (GOOD.replace("country", "adr", 1).encode(), "exactly once: adr."),
        (GOOD.encode() + b"1,2\n", "Line 7 has 2 fields, the header has 19."),
        (GOOD.rstrip().encode() + b",extra\n", "Line 6 has 20 fields, the header has 19."),
        (GOOD.encode() + b"\n", "Line 7 has 0 fields, the header has 19."),
        (GOOD.encode() + b'"open', "Cannot read the CSV file (Error)."),
        (GOOD.encode() + b"\xff", "Cannot read the CSV file (UnicodeDecodeError)."),
        (None, "Cannot read the CSV file (FileNotFoundError)."),
    ],
    ids=["empty", "header_only", "no_adr", "two_adr", "short", "long", "blank_line", "open_quote", "encoding", "no_file"],
)
def test_bad_file_changes_nothing(paths, capsys, content, expected):
    _add_old_table(paths[1])
    before = _contents(paths[1])
    if content is None:
        paths[0].unlink()
    else:
        paths[0].write_bytes(content)
    _assert_fails(capsys, _args(paths, "--replace"), expected)
    assert _contents(paths[1]) == before


class _FailingConnection:
    """A real connection on which one method fails. A failing insert stores its first row before it fails."""

    def __init__(self, connection, method):
        self._connection = connection
        self._method = method

    def __getattr__(self, name):
        if name != self._method:
            return getattr(self._connection, name)

        def fail(*args):
            if name == "executemany":
                self._connection.executemany(args[0], args[1][:1])
            raise duckdb.IOException(PRIVATE)

        return fail


@pytest.mark.parametrize("old_table", [True, False])
@pytest.mark.parametrize(
    ("method", "expected"),
    [("executemany", "Nothing was changed."), ("commit", "Check hotel_bookings.hotel_bookings before")],
)
def test_failed_transaction_is_rolled_back(paths, capsys, monkeypatch, method, expected, old_table):
    if old_table:
        _add_old_table(paths[1])
    before = _contents(paths[1])
    connect = duckdb.connect
    with monkeypatch.context() as patch:
        patch.setattr(duckdb, "connect", lambda path: _FailingConnection(connect(path), method))
        _assert_fails(capsys, _args(paths, "--replace"), expected)
    assert _contents(paths[1]) == before


def test_view_is_never_replaced(paths, capsys):
    with duckdb.connect(str(paths[1])) as conn:
        conn.execute("CREATE SCHEMA hotel_bookings")
        conn.execute("CREATE VIEW hotel_bookings.hotel_bookings AS SELECT 'old' AS marker")
    _assert_fails(capsys, _args(paths), "already exists")
    _assert_fails(capsys, _args(paths, "--replace"), "Nothing was changed.")
    with duckdb.connect(str(paths[1])) as conn:
        assert conn.execute("SELECT * FROM hotel_bookings.hotel_bookings").fetchall() == [("old",)]


def test_missing_database_is_not_created(paths, capsys):
    paths[1].unlink()
    _assert_fails(capsys, _args(paths), "Cannot read the database file (FileNotFoundError).")
    assert not paths[1].exists()


@pytest.mark.parametrize(
    ("content", "expected"),
    [
        (b"", "is not a DuckDB database"),
        (PRIVATE.encode() * 1000, "is not a DuckDB database"),
        (bytes(8) + b"DUCK" + PRIVATE.encode() * 1000, "Cannot open the database"),
    ],
    ids=["empty", "other", "damaged"],
)
def test_unusable_database_file_is_left_alone(paths, capsys, content, expected):
    paths[1].write_bytes(content)
    _assert_fails(capsys, _args(paths, "--replace"), expected)
    assert paths[1].read_bytes() == content
