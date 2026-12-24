"""Failure, retry and cleanup tests for the reverse-ETL DAG callables.

Every service is an in-memory fake holding synthetic rows. The fakes replace
airflow, duckdb, psycopg2 and redis in ``sys.modules`` before the DAG file loads,
whether or not the real packages are installed. Python-level socket connections
are also blocked as a backstop.

One test runs the DAG with the installed redis package instead of the fake, with
its connection methods stubbed. It is skipped when redis is not installed.

Run with: pytest airflow/tests/test_reverse_etl_sync.py -v
"""

import importlib.util
import re
import socket
import sys
import traceback
from datetime import datetime, timedelta
from pathlib import Path
from types import ModuleType, SimpleNamespace

import pytest

try:
    import redis as installed_redis
except ImportError:
    installed_redis = None

ROOT = Path(__file__).resolve().parents[2]
DAG_FILE = ROOT / "airflow" / "dags" / "reverse_etl_dag.py"
CONTRACT_FILE = (
    ROOT / "dbt_transform" / "models" / "marts" / "marketing" / "_marketing.yml"
)

SEGMENTS = "main_marketing.mart_user_segments"
RECOS = "main_marketing.mart_recommendations"
LAST_SYNC = "searchflow:reco:last_sync"
WEEK = 60 * 60 * 24 * 7

# Planted in every fake driver error and in the environment. Must never be logged.
PASSWORD = "synthetic-password"
USER_ID = "synthetic-user-1"
PRIVATE = f"login failed password={PASSWORD} Key (user_id)=({USER_ID})"


# ---------------------------------------------------------------------------
# Fake drivers
# ---------------------------------------------------------------------------


class DuckError(Exception):
    pass


class DuckCatalogError(DuckError):
    pass


class PgError(Exception):
    pgcode = None


class PgDataError(PgError):
    pgcode = "22001"


class PgLockTimeoutError(PgError):
    pgcode = "55P03"


class PgStatementTimeoutError(PgError):
    pgcode = "57014"


class RedisError(Exception):
    pass


class RedisConnectionError(RedisError):
    pass


class RedisTimeoutError(RedisError):
    pass


class TaskKilledError(Exception):
    """Stands in for the ordinary exception some Airflow versions raise on SIGTERM."""


class Services:
    """State of the fake systems, plus errors to raise at named steps."""

    def __init__(self):
        self.tables = {}
        self.crm = {}
        self.hashes = {}
        self.ttls = {}
        self.strings = {}
        self.errors = {}
        self.config = {}
        self.steps = []
        self.opened = []
        self.closed = []

    def step(self, name):
        self.steps.append(name)
        if name in self.errors:
            raise self.errors[name]

    def open(self, name):
        self.step(f"{name}.connect")
        self.opened.append(name)

    def close(self, name):
        self.closed.append(name)
        self.step(f"{name}.close")


def contract_columns(table):
    """Columns dbt enforces for a marketing mart, read from its contract."""
    model = table.rsplit(".", 1)[-1]
    text = CONTRACT_FILE.read_text(encoding="utf-8")
    section = re.split(r"^  - name: ", text.split(f"  - name: {model}\n")[1], flags=re.M)[0]
    return re.findall(r"- name: (\w+)\n\s+data_type:", section)


class FakeWarehouse:
    """Returns the selected columns, up to any LIMIT. Ignores WHERE and ORDER BY."""

    def __init__(self, services):
        self.services = services
        self.rows = []

    def execute(self, sql):
        self.services.step("duckdb.execute")
        columns, table = re.search(r"SELECT(.*?)FROM\s+([\w.]+)", sql, re.S).groups()
        columns = [column.strip() for column in columns.split(",")]
        if table not in self.services.tables:
            raise DuckCatalogError(PRIVATE)
        if not set(columns) <= set(contract_columns(table)):
            raise DuckError("column is not in the dbt contract")
        self.rows = [
            tuple(row[column] for column in columns)
            for row in self.services.tables[table]
        ]
        if limit := re.search(r"LIMIT\s+(\d+)", sql):
            self.rows = self.rows[: int(limit[1])]
        return self

    def fetchall(self):
        self.services.step("duckdb.fetchall")
        return self.rows

    def close(self):
        self.services.close("duckdb")


class FakePostgres:
    """One connection. Writes reach the CRM only on commit."""

    def __init__(self, services):
        self.services = services
        self.staged = dict(services.crm)

    def cursor(self):
        self.services.step("psycopg2.cursor")
        # Separate from the connection: closing a cursor must not count as closing it
        return SimpleNamespace(
            services=self.services,
            staged=self.staged,
            execute=lambda sql: self.services.step("psycopg2.execute"),
            close=lambda: None,
        )

    def commit(self):
        self.services.step("psycopg2.commit")
        self.services.crm = dict(self.staged)
        # The server committed, but the client may still lose the reply
        self.services.step("psycopg2.commit_reply")

    def close(self):
        self.services.close("psycopg2")


def fake_execute_values(cursor, sql, rows):
    """Insert rows. On conflict, change only the columns the SQL sets."""
    table, columns = re.search(r"INSERT INTO\s+(\w+)\s*\(([^)]*)\)", sql).groups()
    assert table == "crm_user_segments"
    columns = [column.strip() for column in columns.split(",")]
    updated = re.findall(r"(\w+) = EXCLUDED\.\1\b", sql)
    if "synced_at = CURRENT_TIMESTAMP" in sql:
        updated.append("synced_at")
    for row in rows:
        record = dict(zip(columns, row, strict=True))
        user_id = record["user_id"]
        if user_id in cursor.staged:
            if "ON CONFLICT (user_id) DO UPDATE" not in sql:
                raise PgError("duplicate key")
            record = {
                **cursor.staged[user_id],
                **{column: record[column] for column in updated},
            }
        cursor.staged[user_id] = record
        # Fails after a row was staged, so a partial write would be visible
        cursor.services.step("psycopg2.execute_values")


class FakeRetry:
    def __init__(self, backoff, retries):
        self.retries = retries


class FakeRedis:
    """Resends failed commands 10 times unless told otherwise, like redis-py 8.2.0."""

    def __init__(self, services, retry):
        self.services = services
        self.resends = retry.retries if retry else 10
        self.connection_pool = SimpleNamespace(
            disconnect=lambda: services.close("redis")
        )

    def send(self, command):
        for resends_left in range(self.resends, -1, -1):
            try:
                return command()
            except (RedisConnectionError, RedisTimeoutError):
                if not resends_left:
                    raise

    def ping(self):
        self.send(lambda: self.services.step("redis.ping"))

    def pipeline(self):
        return FakePipeline(self)

    def set(self, key, value):
        def command():
            self.services.step("redis.set")
            self.services.strings[key] = value

        self.send(command)


class FakePipeline:
    """Queues commands and applies them together, like MULTI/EXEC.

    A resend repeats the whole transaction, even if the server already applied it.
    """

    def __init__(self, client):
        self.services = client.services
        self.send = client.send
        self.queue = []

    def delete(self, key):
        self.queue.append(lambda: self.services.hashes.pop(key, None))

    def hset(self, key, mapping):
        self.queue.append(
            lambda: self.services.hashes.setdefault(key, {}).update(mapping)
        )

    def expire(self, key, seconds):
        self.queue.append(lambda: self.services.ttls.update({key: seconds}))

    def execute(self):
        self.send(self.transaction)

    def transaction(self):
        self.services.step("redis.pipeline")
        for command in self.queue:
            command()
        # The server applied the commands, but the client may lose the reply
        self.services.step("redis.pipeline_reply")


# ---------------------------------------------------------------------------
# Fake Airflow and fixtures
# ---------------------------------------------------------------------------


class FakeDag:
    def __init__(self, dag_id, **kwargs):
        self.dag_id = dag_id
        self.kwargs = kwargs

    def __enter__(self):
        return self

    def __exit__(self, *exc_info):
        return None


class FakeOperator:
    def __init__(self, task_id, **kwargs):
        self.task_id = task_id
        self.kwargs = kwargs
        self.upstream = []

    def __rshift__(self, other):
        for task in other if isinstance(other, list) else [other]:
            task.upstream.append(self.task_id)
        return other

    def __rrshift__(self, others):
        self.upstream.extend(task.task_id for task in others)
        return self


def _module(name, **attributes):
    module = ModuleType(name)
    vars(module).update(attributes)
    return module


@pytest.fixture
def services():
    return Services()


@pytest.fixture
def dag_module(monkeypatch, services):
    """The DAG file, loaded privately against fakes only."""

    def no_network(*args, **kwargs):
        raise AssertionError("test tried to use the network")

    for name in ("connect", "connect_ex"):
        monkeypatch.setattr(socket.socket, name, no_network)
    for name in ("create_connection", "getaddrinfo"):
        monkeypatch.setattr(socket, name, no_network)

    def duckdb_connect(path, read_only=False):
        assert read_only, "the reverse-ETL must not take the warehouse write lock"
        services.open("duckdb")
        return FakeWarehouse(services)

    def psycopg2_connect(**config):
        assert config["password"] == PASSWORD
        services.config["psycopg2"] = config
        services.open("psycopg2")
        return FakePostgres(services)

    def redis_client(**config):
        services.config["redis"] = config
        services.open("redis")
        return FakeRedis(services, config.get("retry"))

    extras = _module("psycopg2.extras", execute_values=fake_execute_values)
    fakes = [
        _module("airflow", DAG=FakeDag),
        _module("airflow.operators"),
        _module("airflow.operators.empty", EmptyOperator=FakeOperator),
        _module("airflow.operators.python", PythonOperator=FakeOperator),
        _module("duckdb", connect=duckdb_connect, Error=DuckError),
        _module("psycopg2", connect=psycopg2_connect, Error=PgError, extras=extras),
        extras,
        _module("redis", Redis=redis_client, RedisError=RedisError),
        _module("redis.backoff", NoBackoff=SimpleNamespace),
        _module("redis.retry", Retry=FakeRetry),
    ]
    for fake in fakes:
        monkeypatch.setitem(sys.modules, fake.__name__, fake)

    for name in ("DUCKDB_PATH", "POSTGRES_HOST", "REDIS_HOST"):
        monkeypatch.setenv(name, "synthetic.invalid")
    monkeypatch.setenv("POSTGRES_PORT", "1")
    monkeypatch.setenv("REDIS_PORT", "1")
    monkeypatch.setenv("POSTGRES_PASSWORD", PASSWORD)

    spec = importlib.util.spec_from_file_location("_reverse_etl_under_test", DAG_FILE)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def segment_row(user_id):
    return {
        "user_id": user_id,
        "segment": "regular",
        "engagement_score": 42.0,
        "lifetime_revenue": 12.5,
        "lifetime_conversions": 1,
        "primary_platform": "web",
        "primary_country": "CA",
        "first_seen_at": datetime(2026, 1, 1),
        "last_seen_at": datetime(2026, 1, 2),
    }


def reco_row(user_id, destination, score=0.9, rank=1):
    return {
        "user_id": user_id,
        "recommended_destination": destination,
        "recommendation_score": score,
        "rank": rank,
    }


@pytest.fixture
def filled(services):
    services.tables = {
        SEGMENTS: [segment_row(USER_ID), segment_row("synthetic-user-2")],
        RECOS: [
            reco_row(USER_ID, "Alpha"),
            reco_row(USER_ID, "Beta", score=0.6, rank=2),
            reco_row("synthetic-user-2", "Alpha"),
        ],
    }
    return services


def assert_failure_is_safe(excinfo, capsys):
    """Neither the rendered traceback nor the task output quotes the driver."""
    logged = "".join(traceback.format_exception(excinfo.value))
    captured = capsys.readouterr()
    logged += captured.out + captured.err
    assert PASSWORD not in logged
    assert USER_ID not in logged
    assert "Synced" not in logged


TASKS = pytest.mark.parametrize(
    "task", ["sync_user_segments", "sync_recommendations_to_redis"]
)


# ---------------------------------------------------------------------------
# Valid runs
# ---------------------------------------------------------------------------


def test_segments_are_written_and_counted(dag_module, filled):
    assert dag_module.sync_user_segments() == {"segments_synced": 2}
    assert set(filled.crm) == {USER_ID, "synthetic-user-2"}
    record = filled.crm[USER_ID]
    assert record.pop("synced_at")
    assert record == segment_row(USER_ID)
    assert filled.closed == ["duckdb", "psycopg2"]


def test_large_mart_is_synced_completely(dag_module, services):
    total = 10_001  # one more than the row cap this sync used to have
    services.tables[SEGMENTS] = [segment_row(f"synthetic-{n}") for n in range(total)]
    assert dag_module.sync_user_segments() == {"segments_synced": total}
    assert len(services.crm) == total


def test_recommendations_replace_old_ones(dag_module, filled):
    key = f"searchflow:reco:{USER_ID}"
    filled.hashes[key] = {"Outdated": 0.7}

    assert dag_module.sync_recommendations_to_redis() == {"users_updated": 2}
    assert filled.hashes == {
        key: {"Alpha": 0.9, "Beta": 0.6},
        "searchflow:reco:synthetic-user-2": {"Alpha": 0.9},
    }
    assert filled.ttls == dict.fromkeys(filled.hashes, WEEK)
    assert LAST_SYNC in filled.strings
    assert filled.closed == ["duckdb", "redis"]


@pytest.mark.parametrize(
    ("task", "result"),
    [
        ("sync_user_segments", {"segments_synced": 0}),
        ("sync_recommendations_to_redis", {"users_updated": 0}),
    ],
)
def test_empty_mart_is_a_valid_result(dag_module, services, task, result):
    services.tables = {SEGMENTS: [], RECOS: []}
    assert getattr(dag_module, task)() == result
    assert services.opened == services.closed == ["duckdb"]


# ---------------------------------------------------------------------------
# Negative controls: each of these used to end as a successful task
# ---------------------------------------------------------------------------


@TASKS
@pytest.mark.parametrize("step", ["duckdb.execute", "duckdb.fetchall"])
def test_warehouse_read_error_is_not_an_empty_result(
    dag_module, filled, capsys, task, step
):
    filled.errors[step] = DuckError(PRIVATE)
    with pytest.raises(RuntimeError, match=r"^Warehouse read failed: DuckError$") as e:
        getattr(dag_module, task)()
    assert_failure_is_safe(e, capsys)
    assert filled.opened == filled.closed == ["duckdb"]


@TASKS
def test_missing_mart_is_not_an_empty_result(dag_module, services, capsys, task):
    with pytest.raises(RuntimeError, match=r"DuckCatalogError$") as e:
        getattr(dag_module, task)()
    assert_failure_is_safe(e, capsys)
    assert services.opened == services.closed == ["duckdb"]


@pytest.mark.parametrize(
    "step",
    [
        "psycopg2.connect",
        "psycopg2.cursor",
        "psycopg2.execute",
        "psycopg2.execute_values",
        "psycopg2.commit",
    ],
)
def test_postgres_error_fails_then_retry_succeeds(dag_module, filled, capsys, step):
    filled.errors[step] = PgDataError(PRIVATE)
    with pytest.raises(
        RuntimeError, match=r"^Postgres sync failed: PgDataError, SQLSTATE 22001$"
    ) as e:
        dag_module.sync_user_segments()
    assert_failure_is_safe(e, capsys)
    assert filled.crm == {}
    assert filled.opened == filled.closed

    filled.errors.clear()
    assert dag_module.sync_user_segments() == {"segments_synced": 2}
    assert len(filled.crm) == 2


@pytest.mark.parametrize("step", ["redis.ping", "redis.pipeline", "redis.set"])
def test_redis_error_fails_then_retry_succeeds(dag_module, filled, capsys, step):
    filled.errors[step] = RedisConnectionError(PRIVATE)
    with pytest.raises(
        RuntimeError, match=r"^Redis sync failed: RedisConnectionError$"
    ) as e:
        dag_module.sync_recommendations_to_redis()
    assert_failure_is_safe(e, capsys)
    assert LAST_SYNC not in filled.strings
    assert filled.opened == filled.closed == ["duckdb", "redis"]

    filled.errors.clear()
    assert dag_module.sync_recommendations_to_redis() == {"users_updated": 2}
    assert LAST_SYNC in filled.strings


# ---------------------------------------------------------------------------
# Stalled services: waits are limited, and a limit that trips is a real failure
# ---------------------------------------------------------------------------


def test_postgres_waits_are_limited(dag_module, filled):
    dag_module.sync_user_segments()
    limits = {
        "connect_timeout": 10,
        "keepalives_idle": 30,
        "keepalives_interval": 10,
        "keepalives_count": 3,
        "tcp_user_timeout": 60_000,
        "options": "-c lock_timeout=30s -c statement_timeout=60s",
    }
    assert limits.items() <= filled.config["psycopg2"].items()


def test_redis_waits_are_limited(dag_module, filled):
    dag_module.sync_recommendations_to_redis()
    limits = {"socket_connect_timeout": 10, "socket_timeout": 60}
    assert limits.items() <= filled.config["redis"].items()


@pytest.mark.parametrize(
    ("task", "step", "error", "message"),
    [
        (
            "sync_user_segments",
            "psycopg2.execute_values",
            error,
            f"Postgres sync failed: {error.__name__}, SQLSTATE {error.pgcode}",
        )
        for error in (PgLockTimeoutError, PgStatementTimeoutError)
    ]
    + [
        (
            "sync_recommendations_to_redis",
            "redis.pipeline",
            RedisTimeoutError,
            "Redis sync failed: RedisTimeoutError",
        )
    ],
)
def test_timeout_before_a_write_lands_fails_the_task(
    dag_module, filled, capsys, task, step, error, message
):
    filled.errors[step] = error(PRIVATE)
    with pytest.raises(RuntimeError, match=f"^{message}$") as e:
        getattr(dag_module, task)()
    assert_failure_is_safe(e, capsys)
    assert filled.crm == filled.hashes == {}
    assert filled.opened == filled.closed


# ---------------------------------------------------------------------------
# Retries after a write that landed but was not acknowledged
# ---------------------------------------------------------------------------


def test_segments_retry_after_lost_commit_reply_adds_nothing(dag_module, filled):
    filled.errors["psycopg2.commit_reply"] = PgError(PRIVATE)
    with pytest.raises(RuntimeError):
        dag_module.sync_user_segments()
    assert len(filled.crm) == 2

    filled.errors.clear()
    filled.crm[USER_ID]["synced_at"] = None
    changed = {
        "user_id": USER_ID,
        "segment": "at_risk",
        "engagement_score": 7.0,
        "lifetime_revenue": 99.0,
        "lifetime_conversions": 3,
        "primary_platform": "ios",
        "primary_country": "US",
        "first_seen_at": datetime(2025, 12, 1),
        "last_seen_at": datetime(2026, 2, 1),
    }
    filled.tables[SEGMENTS][0] = changed
    assert dag_module.sync_user_segments() == {"segments_synced": 2}
    assert len(filled.crm) == 2
    # Every synced column follows the mart, not only the segment
    record = filled.crm[USER_ID]
    assert record.pop("synced_at")
    assert record == changed


def test_recommendations_retry_after_lost_reply_adds_nothing(dag_module, filled):
    filled.errors["redis.pipeline_reply"] = RedisConnectionError(PRIVATE)
    with pytest.raises(RuntimeError):
        dag_module.sync_recommendations_to_redis()
    landed = {key: dict(value) for key, value in filled.hashes.items()}
    assert len(landed) == 2

    filled.errors.clear()
    assert dag_module.sync_recommendations_to_redis() == {"users_updated": 2}
    assert filled.hashes == landed


@pytest.mark.parametrize("error", [RedisConnectionError, RedisTimeoutError])
@pytest.mark.parametrize(
    "step", ["redis.ping", "redis.pipeline", "redis.pipeline_reply", "redis.set"]
)
def test_failed_redis_command_is_sent_once(dag_module, filled, capsys, step, error):
    """Only Airflow retries. A resend could repeat a write and prolong a stall."""
    filled.errors[step] = error(PRIVATE)
    with pytest.raises(
        RuntimeError, match=rf"^Redis sync failed: {error.__name__}$"
    ) as e:
        dag_module.sync_recommendations_to_redis()
    assert_failure_is_safe(e, capsys)
    assert filled.steps.count(step) == 1
    assert filled.opened == filled.closed


@pytest.mark.skipif(installed_redis is None, reason="redis is not installed")
@pytest.mark.parametrize(
    ("stalled", "expected"), [("PING", ["PING"]), ("MULTI", ["PING", "MULTI"])]
)
def test_installed_redis_client_sends_each_command_once(
    dag_module, filled, monkeypatch, capsys, stalled, expected
):
    """The real client's own retry code must honour the DAG's setting."""
    monkeypatch.setitem(sys.modules, "redis", installed_redis)
    for name in ("backoff", "retry"):
        module = getattr(installed_redis, name)
        monkeypatch.setitem(sys.modules, f"redis.{name}", module)

    sent = []

    def send(connection, command, check_health=True):
        # b"*1\r\n$4\r\nPING\r\n" -> "PING"
        sent.append(b"".join(command).split(b"\r\n")[2].decode())

    def read(connection, *args, **kwargs):
        if sent[-1] == stalled:
            raise installed_redis.TimeoutError(PRIVATE)
        return "PONG"

    connection = installed_redis.Connection
    monkeypatch.setattr(connection, "connect", lambda self: None)
    monkeypatch.setattr(connection, "can_read", lambda self, timeout=0: False)
    monkeypatch.setattr(connection, "send_packed_command", send)
    monkeypatch.setattr(connection, "read_response", read)

    with pytest.raises(RuntimeError, match=r"^Redis sync failed: TimeoutError$") as e:
        dag_module.sync_recommendations_to_redis()
    assert_failure_is_safe(e, capsys)
    assert sent == expected


# ---------------------------------------------------------------------------
# Cleanup and exception handling
# ---------------------------------------------------------------------------


@TASKS
def test_unopened_warehouse_fails_safely(dag_module, filled, capsys, task):
    filled.errors["duckdb.connect"] = DuckError(PRIVATE)
    with pytest.raises(RuntimeError, match=r"^Warehouse read failed: DuckError$") as e:
        getattr(dag_module, task)()
    assert_failure_is_safe(e, capsys)
    assert filled.opened == filled.closed == []


DRIVER_ERRORS = {"duckdb": DuckError, "psycopg2": PgError, "redis": RedisError}

CLIENTS = pytest.mark.parametrize(
    ("task", "client", "failing_step", "failure"),
    [
        ("sync_user_segments", "duckdb", "duckdb.execute", "Warehouse read"),
        ("sync_user_segments", "psycopg2", "psycopg2.commit", "Postgres sync"),
        ("sync_recommendations_to_redis", "redis", "redis.pipeline", "Redis sync"),
    ],
)


@CLIENTS
def test_close_error_does_not_hide_the_real_failure(
    dag_module, filled, capsys, task, client, failing_step, failure
):
    error = DRIVER_ERRORS[client]
    filled.errors[failing_step] = error(PRIVATE)
    filled.errors[f"{client}.close"] = OSError(PRIVATE)
    with pytest.raises(RuntimeError, match=rf"^{failure} failed: {error.__name__}$") as e:
        getattr(dag_module, task)()
    assert_failure_is_safe(e, capsys)
    assert client in filled.closed


@CLIENTS
def test_close_error_does_not_fail_a_finished_sync(
    dag_module, filled, capsys, task, client, failing_step, failure
):
    filled.errors[f"{client}.close"] = DRIVER_ERRORS[client](PRIVATE)
    assert 2 in getattr(dag_module, task)().values()
    output = capsys.readouterr().out
    assert "Could not close" in output
    assert PASSWORD not in output


@pytest.mark.parametrize(
    ("task", "client"),
    [
        ("sync_user_segments", "duckdb"),
        ("sync_recommendations_to_redis", "duckdb"),
        ("sync_user_segments", "psycopg2"),
        ("sync_recommendations_to_redis", "redis"),
    ],
)
def test_cancellation_during_close_stops_the_task(
    dag_module, filled, capsys, task, client
):
    filled.errors[f"{client}.close"] = TaskKilledError()
    with pytest.raises(TaskKilledError):
        getattr(dag_module, task)()
    assert "Synced" not in capsys.readouterr().out
    assert filled.opened[-1] == client
    if client == "duckdb":
        # Cancelled before any destination was contacted
        assert filled.crm == filled.hashes == filled.strings == {}


@CLIENTS
def test_cancellation_during_close_keeps_the_real_failure_visible(
    dag_module, filled, capsys, task, client, failing_step, failure
):
    error = DRIVER_ERRORS[client]
    filled.errors[failing_step] = error(PRIVATE)
    filled.errors[f"{client}.close"] = TaskKilledError()
    with pytest.raises(TaskKilledError) as e:
        getattr(dag_module, task)()
    # Airflow sees the cancellation; the log still shows what failed first
    assert f"{failure} failed: {error.__name__}" in "".join(
        traceback.format_exception(e.value)
    )
    assert_failure_is_safe(e, capsys)


@CLIENTS
def test_cancellation_while_handling_a_driver_error_stays_private(
    dag_module, filled, monkeypatch, capsys, task, client, failing_step, failure
):
    """A cancellation raised mid-handling carries the driver error as its context."""

    def cancelled(step, error):
        raise TaskKilledError

    monkeypatch.setattr(dag_module, "_sync_error", cancelled)
    error = DRIVER_ERRORS[client]
    filled.errors[failing_step] = error(PRIVATE)
    with pytest.raises(TaskKilledError) as e:
        getattr(dag_module, task)()
    # The driver error is printed, so only its cleared message keeps this safe
    assert error.__name__ in "".join(traceback.format_exception(e.value))
    assert_failure_is_safe(e, capsys)
    assert client in filled.closed


@CLIENTS
@pytest.mark.parametrize("error", [KeyboardInterrupt, TaskKilledError])
def test_other_exceptions_pass_through_and_still_close(
    dag_module, filled, task, client, failing_step, failure, error
):
    """Airflow signals a killed task by raising; that must reach Airflow as is."""
    filled.errors[failing_step] = error()
    with pytest.raises(error):
        getattr(dag_module, task)()
    assert client in filled.closed
    # Cancelled before anything landed, so cleanup must not have written either
    assert filled.crm == filled.hashes == filled.strings == {}


# ---------------------------------------------------------------------------
# Contract, wiring and isolation
# ---------------------------------------------------------------------------


def test_fake_warehouse_rejects_columns_outside_the_contract(services):
    services.tables = {SEGMENTS: [segment_row(USER_ID)], RECOS: []}
    assert {"user_id", "segment", "segmented_at"} <= set(contract_columns(SEGMENTS))
    assert "segment" not in contract_columns(RECOS)
    with pytest.raises(DuckError, match="contract"):
        FakeWarehouse(services).execute(f"SELECT user_id, missing FROM {SEGMENTS}")


def test_retry_settings_and_completion_log_upstreams(dag_module):
    args = dag_module.dag.kwargs["default_args"]
    assert args["retries"] == 2
    assert args["retry_delay"] == timedelta(minutes=5)
    assert "trigger_rule" not in args
    assert dag_module.sync_segments.kwargs == {
        "python_callable": dag_module.sync_user_segments
    }
    assert dag_module.sync_recos.kwargs == {
        "python_callable": dag_module.sync_recommendations_to_redis
    }
    # No trigger_rule override, so Airflow's all_success default applies
    assert dag_module.log_metrics.kwargs == {
        "python_callable": dag_module.log_reverse_etl_metrics
    }
    assert dag_module.log_metrics.upstream == [
        "sync_user_segments",
        "sync_recommendations",
    ]


@pytest.mark.parametrize(
    ("task", "library"),
    [
        ("sync_user_segments", "duckdb"),
        ("sync_user_segments", "psycopg2"),
        ("sync_recommendations_to_redis", "duckdb"),
        ("sync_recommendations_to_redis", "redis"),
    ],
)
def test_missing_library_fails_without_contacting_anything(
    dag_module, filled, monkeypatch, task, library
):
    # None makes the import fail even where the real package is installed
    monkeypatch.setitem(sys.modules, library, None)
    with pytest.raises(ModuleNotFoundError):
        getattr(dag_module, task)()
    assert filled.opened == []


def test_python_socket_connections_are_blocked(dag_module):
    with pytest.raises(AssertionError, match="network"):
        socket.create_connection(("synthetic.invalid", 1))
    with socket.socket() as sock, pytest.raises(AssertionError, match="network"):
        sock.connect(("127.0.0.1", 1))
