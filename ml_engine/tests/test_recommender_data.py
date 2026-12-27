"""Which data the recommender trains on, and when it must refuse.

Runs the real ``train_recommender`` until it has its data and stops it there, so
nothing is fitted or evaluated. MLflow is a mock.
"""

import subprocess
import sys
from unittest.mock import MagicMock

import duckdb
import pytest
from src.training import train_recommender as trainer

WAREHOUSE = """
CREATE SCHEMA main_staging;
CREATE SCHEMA main_intermediate;
CREATE TABLE main_intermediate.int_user_journeys (user_id VARCHAR, click_event_id VARCHAR, result_destination VARCHAR);
CREATE TABLE main_staging.stg_search_events (user_id VARCHAR, search_query VARCHAR);
CREATE TABLE main_staging.stg_click_events (user_id VARCHAR, result_destination VARCHAR);
"""
# Another process with the write lock, as ingestion and the Kafka consumer take it
LOCK = """
import sys, duckdb
conn = duckdb.connect(sys.argv[1])
print("locked", flush=True)
sys.stdin.read()
"""


class DataChosen(Exception):
    """Raised in place of building the model's inputs. Carries the items to train on."""


@pytest.fixture
def warehouse(tmp_path):
    path = tmp_path / "warehouse.duckdb"
    with duckdb.connect(str(path)) as conn:
        conn.execute(WAREHOUSE)
        conn.execute("INSERT INTO main_staging.stg_search_events VALUES ('ada', 'hotels in rome')")
    return path


@pytest.fixture
def train(monkeypatch, tmp_path):
    def stop(items):
        raise DataChosen(items)

    monkeypatch.setattr(trainer, "mlflow", MagicMock())
    monkeypatch.setattr(trainer, "generate_item_features", stop)
    return lambda path, **options: trainer.train_recommender(
        str(path), str(tmp_path / "model"), str(tmp_path / "no_data"), **options
    )


def chosen_items(train, path, **options):
    with pytest.raises(DataChosen) as chosen:
        train(path, **options)
    return chosen.value.args[0]


def test_warehouse_is_used(train, warehouse):
    assert chosen_items(train, warehouse) == ["hotels in rome"]


def test_locked_warehouse_is_refused(train, warehouse):
    holder = subprocess.Popen(
        [sys.executable, "-c", LOCK, str(warehouse)], stdin=subprocess.PIPE, stdout=subprocess.PIPE
    )
    try:
        assert holder.stdout.readline().strip() == b"locked"
        with pytest.raises(duckdb.IOException, match="lock"):
            train(warehouse)
    finally:
        holder.communicate()
    assert chosen_items(train, warehouse) == ["hotels in rome"]  # the retry


@pytest.mark.parametrize("content", [None, b"not a database" * 1000], ids=["missing", "damaged"])
def test_unreadable_warehouse_is_refused(train, tmp_path, content):
    path = tmp_path / "unreadable.duckdb"
    if content:
        path.write_bytes(content)

    with pytest.raises(duckdb.IOException):
        train(path)


def test_warehouse_without_users_is_refused(train, warehouse):
    with duckdb.connect(str(warehouse)) as conn:
        conn.execute("UPDATE main_staging.stg_search_events SET user_id = NULL")

    with pytest.raises(ValueError, match="--synthetic"):
        train(warehouse)


def test_made_up_users_only_on_request(train, warehouse, capsys):
    items = chosen_items(train, warehouse, synthetic=True)

    assert "hotels in rome" not in items
    assert "Source: synthetic" in capsys.readouterr().out


def test_only_validated_clicks_become_positive_interactions(warehouse):
    with duckdb.connect(str(warehouse)) as conn:
        conn.execute("""
            INSERT INTO main_staging.stg_click_events VALUES
                ('ada', 'Rome'), ('ada', 'orphan'), ('ada', 'different session');
            INSERT INTO main_intermediate.int_user_journeys VALUES ('ada', 'valid', 'Rome')
        """)
    pairs = trainer.load_interaction_data(str(warehouse))
    assert sorted(pairs.itertuples(index=False, name=None)) == [
        ("ada", "Rome", 3.0), ("ada", "hotels in rome", 1.0)
    ]
