# Utility Scripts

Helper scripts for setup, data management, and verification.

## Scripts

| Script | Purpose |
|-|-|
| `download_datasets.sh` | Download Hotel Booking Demand dataset from Kaggle |
| `run_pipeline.sh` | Run the three pipeline DAGs in order (used by `make run-pipeline` and `run_demo.sh`) |
| `evaluate_model.py` | CI model evaluation gate (AUC-ROC >= 0.83) |
| `seed_metrics.py` | Populate Grafana dashboards with sample Prometheus data |
| `seed_data.py` | Generate initial seed data for DuckDB |
| `simulate_drift.py` | Run Evidently drift simulations (4 scenarios) |
| `simulate_incident.py` | Data quality incident simulation and validation |
| `load_to_duckdb.py` | Load JSONL files to DuckDB warehouse |
| `verify_data.py` | Verify data in raw tables |
| `verify_marts.py` | Verify transformed mart data |

## Usage

### setup_local.sh

Initialize the local development environment:

```bash
./scripts/setup_local.sh
```

Creates:
- `.env` file from template
- `data/raw/` and `data/processed/` directories
- Initial database schemas

### run_demo.sh

Run the complete demo pipeline:

```bash
./scripts/run_demo.sh
```

Steps:
1. Generates 10,000 sample events
2. Triggers ingestion DAG
3. Triggers transformation DAG
4. Triggers reverse-ETL DAG
5. Prints example queries

Steps 2 to 4 are `run_pipeline.sh`. It triggers each DAG once and waits for Airflow to report success for that run before the next step. It stops with an error if a trigger or a run fails, or if a run is unfinished after `PIPELINE_TIMEOUT` seconds (default 1800, per run). The limit is checked between status requests, so a Docker command that hangs delays it. A run that is still going is left alone. Success means that Airflow finished the runs. It does not check how many rows were loaded or synced.

### seed_data.py

Generate seed data for testing:

```bash
python scripts/seed_data.py --count 1000
```

### load_to_duckdb.py

Load JSONL files to DuckDB (used by ingestion DAG):

```bash
python scripts/load_to_duckdb.py --source /data/raw --target /data/searchflow.duckdb
```

### verify_data.py

Check raw table counts:

```bash
python scripts/verify_data.py
```

Output:
```
raw.search_events: 6,542 rows
raw.click_events: 1,962 rows
raw.conversion_events: 196 rows
```

It opens `data/searchflow.duckdb` under the current folder read-only. An empty table shows 0 rows. If the database or a table cannot be read, the command exits with status 1. For a table, it prints only the DuckDB error type, because the full message can quote stored values. `CatalogException` usually means that the table is missing. Counting does not read every stored value, so a bad value can go unnoticed. `dbt run` and `dbt test` check more.

### verify_marts.py

Check transformed mart data:

```bash
python scripts/verify_marts.py
```

Output:
```
main_analytics.fct_search_funnel: 170 rows
main_analytics.dim_users: 1,607 rows
main_marketing.mart_user_segments: 1,607 rows
main_marketing.mart_recommendations: 67 rows
```

Before these lines it prints the counts of the raw tables and of the staging and intermediate views, and after them one line of totals over the whole funnel table. It handles errors like `verify_data.py`, and exits with status 1 if any of these tables or views cannot be read. It does not check `main_ml.mart_ml_features`, which needs the hotel dataset.

### init_databases.sql

SQL script to initialize database schemas:

```bash
# Run via psql
psql -U airflow -d searchflow -f scripts/init_databases.sql
```

## Make Shortcuts

Most scripts are wrapped in Makefile targets:

```bash
make setup      # setup_local.sh
make demo       # run_demo.sh
make generate   # Generate events
```
