# SearchFlow — Portfolio Brief

> This file exists for external agents preparing application materials (resumes, cover letters).
> It summarizes what SearchFlow is, what skills it demonstrates, and how to frame it for different roles.

## One-Liner

Travel search analytics with file and Kafka ingestion, dbt funnel metrics and a separate XGBoost hotel cancellation benchmark. The hosted React demo simulates activity and uses transparent scoring rules.

## What It Is

SearchFlow follows a travel search through clicks and bookings. It links each booking to its parent events, measures funnel drop-off and compares ranking methods on held-out interactions.

The public dashboard uses generated traffic. The separate cancellation benchmark uses Hotel Booking Demand.

## Tech Stack

| Layer | Technologies |
|-|-|
| Streaming | Apache Kafka 4.0 (KRaft), confluent-kafka |
| Orchestration | Apache Airflow (5 DAGs) |
| Warehouse | DuckDB, dbt (staging → intermediate → marts) |
| ML Models | XGBoost, scikit-learn, SHAP, PyTorch, DistilBERT |
| Experiment Tracking | MLflow 3.x |
| Drift Detection | Evidently AI (conditional retraining) |
| AI Assistant | LangChain, Claude API |
| API | FastAPI, Pydantic, Redis caching |
| Frontend | React, TypeScript, Tailwind CSS, Framer Motion |
| Observability | Prometheus, Grafana (4 dashboards), Loki, Promtail |
| Infrastructure | Docker Compose (20 services), GitHub Actions CI/CD |
| Data Quality | dbt contracts, unit tests, custom generic tests (117 dbt tests) |

## Key Metrics

- 500+ automated tests (Python and TypeScript), plus 117 dbt tests
- 20 Docker Compose services
- 5 Airflow DAGs (ingestion, transformation, reverse-ETL, training, monitoring)
- 3 ML models: hotel booking cancellation, called churn in the code (evaluated on unseen booking inputs), sentiment (TF-IDF or DistilBERT) and hybrid recommendations. The cancellation benchmark uses actual reservation records. The other trainers can run on generated examples
- 5 CI jobs with a model evaluation gate (AUC >= 0.83)
- 4 Grafana dashboards (pipeline health, ML serving, Kafka metrics, system overview)
- Written docs: ADRs, an incident runbook, a scaling analysis

## Resume Bullet Points

### For Data Engineering roles
- Built end-to-end data pipeline: Kafka 4.0 consumer and Airflow file ingestion → DuckDB warehouse → dbt transformations (staging/intermediate/marts) with 117 dbt tests
- Designed real-time + batch ingestion architecture with a Kafka consumer service, DuckDB write-lock retry, and INSERT OR IGNORE deduplication
- Synced segments to PostgreSQL and recommendations to Redis via Airflow, with a separate command for email triggers

### For ML Engineering roles
- Evaluated XGBoost on Hotel Booking Demand (119,390 raw rows). Grouping identical booking inputs yielded [0.8765 AUC-ROC on 24,141 held-out rows](../README.md#cancellation-benchmark). This retrospective split does not measure future bookings.
- Compared hybrid ranking with a popularity baseline and logged both to MLflow. On a [generated sample](ML_MODELS.md#evaluation), popular unseen items reached 0.31 recall@10 and the hybrid reached 0.03. The sentiment trainer uses template data by default.
- Built automated ML pipeline: Evidently drift detection → conditional retraining → MLflow artifact logging → SHAP explainability reports, orchestrated by Airflow DAG
- Served ML predictions via FastAPI with Redis caching, rate limiting, Prometheus instrumentation, and API key authentication

### For AI/GenAI roles
- Built LangChain search analytics agent with 5 custom tools (ML model queries, hardened SQL analytics, SHAP explanation synthesis) powered by Claude LLM backend
- Implemented SQL injection hardening: DDL blocklist, file-reading function blocklist, schema allowlist, query length limits, read-only DuckDB connection

### For Full-Stack / SWE roles
- Built search analytics platform with React/TypeScript dashboard, FastAPI backend, 500+ automated tests, and 20-service Docker Compose infrastructure
- Implemented full observability stack: Prometheus metrics, Grafana dashboards, Loki log aggregation, structured JSON logging, SLA monitoring on all pipeline DAGs
- Set up CI with 5 GitHub Actions jobs, pre-commit hooks (ruff, sqlfluff, eslint), and a model evaluation gate that fails below 0.83 AUC

## How to Frame for Specific Companies

### Data Engineering roles (DotDash, Snowflake, DoorDash)
Lead with: Kafka streaming, Airflow orchestration, dbt transformations, data quality testing. Emphasize the pipeline architecture and production patterns (monitoring, retry logic, deduplication).

### ML/AI Engineering roles (Altera, Ember, Bild AI)
Lead with: 3 ML models with SHAP explanations for booking cancellation, MLflow tracking, Evidently drift detection, LangChain agent. Emphasize the full MLOps lifecycle (train → track → monitor → retrain).

### SWE roles (Valsoft, Hootsuite, Intuit)
Lead with: Full-stack architecture, React dashboard, FastAPI APIs, Docker infrastructure, CI/CD pipeline. Emphasize testing depth (500+ tests), observability and error handling.

## Links

- GitHub: https://github.com/PohTeyToe/SearchFlow
- Dashboard: https://searchflow-app.vercel.app
