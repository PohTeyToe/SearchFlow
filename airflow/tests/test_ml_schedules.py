"""Tests that docker-compose.yml provides what the training and drift DAGs use.

Runs the real task functions with stand-ins for Airflow and Docker, then checks
each container, module and path they ask for against the compose file. No model
is trained and no container is contacted.

Run with: pytest airflow/tests/test_ml_schedules.py -v
"""

import importlib.util
import json
import posixpath
import sys
from fnmatch import fnmatch
from pathlib import Path
from types import ModuleType, SimpleNamespace
from unittest.mock import MagicMock
from urllib.parse import urlsplit

import pytest
import yaml

ROOT = Path(__file__).resolve().parents[2]
DAGS_DIR = ROOT / "airflow" / "dags"
SOCKET = "/var/run/docker.sock"
SERVICES = yaml.safe_load((ROOT / "docker-compose.yml").read_text())["services"]
AIRFLOW = SERVICES["airflow-scheduler"]
RESULT = {"drift_detected": True, "drift_score": 0.5}


def host_path(service, path):
    """Where the host keeps a container path, or None if nothing is mounted there."""
    for volume in service["volumes"]:
        source, target = volume.split(":")[:2]
        if path == target or path.startswith(target + "/"):
            return posixpath.normpath(source + path[len(target):])
    return None


class FakeDocker:
    """Records what a task runs, in which container."""

    def __init__(self):
        self.runs = []
        self.restarted = []
        self.exit_code = 0
        self.on_run = lambda: None
        self.api = SimpleNamespace(
            exec_create=self._create, exec_start=self._start, exec_inspect=self._inspect
        )
        self.containers = SimpleNamespace(get=self._get)

    def _get(self, name):
        return SimpleNamespace(
            id=name, client=self, restart=lambda: self.restarted.append(name)
        )

    def _create(self, container, cmd):
        self.runs.append((container, cmd))
        return {"Id": "exec"}

    def _start(self, exec_id, stream):
        self.on_run()
        return iter([b"task output\n"])

    def _inspect(self, exec_id):
        return {"ExitCode": self.exit_code}


class FakeOperator:
    def __init__(self, task_id, python_callable=None, op_args=(), **kwargs):
        self.task_id = task_id
        self.run = lambda: python_callable(*op_args)
        self.upstream = None

    def __rshift__(self, other):
        for task in other if isinstance(other, list) else [other]:
            task.upstream = self.task_id
        return other


@pytest.fixture
def fake_docker():
    return FakeDocker()


@pytest.fixture
def load_dag(monkeypatch, fake_docker):
    """Load a real DAG file against the stand-ins."""

    def client(base_url, **kwargs):
        assert base_url == f"unix://{SOCKET}"
        assert kwargs["timeout"] is None  # the default ends silent training after 60 s
        return fake_docker

    operators = {
        "empty": ["EmptyOperator"],
        "python": ["PythonOperator", "BranchPythonOperator"],
        "trigger_dagrun": ["TriggerDagRunOperator"],
    }
    fakes = {
        "airflow": {"DAG": MagicMock()},
        "airflow.models": {"DagModel": MagicMock()},
        "docker": {"DockerClient": client},
    }
    for name, classes in operators.items():
        fakes[f"airflow.operators.{name}"] = dict.fromkeys(classes, FakeOperator)
    for name, attributes in fakes.items():
        module = ModuleType(name)
        vars(module).update(attributes)
        monkeypatch.setitem(sys.modules, name, module)
    # Airflow puts the DAGs folder on the import path
    monkeypatch.setattr(sys, "path", [str(DAGS_DIR), *sys.path])
    for name in ("DRIFT_REPORT_DIR", "HOTEL_DATA_PATH"):
        monkeypatch.delenv(name, raising=False)

    def load(name):
        spec = importlib.util.spec_from_file_location(f"_{name}_under_test", DAGS_DIR / f"{name}.py")
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        return module

    return load


def only_run(fake_docker):
    """The service, module and options of the one command that was run."""
    [(container, command)] = fake_docker.runs
    assert command[:3] == ["python", "-u", "-m"]
    module, *args = command[3:]
    [service] = [s for s in SERVICES.values() if s["container_name"] == container]
    source = ROOT / service["build"]["context"] / (module.replace(".", "/") + ".py")
    assert source.is_file(), f"{container} has no {module}"
    options = dict(zip(args[::2], args[1::2], strict=True))
    for name in options:
        assert f'add_argument("{name}"' in source.read_text(), f"{module} has no {name}"
    return service, options


def test_airflow_can_reach_docker():
    assert host_path(AIRFLOW, SOCKET) == SOCKET
    assert AIRFLOW["group_add"] == ["${DOCKER_GID:-0}"]


def test_mlflow_starts_and_accepts_the_ml_engine():
    mlflow = SERVICES["mlflow"]
    # The image does not include the driver for its postgresql:// store
    assert "pip install psycopg2-binary &&" in mlflow["command"]

    host = urlsplit(SERVICES["ml-engine"]["environment"]["MLFLOW_TRACKING_URI"]).netloc
    allowed = mlflow["environment"]["MLFLOW_SERVER_ALLOWED_HOSTS"].split(",")
    assert any(fnmatch(host, pattern) for pattern in allowed)


@pytest.mark.parametrize(
    ("task", "model"),
    [
        ("train_churn", "churn"),
        ("train_sentiment", "sentiment"),
        ("train_recommender", "recommendation"),
    ],
)
def test_training_uses_mounted_paths_the_api_reads(load_dag, fake_docker, task, model):
    getattr(load_dag("training_dag"), task).run()

    service, options = only_run(fake_docker)
    assert service is SERVICES["ml-engine"]
    for path in options.values():
        assert host_path(service, path), f"{path} is not mounted"

    model_path = options["--model-path"]
    assert model_path == f"{service['environment']['MODEL_PATH']}/{model}"
    # The training scripts save their metrics next to the models folder
    results = posixpath.normpath(f"{posixpath.dirname(model_path)}/../training_results")
    assert host_path(service, results) == "ml_engine/training_results"


def test_recommender_only_gets_the_warehouse(load_dag, fake_docker):
    """The dense user x city table for the Booking.com download needs tens of GB of memory."""
    load_dag("training_dag").train_recommender.run()

    service, options = only_run(fake_docker)
    assert set(options) == {"--duckdb-path", "--model-path"}  # no --data-dir or --synthetic
    assert host_path(service, "/app/data/raw") is None  # the script's default


def test_api_restarts_before_and_after_the_recommender(load_dag, fake_docker):
    """A failed recommender must not keep the new churn and sentiment models from being served."""
    dag = load_dag("training_dag")
    dag.serve_churn_and_sentiment.run()
    dag.serve_new_models.run()

    assert dag.train_sentiment.upstream == "train_churn"
    assert dag.serve_churn_and_sentiment.upstream == "train_sentiment"
    assert dag.train_recommender.upstream == "serve_churn_and_sentiment"
    assert dag.serve_new_models.upstream == "train_recommender"
    assert fake_docker.restarted == [SERVICES["ml-engine"]["container_name"]] * 2


def test_failed_command_fails_the_task(load_dag, fake_docker):
    fake_docker.exit_code = 137

    with pytest.raises(RuntimeError, match="137"):
        load_dag("training_dag").train_churn.run()


def test_drift_paths_are_shared_with_the_api(load_dag):
    dag = load_dag("monitoring_dag")
    ml_engine = SERVICES["ml-engine"]

    assert ml_engine["environment"]["DRIFT_REPORT_DIR"] == dag.REPORT_DIR
    for path in (dag.DATA_PATH, dag.REPORT_DIR):
        assert host_path(AIRFLOW, path), f"{path} is not mounted in Airflow"
        assert host_path(AIRFLOW, path) == host_path(ml_engine, path)


def test_drift_check_passes_on_the_new_result(load_dag, fake_docker, tmp_path, monkeypatch):
    monkeypatch.setenv("DRIFT_REPORT_DIR", str(tmp_path))
    dag = load_dag("monitoring_dag")
    fake_docker.on_run = lambda: (tmp_path / "latest_result.json").write_text(json.dumps(RESULT))
    ti = MagicMock()

    dag._check_drift(ti=ti)

    service, options = only_run(fake_docker)
    assert service is SERVICES["ml-engine"]
    assert options == {"--data-path": dag.DATA_PATH, "--report-dir": str(tmp_path)}
    ti.xcom_push.assert_called_once_with(key="drift_result", value=RESULT)


def test_failed_drift_check_does_not_pass_on_an_old_result(
    load_dag, fake_docker, tmp_path, monkeypatch
):
    monkeypatch.setenv("DRIFT_REPORT_DIR", str(tmp_path))
    (tmp_path / "latest_result.json").write_text(json.dumps(RESULT))
    fake_docker.exit_code = 1
    ti = MagicMock()

    with pytest.raises(RuntimeError):
        load_dag("monitoring_dag")._check_drift(ti=ti)

    ti.xcom_push.assert_not_called()


def test_only_training_starts_paused(load_dag):
    """Training replaces models, so somebody has to switch it on. The drift check stays on."""
    for name, paused in (("training_dag", True), ("monitoring_dag", None)):
        options = load_dag(name).DAG.call_args.kwargs
        assert options.get("is_paused_upon_creation") is paused, name


@pytest.mark.parametrize(
    ("score", "paused", "task"),
    [
        (0.5, False, "trigger_retrain"),
        (0.5, True, "retrain_paused"),  # not a request that waits unseen
        (0.1, True, "skip_retrain"),
    ],
)
def test_drift_does_not_request_a_paused_training(load_dag, score, paused, task):
    dag = load_dag("monitoring_dag")
    dag.DagModel.get_dagmodel.return_value.is_paused = paused
    ti = MagicMock()
    ti.xcom_pull.return_value = {"drift_detected": True, "drift_score": score}

    assert dag._evaluate_drift(ti=ti) == task
    assert getattr(dag, task).upstream == "evaluate_drift"


def test_paused_training_is_explained_in_the_log(load_dag, caplog):
    load_dag("monitoring_dag").retrain_paused.run()

    assert "searchflow_training is paused" in caplog.text
