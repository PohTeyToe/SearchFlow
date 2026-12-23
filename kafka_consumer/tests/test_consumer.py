"""Tests for SearchFlowConsumer."""

import json
import signal
import time
from unittest.mock import MagicMock, patch

import duckdb
import pytest


class FakeMessage:
    """Fake Kafka message for testing."""

    def __init__(self, topic, value_dict, partition=0, offset=0, error=None):
        self._topic = topic
        self._value = json.dumps(value_dict).encode("utf-8")
        self._partition = partition
        self._offset = offset
        self._error = error

    def topic(self):
        return self._topic

    def value(self):
        return self._value

    def partition(self):
        return self._partition

    def offset(self):
        return self._offset

    def error(self):
        return self._error


@pytest.fixture
def mock_kafka_consumer():
    with patch("src.consumer.Consumer") as mock_consumer_cls:
        instance = MagicMock()
        mock_consumer_cls.return_value = instance
        yield instance


@pytest.fixture
def mock_duckdb(tmp_path):
    db_path = str(tmp_path / "test.duckdb")
    conn = duckdb.connect(db_path)
    conn.execute("CREATE SCHEMA IF NOT EXISTS raw")
    for table in ["search_events", "click_events", "conversion_events"]:
        conn.execute(f"""
            CREATE TABLE raw.{table} (
                event_id VARCHAR PRIMARY KEY,
                payload JSON,
                ingested_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                source_file VARCHAR,
                batch_id VARCHAR
            )
        """)
    conn.close()
    return db_path


class TestConsumerSubscription:
    def test_subscribes_to_all_topics(self, mock_kafka_consumer):
        with patch("src.consumer.config") as mock_config:
            mock_config.TOPICS = [
                "searchflow.search-events",
                "searchflow.click-events",
                "searchflow.conversion-events",
            ]
            mock_config.KAFKA_BOOTSTRAP_SERVERS = "localhost:9092"
            mock_config.KAFKA_GROUP_ID = "test"
            mock_config.KAFKA_AUTO_OFFSET_RESET = "earliest"

            from src.consumer import SearchFlowConsumer
            consumer = SearchFlowConsumer()

            mock_kafka_consumer.subscribe.assert_called_once_with(mock_config.TOPICS, on_assign=consumer._on_assign)
            consumer.stop()

    def test_manual_commit_from_earliest_and_sigterm_stops(self):
        with patch("src.consumer.Consumer") as client, patch("src.consumer.signal.signal") as register:
            from src.consumer import SearchFlowConsumer
            app = SearchFlowConsumer()

        settings = client.call_args.args[0]
        assert settings["enable.auto.commit"] is False
        assert settings["auto.offset.reset"] == "earliest"
        handlers = dict(call.args for call in register.call_args_list)
        # Logging inside a handler can raise and lose the signal
        with patch("src.consumer.logger", None):
            handlers[signal.SIGTERM](signal.SIGTERM, None)
        assert app._running is False


class TestConsumerBatchInsert:
    def test_inserts_with_correct_schema(self, mock_duckdb):
        """Verify events are inserted with source_file='kafka' and proper batch_id."""
        from src.consumer import SearchFlowConsumer

        consumer = SearchFlowConsumer.__new__(SearchFlowConsumer)
        consumer._batch = [{
            "event": {"event_id": "e1", "event_type": "search", "query": "miami"},
            "payload": '{"event_id": "e1", "event_type": "search", "query": "miami"}',
            "topic": "searchflow.search-events",
            "partition": 0,
            "offset": 42,
        }]
        consumer._last_flush = time.time()
        consumer.consumer = MagicMock()

        with patch("src.consumer.config") as mock_config:
            mock_config.DUCKDB_PATH = mock_duckdb
            mock_config.TOPIC_TO_TABLE = {
                "searchflow.search-events": "raw.search_events",
                "searchflow.click-events": "raw.click_events",
                "searchflow.conversion-events": "raw.conversion_events",
            }
            consumer._insert_batch()

        conn = duckdb.connect(mock_duckdb, read_only=True)
        rows = conn.execute("SELECT event_id, source_file, batch_id FROM raw.search_events").fetchall()
        conn.close()

        assert len(rows) == 1
        assert rows[0][0] == "e1"
        assert rows[0][1] == "kafka"
        assert rows[0][2] == "kafka-0-42"

    def test_deduplicates_via_insert_or_ignore(self, mock_duckdb):
        """Same event_id inserted twice should result in only one row."""
        from src.consumer import SearchFlowConsumer

        consumer = SearchFlowConsumer.__new__(SearchFlowConsumer)
        consumer.consumer = MagicMock()

        event = {"event_id": "dup1", "event_type": "search"}
        item = {"event": event, "payload": json.dumps(event), "topic": "searchflow.search-events", "partition": 0}
        consumer._batch = [{**item, "offset": 1}, {**item, "offset": 2}]
        consumer._last_flush = time.time()

        with patch("src.consumer.config") as mock_config:
            mock_config.DUCKDB_PATH = mock_duckdb
            mock_config.TOPIC_TO_TABLE = {
                "searchflow.search-events": "raw.search_events",
            }
            consumer._insert_batch()

        conn = duckdb.connect(mock_duckdb, read_only=True)
        count = conn.execute("SELECT COUNT(*) FROM raw.search_events WHERE event_id='dup1'").fetchone()[0]
        conn.close()
        assert count == 1

    @pytest.mark.parametrize("event", [
        {"n": 1}, {"event_id": ""}, {"event_id": None}, {"event_id": True}, {"event_id": float("nan")},
        {"event_id": ["a", 1, {"b": 2}]}, {"event_id": {"a": 1, "A": 2}},
    ])
    def test_events_without_id_are_each_stored_once(self, mock_duckdb, monkeypatch, event):
        """Events lacking an ID must not collapse into one row, and replay must not duplicate them."""
        from src.consumer import SearchFlowConsumer

        monkeypatch.setattr("src.config.DUCKDB_PATH", mock_duckdb)
        consumer = SearchFlowConsumer.__new__(SearchFlowConsumer)
        item = {"event": event, "payload": json.dumps(event), "topic": "searchflow.search-events", "partition": 0}
        consumer._batch = [{**item, "offset": offset} for offset in range(3)]
        consumer._insert_batch()
        consumer._insert_batch()

        with duckdb.connect(mock_duckdb, read_only=True) as conn:
            ids = conn.execute("SELECT event_id FROM raw.search_events ORDER BY 1").fetchall()
        assert ids == [("kafka-0-0",), ("kafka-0-1",), ("kafka-0-2",)]

    def test_commits_offsets_after_success(self, mock_duckdb):
        """Consumer should commit offsets after successful insert."""
        from src.consumer import SearchFlowConsumer

        consumer = SearchFlowConsumer.__new__(SearchFlowConsumer)
        consumer.consumer = MagicMock()
        consumer._batch = [{
            "event": {"event_id": "e2", "event_type": "click"},
            "payload": '{"event_id": "e2", "event_type": "click"}',
            "topic": "searchflow.click-events",
            "partition": 0,
            "offset": 10,
        }]
        consumer._offsets = {("searchflow.click-events", 0): 11}
        consumer._last_flush = time.time()

        with patch("src.consumer.config") as mock_config:
            mock_config.DUCKDB_PATH = mock_duckdb
            mock_config.TOPIC_TO_TABLE = {
                "searchflow.click-events": "raw.click_events",
            }
            consumer._flush_batch()

        consumer.consumer.commit.assert_called_once()


class FakeClock:
    """Stands in for the time module. Only poll() advances it, so sleeping or spinning would show."""

    def __init__(self):
        self.now = 1000.0

    def monotonic(self):
        return self.now


class FakeBroker:
    """Kafka client over an in-memory log. connect() resumes from the committed offsets, like a restart.

    A message arrives every `interval` seconds. An empty poll takes its full timeout. The app is
    stopped once the log is drained, or at `stop_at` seconds.
    """

    def __init__(self, count, interval=0.0, stop_at=float("inf")):
        self.interval, self.stop_at = interval, stop_at
        topics = ["searchflow.search-events", "searchflow.click-events"]
        self.log = [
            FakeMessage(topics[i % 2], {"event_id": f"e{i}"}, partition=i % 2, offset=i // 2)
            for i in range(count)
        ]
        self.committed = {}

    def connect(self):
        self.pending = [m for m in self.log if m.offset() >= self.committed.get((m.topic(), m.partition()), 0)]
        self.position = {}
        self.paused = set()
        self.assigned = {(m.topic(), m.partition()) for m in self.log}
        self.closed = False
        self.polls = 0
        self.batch_sizes = []
        self.commits = []
        self.clock = FakeClock()
        with patch("src.consumer.Consumer", return_value=self), patch("src.consumer.signal.signal"), \
                patch("src.consumer.time", self.clock):
            from src.consumer import SearchFlowConsumer
            self.app = SearchFlowConsumer()
        return self.app

    def subscribe(self, topics, on_assign):
        self.on_assign = on_assign

    def assign(self, partitions):
        """Rebalance to `partitions`. The client calls on_assign before the assignment takes effect."""
        self.on_assign(self, partitions)
        self.assigned = partitions

    def run(self):
        with patch("src.consumer.time", self.clock):
            self.app.run()

    @property
    def elapsed(self):
        return self.clock.now - 1000.0

    def assignment(self):
        from src.consumer import TopicPartition
        return [TopicPartition(t, p) for t, p in sorted(self.assigned)]

    def pause(self, partitions):
        self.paused |= {(tp.topic, tp.partition) for tp in partitions}

    def resume(self, partitions):
        self.paused -= {(tp.topic, tp.partition) for tp in partitions}

    def poll(self, timeout):
        self.polls += 1
        assert self.elapsed < 1000, "consumer stalled"
        self.batch_sizes.append(len(self.app._batch))
        if not self.pending or self.elapsed >= self.stop_at:
            self.app.stop()
            return None
        readable = self.assigned - self.paused
        msg = next((m for m in self.pending if (m.topic(), m.partition()) in readable), None)
        if msg is None:
            self.clock.now += timeout
            return None
        self.clock.now += self.interval
        self.pending.remove(msg)
        self.position[msg.topic(), msg.partition()] = msg.offset() + 1
        return msg

    def commit(self, offsets=None):
        self.commits.append(self.elapsed)
        if offsets is None:
            self.committed.update(self.position)
        else:
            self.committed.update({(o.topic, o.partition): o.offset for o in offsets})

    def close(self):
        self.closed = True


class TestFailedWriteRecovery:
    """A failed write must never move offsets past events that are not in DuckDB."""

    @pytest.fixture(autouse=True)
    def setup(self, mock_duckdb, monkeypatch):
        self.db = mock_duckdb
        monkeypatch.setattr("src.config.DUCKDB_PATH", mock_duckdb)
        monkeypatch.setattr("src.config.BATCH_SIZE", 4)

    def stored_ids(self):
        with duckdb.connect(self.db) as conn:
            return sorted(row[0] for row in conn.execute(
                "SELECT event_id FROM raw.search_events UNION ALL SELECT event_id FROM raw.click_events"
            ).fetchall())

    def fail_after_rows(self, monkeypatch, rows, failures):
        """Make the next `failures` connections raise a real IOException after storing `rows` rows."""
        connect, attempts = duckdb.connect, []

        class Connection:
            def __init__(self, path):
                self.conn, self.inserts = connect(path), 0
                attempts.append(self)
                self.broken = len(attempts) <= failures

            def execute(self, sql, *args):
                self.inserts += sql.startswith("INSERT")
                if self.broken and self.inserts > rows:
                    raise duckdb.IOException("Could not set lock on file")
                return self.conn.execute(sql, *args)

            def close(self):
                self.conn.close()

        monkeypatch.setattr("src.consumer.duckdb.connect", Connection)
        return attempts

    def test_partial_insert_is_retried_in_process(self, monkeypatch):
        broker = FakeBroker(6)
        broker.connect()
        attempts = self.fail_after_rows(monkeypatch, rows=3, failures=5)
        broker.run()
        monkeypatch.undo()

        assert len(attempts) > 5
        assert self.stored_ids() == [f"e{i}" for i in range(6)]
        assert sum(broker.committed.values()) == 6

    def test_shutdown_during_outage_replays_after_restart(self, monkeypatch, caplog):
        caplog.set_level("INFO")
        broker = FakeBroker(3)
        with monkeypatch.context() as outage:
            attempts = self.fail_after_rows(outage, rows=1, failures=100)
            broker.connect()
            broker.run()

        assert len(attempts) == 1
        assert broker.closed
        assert broker.committed == {}
        assert "shut down cleanly" not in caplog.text
        assert len(self.stored_ids()) == 1

        broker.connect()
        broker.run()
        assert self.stored_ids() == ["e0", "e1", "e2"]
        assert sum(broker.committed.values()) == 3

    def test_crash_between_insert_and_commit_replays_without_duplicates(self):
        broker = FakeBroker(3)
        with patch.object(broker, "commit", side_effect=RuntimeError("crash")), pytest.raises(RuntimeError):
            broker.connect()
            broker.run()
        assert broker.closed
        assert self.stored_ids() == ["e0", "e1", "e2"]

        broker.connect()
        broker.run()
        assert self.stored_ids() == ["e0", "e1", "e2"]
        assert sum(broker.committed.values()) == 3

    def test_error_on_polled_message_does_not_commit_past_it(self):
        broker = FakeBroker(3)
        broker.connect()
        with patch.object(broker.log[2], "value", side_effect=RuntimeError("crash")), pytest.raises(RuntimeError):
            broker.run()
        assert self.stored_ids() == ["e0", "e1"]
        assert sum(broker.committed.values()) == 2

        broker.connect()
        broker.run()
        assert self.stored_ids() == ["e0", "e1", "e2"]

    @pytest.mark.parametrize("value", [None, b"not valid json{{", b"\xff", b"[" * 100_000, b"9" * 4301])
    def test_undecodable_message_is_skipped_and_logged_with_its_location(self, caplog, value):
        broker = FakeBroker(3)
        broker.log[1]._value = value
        broker.connect()
        broker.run()

        assert self.stored_ids() == ["e0", "e2"]
        assert "searchflow.click-events[1]@0" in caplog.text
        assert sum(broker.committed.values()) == 3

    def test_nesting_near_the_recursion_limit_is_stored_or_skipped(self, monkeypatch):
        """Just below the depth json.loads rejects, a value parses but json.dumps cannot write it back."""
        monkeypatch.setattr("src.config.BATCH_SIZE", 100)
        broker = FakeBroker(200)
        for depth, msg in enumerate(broker.log, start=850):
            msg._value = b'{"event_id": "%d", "a": %s}' % (depth, b"[" * depth + b"]" * depth)
        broker.connect()
        broker.run()

        assert "850" in self.stored_ids()
        assert sum(broker.committed.values()) == 200

    def test_integer_id_too_large_for_duckdb_is_stored(self):
        broker = FakeBroker(3)
        broker.log[1]._value = b'{"event_id": %s}' % (b"9" * 39)
        broker.connect()
        broker.run()

        assert self.stored_ids() == ["9" * 39, "e0", "e2"]
        assert sum(broker.committed.values()) == 3

    def test_every_topic_is_stored_with_its_payload(self):
        broker = FakeBroker(3)
        for msg, kind in zip(broker.log, ["search", "click", "conversion"]):
            msg._topic = f"searchflow.{kind}-events"
        broker.connect()
        broker.run()

        with duckdb.connect(self.db) as conn:
            for i, kind in enumerate(["search", "click", "conversion"]):
                (payload,), = conn.execute(f"SELECT payload FROM raw.{kind}_events").fetchall()
                assert json.loads(payload) == {"event_id": f"e{i}"}

    def test_broker_error_is_neither_stored_nor_committed(self):
        broker = FakeBroker(3)
        broker.connect()
        broker.pending[1] = FakeMessage("searchflow.click-events", {}, 1, -1001, error=MagicMock())
        broker.run()

        assert self.stored_ids() == ["e0", "e2"]
        assert broker.committed == {("searchflow.search-events", 0): 2}

    def test_other_database_errors_stop_the_consumer_without_committing(self):
        """Only IOException can clear by itself; retrying the rest would hide them."""
        broker = FakeBroker(3)
        broker.connect()
        with patch("src.consumer.duckdb.connect", side_effect=duckdb.CatalogException("schema")), \
                pytest.raises(duckdb.CatalogException):
            broker.run()
        assert broker.closed
        assert broker.committed == {}

    def test_batch_size_zero_still_consumes(self, monkeypatch):
        monkeypatch.setattr("src.config.BATCH_SIZE", 0)
        broker = FakeBroker(3)
        broker.connect()
        broker.run()
        assert self.stored_ids() == ["e0", "e1", "e2"]

    def test_skipped_messages_are_committed_without_any_valid_message(self):
        broker = FakeBroker(12, interval=1.0)
        for msg in broker.log:
            msg._value = b"not valid json{{"
        broker.connect()
        broker.run()

        assert broker.commits[0] == 5.0
        assert sum(broker.committed.values()) == 12

    def test_outage_under_continuous_traffic_keeps_batch_bounded(self, monkeypatch):
        """Polling continues, retries are spaced out, and everything is stored once the lock clears."""
        broker = FakeBroker(40, interval=0.1)
        broker.connect()
        attempts = self.fail_after_rows(monkeypatch, rows=2, failures=50)
        broker.run()
        monkeypatch.undo()

        # 50 failures, 2 s apart
        assert 100 < broker.elapsed < 110
        assert broker.polls > 100
        assert max(broker.batch_sizes) == 4
        assert len(attempts) == 50 + 10
        assert self.stored_ids() == sorted(f"e{i}" for i in range(40))
        assert sum(broker.committed.values()) == 40

    def test_stop_during_outage_exits_on_the_next_poll(self, monkeypatch):
        """Shutdown does not wait for the next retry, and makes one last attempt."""
        broker = FakeBroker(40, interval=0.1, stop_at=10.0)
        broker.connect()
        with monkeypatch.context() as outage:
            attempts = self.fail_after_rows(outage, rows=2, failures=1000)
            broker.run()

        # Every 2 s from 0.4 to 10.4 s, then the final one
        assert len(attempts) == 7
        assert broker.elapsed < 11.0
        assert broker.closed
        assert broker.committed == {}

        broker.stop_at = float("inf")
        broker.connect()
        broker.run()
        assert self.stored_ids() == sorted(f"e{i}" for i in range(40))

    @pytest.mark.parametrize("pause_survives", [True, False])
    def test_partition_moved_away_and_back_around_an_outage_is_read_again(self, monkeypatch, pause_survives):
        """Whether or not the client keeps the pause flag, the batch stays bounded and nothing stalls."""
        broker = FakeBroker(40, interval=0.1, stop_at=60.0)
        broker.connect()
        everything = broker.assigned
        rebalances = {2.0: set(), 3.0: everything, 5.0: set(list(everything)[:1]), 20.0: everything}
        poll = broker.poll

        def poll_with_rebalances(timeout):
            for at in [t for t in rebalances if t <= broker.elapsed]:
                broker.assign(rebalances.pop(at))
                if not pause_survives:
                    broker.paused.clear()
            return poll(timeout)

        monkeypatch.setattr(broker, "poll", poll_with_rebalances)
        # The lock clears at 6.4 s, while one partition is away
        self.fail_after_rows(monkeypatch, rows=0, failures=3)
        broker.run()
        monkeypatch.undo()

        assert not rebalances
        assert max(broker.batch_sizes) <= 4 + 3
        assert self.stored_ids() == sorted(f"e{i}" for i in range(40))
        assert sum(broker.committed.values()) == 40

    def test_time_based_flush_does_not_need_an_empty_poll(self, monkeypatch):
        """A message every 0.9 s means poll() never returns None."""
        monkeypatch.setattr("src.config.BATCH_SIZE", 100)
        broker = FakeBroker(30, interval=0.9)
        broker.connect()
        broker.run()

        assert broker.commits[0] < 5.0 + 0.9
        assert max(b - a for a, b in zip(broker.commits, broker.commits[1:])) < 5.0 + 0.9
        assert len(self.stored_ids()) == 30


class TestGracefulShutdown:
    def test_stop_sets_running_false(self):
        from src.consumer import SearchFlowConsumer

        consumer = SearchFlowConsumer.__new__(SearchFlowConsumer)
        consumer._running = True
        consumer.stop()
        assert consumer._running is False
