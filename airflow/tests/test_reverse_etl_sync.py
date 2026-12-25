"""A failed read or write must fail the reverse-ETL task, not end as "synced".

Airflow, DuckDB, Postgres and Redis are mocks, so none of them needs to be installed.
"""

import importlib.util
import re
import sys
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest

DAG_FILE = Path(__file__).resolve().parents[1] / "dags" / "reverse_etl_dag.py"
TASKS = ["sync_user_segments", "sync_recommendations_to_redis"]


@pytest.fixture
def etl(monkeypatch):
    """The DAG module and the mocks it talks to."""
    names = ["airflow", "airflow.operators.empty", "airflow.operators.python"]
    names += ["duckdb", "psycopg2", "psycopg2.extras", "redis"]
    mocks = {name: MagicMock() for name in names}
    for name, mock in mocks.items():
        monkeypatch.setitem(sys.modules, name, mock)
    spec = importlib.util.spec_from_file_location("reverse_etl_dag_under_test", DAG_FILE)
    dag = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(dag)
    return SimpleNamespace(
        dag=dag,
        warehouse=mocks["duckdb"].connect.return_value,
        psycopg2=mocks["psycopg2"],
        postgres=mocks["psycopg2"].connect.return_value,
        execute_values=mocks["psycopg2.extras"].execute_values,
        redis=mocks["redis"].Redis.return_value,
    )


@pytest.mark.parametrize("task", TASKS)
def test_warehouse_read_error_fails_the_task(etl, task):
    etl.warehouse.execute.side_effect = RuntimeError("table does not exist")
    with pytest.raises(RuntimeError, match="table does not exist"):
        getattr(etl.dag, task)()
    etl.warehouse.close.assert_called_once()


@pytest.mark.parametrize("task", TASKS)
def test_empty_table_is_a_valid_zero(etl, task):
    etl.warehouse.execute.return_value.fetchall.return_value = []
    assert list(getattr(etl.dag, task)().values()) == [0]


def test_postgres_connect_error_keeps_its_message(etl):
    etl.warehouse.execute.return_value.fetchall.return_value = [("user-1",) * 9]
    etl.psycopg2.connect.side_effect = RuntimeError('database "searchflow" does not exist')
    with pytest.raises(RuntimeError, match='database "searchflow" does not exist'):
        etl.dag.sync_user_segments()


def test_postgres_write_error_commits_nothing_and_closes(etl):
    etl.warehouse.execute.return_value.fetchall.return_value = [("user-1",) * 9]
    etl.execute_values.side_effect = RuntimeError("value too long")
    with pytest.raises(RuntimeError, match="value too long"):
        etl.dag.sync_user_segments()
    etl.postgres.commit.assert_not_called()
    etl.postgres.close.assert_called_once()


def test_existing_users_get_every_column_updated(etl):
    etl.warehouse.execute.return_value.fetchall.return_value = [("user-1",) * 9]
    assert etl.dag.sync_user_segments() == {"segments_synced": 1}
    etl.postgres.commit.assert_called_once()
    sql = etl.execute_values.call_args.args[1]
    inserted = re.search(r"\(([^)]*)\)\s*VALUES", sql)[1].replace(",", " ").split()
    assert set(re.findall(r"(\w+) = ", sql)) == set(inserted) - {"user_id"}


def test_redis_write_error_does_not_set_last_sync(etl):
    etl.warehouse.execute.return_value.fetchall.return_value = [("user-1", "Miami", 0.9, 1)]
    etl.redis.pipeline.return_value.execute.side_effect = RuntimeError("connection lost")
    with pytest.raises(RuntimeError, match="connection lost"):
        etl.dag.sync_recommendations_to_redis()
    etl.redis.set.assert_not_called()
