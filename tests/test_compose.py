"""Tests for docker-compose.yml and docker-compose.dev.yml."""

import subprocess
import sys
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

import pytest
import yaml

ROOT = Path(__file__).resolve().parents[1]


@pytest.mark.parametrize("filename", ["docker-compose.yml", "docker-compose.dev.yml"])
def test_ports_are_only_published_to_this_machine(filename):
    services = yaml.safe_load((ROOT / filename).read_text())["services"]
    ports = [(name, port) for name, service in services.items() for port in service.get("ports", [])]

    assert ports
    assert [p for p in ports if not str(p[1]).startswith("127.0.0.1:")] == []


def test_ml_api_key_reaches_the_api_and_its_client():
    services = yaml.safe_load((ROOT / "docker-compose.yml").read_text())["services"]

    for name in ("ml-engine", "search-assistant"):
        # Empty when unset, which leaves authentication off
        assert services[name]["environment"].get("ML_API_KEY") == "${ML_API_KEY:-}", name


@pytest.mark.parametrize(("status", "healthy"), [(200, True), (500, False), (None, False)])
def test_ml_engine_health_check(status, healthy):
    """Runs the real check. It may only use what python:3.11-slim has, so not curl."""

    class Health(BaseHTTPRequestHandler):
        def do_GET(self):  # noqa: N802
            self.send_response(status if self.path == "/health" else 404)
            self.end_headers()

    compose = yaml.safe_load((ROOT / "docker-compose.yml").read_text())
    kind, command, *args = compose["services"]["ml-engine"]["healthcheck"]["test"]
    assert (kind, command) == ("CMD", "python")

    server = HTTPServer(("127.0.0.1", 0), Health)
    args = [arg.replace("localhost:8000", f"127.0.0.1:{server.server_port}") for arg in args]
    if status:
        threading.Thread(target=server.serve_forever, daemon=True).start()
    else:
        server.server_close()  # nothing listens
    try:
        result = subprocess.run([sys.executable, *args], capture_output=True, timeout=30)
    finally:
        if status:
            server.shutdown()
            server.server_close()

    assert (result.returncode == 0) is healthy


def test_env_file_is_copied_from_the_one_that_exists():
    for name in ("README.md", "scripts/setup_local.sh"):
        assert "cp .env.example .env" in (ROOT / name).read_text(), name
    assert (ROOT / ".env.example").is_file()


def test_prometheus_can_read_the_seed_targets_and_reach_the_host():
    """Without the folder mount, scripts/seed_metrics.py never reaches Prometheus."""
    service = yaml.safe_load((ROOT / "docker-compose.yml").read_text())["services"]["prometheus"]
    config = yaml.safe_load((ROOT / "monitoring" / "prometheus" / "prometheus.yml").read_text())
    seed = next(job for job in config["scrape_configs"] if job["job_name"] == "seed-metrics")
    watched = Path(seed["file_sd_configs"][0]["files"][0])

    folders = {target: ROOT / source for source, target, *_ in (v.split(":") for v in service["volumes"])}
    assert (folders[str(watched.parent)] / watched.name).read_text() == "[]\n"
    assert "host.docker.internal:host-gateway" in service["extra_hosts"]
