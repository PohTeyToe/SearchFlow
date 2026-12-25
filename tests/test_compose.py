"""Tests for docker-compose.yml and docker-compose.dev.yml."""

from pathlib import Path

import pytest
import yaml

ROOT = Path(__file__).resolve().parents[1]


@pytest.mark.parametrize("filename", ["docker-compose.yml", "docker-compose.dev.yml"])
@pytest.mark.parametrize("service", ["airflow-webserver", "grafana", "postgres"])
def test_default_logins_are_not_published_to_the_network(filename, service):
    compose = yaml.safe_load((ROOT / filename).read_text())
    ports = compose["services"].get(service, {}).get("ports", [])

    assert ports or filename.endswith("dev.yml")
    assert all(port.startswith("127.0.0.1:") for port in ports), ports
