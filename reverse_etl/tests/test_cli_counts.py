"""The CLI must report what each sync did. Runs the real sync classes on fake drivers."""

import logging
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest
from click.testing import CliRunner
from src import main as cli
from src.syncs import email_triggers_sync, recommendations_sync, user_segments_sync


class PagedCursor:
    """Like psycopg2's cursor, its rowcount covers only the last statement."""

    connection = SimpleNamespace(encoding="UTF8")

    def __init__(self) -> None:
        self.rowcount = -1
        self._rows = 0

    def mogrify(self, template, row) -> bytes:
        self._rows += 1
        return b"(row)"

    def execute(self, statement) -> None:
        self.rowcount, self._rows = self._rows, 0

    def close(self) -> None:
        pass


def postgres(cursor) -> MagicMock:
    fake = MagicMock()
    fake.connect.return_value.cursor.return_value = cursor
    return fake


@pytest.fixture
def run_cli(monkeypatch, caplog):
    """Run one sync on the given warehouse rows and return the log messages."""

    def run(name, module, rows, **drivers) -> list[str]:
        duckdb = MagicMock()
        duckdb.connect.return_value.execute.return_value.fetchall.return_value = rows
        for driver, fake in {"duckdb": duckdb, **drivers}.items():
            monkeypatch.setattr(module, driver, fake)
        caplog.set_level(logging.INFO)
        result = CliRunner().invoke(cli.main, ["--sync", name])
        assert result.exit_code == 0, caplog.text
        return caplog.messages

    return run


@pytest.mark.parametrize("count", [100, 250])
def test_segments_count_covers_every_page(run_cli, count) -> None:
    # The real execute_values sends 100 rows per statement
    rows = [(f"user_{i}", "regular", 50.0, 300.0, 2, "web", "CA", None, None) for i in range(count)]
    messages = run_cli("user_segments", user_segments_sync, rows, psycopg2=postgres(PagedCursor()))
    assert f"✅ user_segments: {count} rows synced" in messages


def test_emails_count_only_queued_ones(run_cli) -> None:
    cursor = MagicMock()
    cursor.fetchone.side_effect = [None, (1,)]  # the second user already has a recent email
    rows = [("user_1", "flights", None, 2), ("user_2", "hotels", None, 1)]
    messages = run_cli("email_triggers", email_triggers_sync, rows, psycopg2=postgres(cursor))
    assert "✅ email_triggers: 1 emails queued" in messages


def test_recommendations_count_users(run_cli) -> None:
    rows = [("user_1", "Miami", 0.9, 1), ("user_1", "Toronto", 0.8, 2)]
    messages = run_cli("recommendations", recommendations_sync, rows, redis=MagicMock())
    assert "✅ recommendations: 1 users updated" in messages
