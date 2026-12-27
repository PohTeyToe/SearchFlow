# Utility Scripts

Helper scripts for setup, data management, and verification.

## Scripts

| Script | Purpose |
|-|-|
| `download_datasets.sh` | Use `bash scripts/download_datasets.sh --hotel-only` for the booking benchmark. Omit the flag to also try the optional trip and review downloads. |
| `run_pipeline.sh` | Run the three pipeline DAGs in order (used by `make run-pipeline` and `run_demo.sh`) |
| `check_warehouse.py` | Build and test dbt on temporary generated data |
| `evaluate_model.py` | CI model evaluation gate (AUC-ROC >= 0.83) |
| `seed_metrics.py` | Populate Grafana dashboards with sample Prometheus data |
| `seed_data.py` | Generate initial seed data for DuckDB |
| `simulate_drift.py` | Run Evidently drift simulations (4 scenarios) |
| `simulate_incident.py` | Data quality incident simulation and validation |
| `load_to_duckdb.py` | Load JSONL files to DuckDB warehouse |
| `load_hotel_bookings.py` | Load the hotel dataset into the DuckDB table that `mart_ml_features` reads |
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

Load JSONL event files into DuckDB by hand. No DAG uses this script. Run it from the repository root, because its paths are relative to the current folder:

```bash
python scripts/load_to_duckdb.py
```

It has no options and ignores any that you pass, including `--source` and `--target`. It reads `search_events.jsonl`, `click_events.jsonl` and `conversion_events.jsonl` from `data/raw/`, and writes each one to the table of the same name in the `raw` schema of `data/searchflow.duckdb`.

Each run appends previously unseen event IDs and reports the table totals. Missing files leave their tables untouched. New tables have the primary key and metadata columns used by ingestion. Blank IDs and malformed lines are skipped. A partial line can load on a later run once complete. Database errors stop the command. Pause other DuckDB writers before importing.

### check_warehouse.py

Run `python -m scripts.check_warehouse` from the root to generate 10,000 events and two mock hotel rows in a temporary warehouse, build the dbt models and check the results. For a new Metrics snapshot, add `--snapshot dashboard/src/services/dbtTests.json` and update the run date in `MetricsPage.tsx`. A warning or failure stops the export.

### verify_data.py

Check raw table counts:

```bash
python scripts/verify_data.py
```

Example output from one warehouse

```
raw.search_events: 6,110 rows
raw.click_events: 3,541 rows
raw.conversion_events: 349 rows
```

It opens `data/searchflow.duckdb` under the current folder read-only. An empty table shows 0 rows. If the database or a table cannot be read, the command exits with status 1. For a table, it prints only the DuckDB error type, because the full message can quote stored values. `CatalogException` usually means that the table is missing. Counting does not read every stored value, so a bad value can go unnoticed. `dbt run` and `dbt test` check more.

### verify_marts.py

Check transformed mart data:

```bash
python scripts/verify_marts.py
```

Example output from one warehouse

```
main_analytics.fct_search_funnel: 634 rows
main_analytics.dim_users: 1,221 rows
main_marketing.mart_user_segments: 1,221 rows
main_marketing.mart_recommendations: 11 rows
```

The summary weights each slice’s click rate by searches and conversion rate by clicks. Repeat events contribute to the displayed counts, while a parent advances only once.

Before these lines it prints the counts of the raw tables and of the staging and intermediate views, and after them one line of totals over the whole funnel table. It handles errors like `verify_data.py`, and exits with status 1 if any of these tables or views cannot be read. It does not check `main_ml.mart_ml_features`, which needs the hotel dataset.

### init_databases.sql

Creates the `searchflow` database with the tables the reverse-ETL writes to, and the `metabase` database. Docker Compose runs it when Postgres starts with an empty volume. With a volume from before that, run it once. "already exists" errors are then harmless:

```bash
docker compose exec -T postgres psql -U airflow < scripts/init_databases.sql
```

## Make Shortcuts

Most scripts are wrapped in Makefile targets:

```bash
make setup      # Create the local environment and build images
make demo       # Start services, generate a batch and run the pipeline
make generate   # Generate events
```
