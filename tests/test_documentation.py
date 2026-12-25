"""Tests for documentation files."""

import re
from pathlib import Path

PROJECT_ROOT = Path(__file__).parent.parent


def test_incident_runbook_exists():
    assert (PROJECT_ROOT / "docs" / "INCIDENT_RUNBOOK.md").exists()


def test_incident_runbook_contains_decision_trees():
    content = (PROJECT_ROOT / "docs" / "INCIDENT_RUNBOOK.md").read_text()
    assert "kafka" in content.lower() and "consumer lag" in content.lower()
    assert "model accuracy" in content.lower() or "accuracy drop" in content.lower()
    assert "sla" in content.lower()
    assert "error rate" in content.lower() or "5xx" in content.lower()
    assert "freshness" in content.lower()


def test_incident_runbook_has_minimum_length():
    content = (PROJECT_ROOT / "docs" / "INCIDENT_RUNBOOK.md").read_text()
    assert len(content) >= 3000, f"Runbook too short: {len(content)} chars"


def test_incident_runbook_references_tooling():
    content = (PROJECT_ROOT / "docs" / "INCIDENT_RUNBOOK.md").read_text()
    assert "grafana" in content.lower()
    assert "prometheus" in content.lower()
    assert "loki" in content.lower()


def test_incident_runbook_names_exist():
    content = (PROJECT_ROOT / "docs" / "INCIDENT_RUNBOOK.md").read_text()
    code = "".join(p.read_text() for p in (PROJECT_ROOT / "airflow" / "dags").glob("*_dag.py"))

    dag_ids = set(re.findall(r"with DAG\(\s*(?:dag_id=)?['\"](\w+)", code))
    used = re.findall(r"`(\w+_dag|searchflow_\w+)`|airflow dags \w+ (\w+)|\|= \"(searchflow_\w+)", content)
    assert {name for names in used for name in names if name} <= dag_ids
    # dbt prefixes its schemas with main_. Only raw is created without it
    assert set(re.findall(r"\bFROM (\w+)\.", content)) <= {"raw", "main_staging", "main_marketing"}
    assert "kafka_consumergroup_lag{group=" not in content  # the exporter says consumergroup


def test_pipeline_guide_names_the_real_topics():
    content = (PROJECT_ROOT / "docs" / "DATA_PIPELINE.md").read_text()
    code = (PROJECT_ROOT / "kafka_consumer" / "src" / "config.py").read_text()
    topics = re.findall(r"searchflow\.\w+-events", code)

    assert topics
    assert [t for t in topics if f"`{t}`" not in content] == []


def test_scale_doc_exists():
    assert (PROJECT_ROOT / "docs" / "SCALE.md").exists()


def test_decisions_doc_exists():
    assert (PROJECT_ROOT / "docs" / "DECISIONS.md").exists()
