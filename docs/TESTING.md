# Testing Guide

## Overview

SearchFlow has a multi-layer testing strategy covering data quality, Python unit tests, API integration tests, and load benchmarks.

| Layer | Tool | Location |
|-|-|-|
| ML engine | pytest | `ml_engine/tests/` |
| Event generator | pytest | `event_generator/tests/` |
| Search assistant | pytest | `search_assistant/tests/` |
| Kafka consumer | pytest | `kafka_consumer/tests/` |
| Airflow SLA | pytest | `airflow/tests/` |
| Reverse ETL | pytest | `reverse_etl/tests/` |
| Scripts, documentation and replay | pytest | `tests/` |
| Dashboard | vitest | `dashboard/src/__tests__/` |
| dbt tests | dbt test | `dbt_transform/` |
| Load testing | Locust | `benchmarks/locustfile.py` |

---

## Running Tests

### Python Tests

```bash
# Run from the repository root with each component's dependencies installed.
for component in ml_engine event_generator kafka_consumer search_assistant reverse_etl; do
    (cd "$component" && python -m pytest tests/ -v) || break
done
python -m pytest airflow/tests/ tests/ -v -rs
```

### Dashboard Tests

```bash
cd dashboard && npx vitest run
```

### dbt Tests

```bash
python -m pip install 'dbt-duckdb>=1.8.0' 'pandas<3'
python -m scripts.check_warehouse
```

## CI Pipeline

GitHub Actions (`.github/workflows/ci.yml`) runs five jobs on pull requests targeting `main` and pushes to `main`:

1. **lint**: Ruff and an advisory SQLFluff check
2. **dbt-build**: dbt deps, build, and test
3. **python-tests**: All 5 component test suites (ml_engine, event_generator, kafka_consumer, search_assistant, reverse_etl), then the Airflow and root tests. The DAG integrity tests are skipped because Airflow is not installed there
4. **model-eval**: Trains churn model from scratch on hotel bookings data, fails if AUC-ROC < 0.83 (depends on python-tests)
5. **dashboard-tests**: `npm ci && npm run build && npm test`

### Pre-commit Hooks

Local linting via `.pre-commit-config.yaml`:
- **ruff**: Python lint + format
- **sqlfluff**: SQL lint with dbt templater (DuckDB dialect)
- **eslint**: TypeScript/JSX lint for dashboard

```bash
pip install pre-commit
pre-commit install
pre-commit run --all-files
```

---

## Load Testing

```bash
locust -f benchmarks/locustfile.py --host http://localhost:8000

# Headless: 100 users, 10/sec spawn, 60 seconds
locust -f benchmarks/locustfile.py --host http://localhost:8000 \
  --headless -u 100 -r 10 -t 60s --csv benchmarks/results/report
```

---

## Writing New Tests

### Python

Create `test_*.py` in the appropriate `tests/` directory. Use pytest fixtures and mock external dependencies.

### dbt

Add schema tests in YAML files or custom SQL tests in `dbt_transform/tests/`.

---

## Test Configuration

See [pyproject.toml](../pyproject.toml) for the default pytest paths. CI runs the components separately because several of them use the package name `src`.
