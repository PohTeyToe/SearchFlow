"""Kafka consumer with batch DuckDB insert logic."""

import json
import logging
import signal
import time
from typing import Any

import duckdb
from confluent_kafka import Consumer, KafkaError, TopicPartition

from . import config

logger = logging.getLogger(__name__)

RETRY_DELAY_SECONDS = 2.0


class SearchFlowConsumer:
    """Consumes events from Kafka topics and batch-inserts into DuckDB."""

    def __init__(self):
        self.consumer = Consumer({
            "bootstrap.servers": config.KAFKA_BOOTSTRAP_SERVERS,
            "group.id": config.KAFKA_GROUP_ID,
            "auto.offset.reset": config.KAFKA_AUTO_OFFSET_RESET,
            "enable.auto.commit": False,
        })
        self.consumer.subscribe(config.TOPICS, on_assign=self._on_assign)
        self._running = True
        self._batch: list[dict[str, Any]] = []
        # Next offset per (topic, partition), covering only messages batched or deliberately skipped
        self._offsets: dict[tuple[str, int], int] = {}
        self._last_flush = time.monotonic()
        self._retry_at = 0.0
        self._paused = False

        signal.signal(signal.SIGINT, self._signal_handler)
        signal.signal(signal.SIGTERM, self._signal_handler)

    def _signal_handler(self, signum, frame):
        # No logging here: interrupting another log call raises, and the stop request would be lost
        self._running = False

    def _on_assign(self, consumer, partitions):
        # A partition paused here, moved to another consumer and handed back may still be paused
        self._paused = True

    def run(self):
        """Main consumer loop."""
        logger.info(
            "Starting consumer, subscribed to %s", config.TOPICS
        )
        try:
            while self._running:
                if self._flush_due():
                    self._flush_batch()
                self._pause_while_full()

                msg = self.consumer.poll(timeout=1.0)

                if msg is None:
                    continue

                if msg.error():
                    if msg.error().code() == KafkaError._PARTITION_EOF:
                        logger.debug("End of partition reached: %s", msg.topic())
                    else:
                        logger.error("Consumer error: %s", msg.error())
                    continue

                # Deserialize message
                try:
                    event = json.loads((msg.value() or b"").decode("utf-8"))
                    # Serialized here because nesting can be shallow enough to parse but too deep to write back
                    payload = json.dumps(event)
                except (ValueError, RecursionError) as e:
                    logger.error(
                        "Skipping undecodable message at %s[%s]@%s: %s",
                        msg.topic(), msg.partition(), msg.offset(), e,
                    )
                    self._offsets[msg.topic(), msg.partition()] = msg.offset() + 1
                    continue

                self._batch.append({
                    "event": event,
                    "payload": payload,
                    "topic": msg.topic(),
                    "partition": msg.partition(),
                    "offset": msg.offset(),
                })
                self._offsets[msg.topic(), msg.partition()] = msg.offset() + 1

            logger.info("Shutdown requested, finishing current batch...")
        finally:
            try:
                self._flush_batch()
            finally:
                self.consumer.close()
                if self._batch:
                    logger.error(
                        "Consumer shut down with %d messages uncommitted, they will be replayed on restart",
                        len(self._batch),
                    )
                else:
                    logger.info("Consumer shut down cleanly")

    def _batch_full(self):
        # An empty batch is never full, even with BATCH_SIZE=0
        return len(self._batch) >= max(1, config.BATCH_SIZE)

    def _flush_due(self):
        """True when the batch is full or old enough, unless a write failed within the last RETRY_DELAY_SECONDS."""
        now = time.monotonic()
        if not self._offsets or now < self._retry_at:
            return False
        return self._batch_full() or now - self._last_flush >= config.BATCH_TIMEOUT_SECONDS

    def _pause_while_full(self):
        """Stop fetching while a full batch cannot be written, so an outage cannot grow it.

        poll() must still be called, or Kafka removes the consumer from its group.
        """
        if self._batch_full():
            # Repeated on every pass: a rebalance can hand over partitions that are not paused
            self.consumer.pause(self.consumer.assignment())
            self._paused = True
        elif self._paused:
            self.consumer.resume(self.consumer.assignment())
            self._paused = False

    def _flush_batch(self):
        """Try once to insert accumulated messages into DuckDB, then commit their offsets.

        If the write fails, the batch is kept and its offsets stay uncommitted: the main loop
        retries it, a restart replays it, and event_id removes duplicates.
        """
        if not self._offsets:
            return

        try:
            if self._batch:
                self._insert_batch()
        except duckdb.IOException as e:
            logger.warning(
                "DuckDB write lock or I/O error, keeping %d messages uncommitted: %s",
                len(self._batch), e,
            )
            self._retry_at = time.monotonic() + RETRY_DELAY_SECONDS
            return

        # Not a bare commit(): the poll position may already be ahead of what was stored
        self.consumer.commit(offsets=[TopicPartition(t, p, o) for (t, p), o in self._offsets.items()])
        logger.info("Flushed %d messages to DuckDB", len(self._batch))
        self._batch.clear()
        self._offsets.clear()
        self._last_flush = time.monotonic()

    def _insert_batch(self):
        """Insert batch into DuckDB raw tables."""
        # Group by target table
        grouped: dict[str, list[dict]] = {}
        for item in self._batch:
            table = config.TOPIC_TO_TABLE.get(item["topic"])
            if table:
                grouped.setdefault(table, []).append(item)

        conn = duckdb.connect(config.DUCKDB_PATH)
        try:
            conn.execute("CREATE SCHEMA IF NOT EXISTS raw")
            for table, items in grouped.items():
                conn.execute(f"""
                    CREATE TABLE IF NOT EXISTS {table} (
                        event_id VARCHAR PRIMARY KEY,
                        payload JSON,
                        ingested_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                        source_file VARCHAR,
                        batch_id VARCHAR
                    )
                """)
                for item in items:
                    event = item["event"]
                    batch_id = f"kafka-{item['partition']}-{item['offset']}"
                    # A shared "" key would make INSERT OR IGNORE drop every later event without an ID
                    event_id = event.get("event_id") or batch_id
                    if type(event_id) is int:
                        event_id = str(event_id)
                    elif not isinstance(event_id, str):
                        # DuckDB rejects some lists and objects, and every NaN or true would share one key
                        event_id = batch_id
                    conn.execute(
                        f"INSERT OR IGNORE INTO {table} (event_id, payload, source_file, batch_id) "
                        "VALUES (?, ?, 'kafka', ?)",
                        [event_id, item["payload"], batch_id],
                    )
        finally:
            conn.close()

    def stop(self):
        """Request graceful shutdown."""
        self._running = False
