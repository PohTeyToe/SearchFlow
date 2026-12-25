"""The transformation DAG must succeed without data that no DAG loads.

The hotel dataset is loaded by hand, so `make demo` and `make run-pipeline` run without it.

Run with: pytest airflow/tests/test_transformation_dag.py -v
"""

import importlib.util
import sys
from pathlib import Path
from unittest.mock import MagicMock

ROOT = Path(__file__).resolve().parents[2]
DAG_FILE = ROOT / "airflow" / "dags" / "transformation_dag.py"
MODELS = ROOT / "dbt_transform" / "models"


def test_models_on_the_hotel_dataset_are_left_out(monkeypatch):
    bash = MagicMock()
    for name in ("airflow", "airflow.operators", "airflow.operators.bash", "airflow.operators.empty"):
        monkeypatch.setitem(sys.modules, name, MagicMock(BashOperator=bash))
    spec = importlib.util.spec_from_file_location("transformation_dag", DAG_FILE)
    spec.loader.exec_module(importlib.util.module_from_spec(spec))
    commands = {call.kwargs["task_id"]: call.kwargs["bash_command"] for call in bash.call_args_list}

    hotel_models = {path.stem for path in MODELS.rglob("*.sql") if "source('hotel_bookings'" in path.read_text()}
    assert hotel_models
    for task_id in ("dbt_run_marts", "dbt_test"):
        _, _, excluded = commands[task_id].partition(" --exclude ")
        assert hotel_models <= set(excluded.split()), commands[task_id]
