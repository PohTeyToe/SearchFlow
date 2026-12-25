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


def test_reverse_etl_container_owns_the_tables_it_writes():
    """The CLI creates no tables, so they must exist in its database, with its columns."""
    services = yaml.safe_load((ROOT / "docker-compose.yml").read_text(encoding="utf-8"))["services"]
    login = services["reverse-etl"]["environment"]
    sql = (ROOT / "scripts" / "init_databases.sql").read_text(encoding="utf-8")
    _, _, after = sql.partition(f"\\connect {login['POSTGRES_DB']}\n")
    _, _, after = after.partition(f"\nSET ROLE {login['POSTGRES_USER']};\n")

    syncs = "".join(p.read_text(encoding="utf-8") for p in (ROOT / "reverse_etl" / "src" / "syncs").glob("*.py"))
    written = set(re.findall(r"INSERT INTO (\w+)", syncs))
    assert written
    assert written <= set(re.findall(r"^CREATE TABLE IF NOT EXISTS public\.(\w+)", after, re.M))
