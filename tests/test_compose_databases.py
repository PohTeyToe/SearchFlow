"""Check offline that Docker Compose creates the Postgres databases its services connect to."""

import re
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[1]
REVERSE_ETL_DAG = ROOT / "airflow" / "dags" / "reverse_etl_dag.py"


def test_first_postgres_boot_creates_every_database_in_use():
    services = yaml.safe_load((ROOT / "docker-compose.yml").read_text(encoding="utf-8"))["services"]
    postgres = services.pop("postgres")

    created = {postgres["environment"]["POSTGRES_DB"]}
    for volume in postgres["volumes"]:
        source, target = volume.split(":")
        if target.startswith("/docker-entrypoint-initdb.d/"):
            sql = (ROOT / source).read_text(encoding="utf-8")
            created.update(re.findall(r"^CREATE DATABASE (\w+);", sql, re.M))

    # Airflow's containers do not set POSTGRES_DB, so the DAG uses its own default
    assert "POSTGRES_DB" not in services["airflow-scheduler"]["environment"]
    dag = REVERSE_ETL_DAG.read_text(encoding="utf-8")
    used = set(re.findall(r"getenv\('POSTGRES_DB', '(\w+)'\)", dag))
    assert used
    for service in services.values():
        environment = service.get("environment", {})
        if isinstance(environment, dict):
            used.update(environment[name] for name in ("POSTGRES_DB", "MB_DB_DBNAME") if name in environment)

    assert used <= created
