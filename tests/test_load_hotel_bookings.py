"""Load made-up hotel bookings and run the real mart_ml_features SELECT on them. dbt is not needed."""

import re
import subprocess
import sys
from pathlib import Path

import duckdb
import pytest

ROOT = Path(__file__).resolve().parents[1]
ML_MART = ROOT / "dbt_transform" / "models" / "marts" / "ml"

# The real file has more columns, in another order
CSV = """\
country,total_of_special_requests,is_canceled,lead_time,stays_in_weekend_nights,stays_in_week_nights,adults,\
children,babies,market_segment,is_repeated_guest,previous_cancellations,previous_bookings_not_canceled,\
booking_changes,deposit_type,days_in_waiting_list,customer_type,adr
PRT,7,0,10,1,2,2,NA,0,Online TA,1,3,4,5,No Deposit,6,Transient,75.5
NULL,1,1,20,0,0,1,2,1,Groups,0,0,0,0,Non Refund,0,Transient-Party,-6.38
PRT,1,0,30,2,0,1,,1,Direct,0,0,0,0,Refundable,0,Group,100
PRT,1,0,40,1,1,0,NA,0,Aviation,0,0,0,0,No Deposit,0,Contract,75.5
"""
# Every mart column after booking_id. The last booking has no guests, so the model leaves it out.
FEATURES = [
    (10, 3, 75.5, 1, 3, 4, 5, 7, 6, 2, 0, 6, 2, 1 / 3, 0),
    (20, 0, -6.38, 0, 0, 0, 0, 1, 0, 4, 1, 4, 3, 0.0, 1),
    (30, 2, 100.0, 0, 0, 0, 0, 1, 0, 2, 2, 3, 1, 1.0, 0),
]


def _load(tmp_path, text):
    csv_path = tmp_path / "guest's bookings.csv"
    csv_path.write_text(text, encoding="utf-8")
    script = ROOT / "scripts" / "load_hotel_bookings.py"
    command = [sys.executable, "-B", str(script), "--csv", str(csv_path), "--database", str(tmp_path / "test.duckdb")]
    return subprocess.run(command, capture_output=True, text=True, timeout=60)


def _query(tmp_path, sql):
    with duckdb.connect(str(tmp_path / "test.duckdb")) as conn:
        return conn.execute(sql).fetchall()


def _mart_sql():
    """The model as dbt would run it: without its config block and with the source name filled in."""
    sql = (ML_MART / "mart_ml_features.sql").read_text(encoding="utf-8")
    sql = re.sub(r"\{\{\s*config\(.*?\)\s*\}\}", "", sql, flags=re.DOTALL)
    return sql.replace("{{ source('hotel_bookings', 'hotel_bookings') }}", "hotel_bookings.hotel_bookings")


def test_mart_reads_the_loaded_rows_and_types(tmp_path):
    result = _load(tmp_path, CSV)
    assert result.stdout == "[OK] Loaded 4 rows into hotel_bookings.hotel_bookings\n", result.stderr

    _query(tmp_path, f"CREATE TABLE mart AS {_mart_sql()}")
    contract = re.findall(r"- name: (\w+)\n +data_type: (\w+)", (ML_MART / "_ml.yml").read_text(encoding="utf-8"))
    assert [row[1:3] for row in _query(tmp_path, "PRAGMA table_info('mart')")] == contract
    assert [row[1:] for row in _query(tmp_path, "SELECT * FROM mart ORDER BY lead_time")] == FEATURES


def test_second_load_replaces_the_table(tmp_path):
    for _ in range(2):
        assert _load(tmp_path, CSV).returncode == 0
    assert _query(tmp_path, "SELECT count(*) FROM hotel_bookings.hotel_bookings") == [(4,)]


@pytest.mark.parametrize("bad", [CSV.replace(",75.5", ",oops"), CSV.replace("adr", "price")])
def test_bad_file_leaves_the_old_table(tmp_path, bad):
    assert _load(tmp_path, CSV).returncode == 0
    before = _query(tmp_path, "SELECT * FROM hotel_bookings.hotel_bookings")
    assert _load(tmp_path, bad).returncode == 1
    assert _query(tmp_path, "SELECT * FROM hotel_bookings.hotel_bookings") == before
