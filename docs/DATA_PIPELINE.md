# Data Pipeline Documentation

## Overview

Airflow loads generated search events into DuckDB. dbt turns them into daily funnel and user tables. Airflow then syncs segments to PostgreSQL and recommendations to Redis.

The file importer runs every five minutes and the marts rebuild hourly. A search can wait until the next scheduled run of each job. No end-to-end latency has been measured here.

---

## Pipeline Architecture

```
Event Generator  -->  JSONL files  -->  Airflow Ingestion DAG
    (10 evt/s)       data/raw/           (every 5 min)
                                              |
                                              v
                                       DuckDB raw schema
                                       (raw.search_events,
                                        raw.click_events,
                                        raw.conversion_events)
                                              |
                                              v
                                    Airflow Transformation DAG
                                          (hourly)
                                              |
                            +-----------------+-----------------+
                            |                 |                 |
                            v                 v                 v
                    dbt staging         dbt intermediate    dbt marts
                    (views)             (views)             (tables)
                                                                |
                                                                v
                                                    Airflow Reverse-ETL DAG
                                                        (every 6 hours)
                                                                |
                                                   +------------+-------------+
                                                   |                          |
                                                   v                          v
                                            PostgreSQL CRM               Redis cache
                                          (crm_user_segments)         (searchflow:reco:*)
```

---

## Airflow DAGs

### 1. Ingestion DAG (`searchflow_ingestion`)

**File**: `airflow/dags/ingestion_dag.py`
**Schedule**: Every 5 minutes (`*/5 * * * *`)
**Max Active Runs**: 1

Reads JSONL files from `data/raw/` and inserts events into DuckDB raw tables. Uses `INSERT OR IGNORE` keyed on `event_id` for idempotent writes.

**Task flow**:
```
start --> ingest_search_events --> ingest_click_events --> ingest_conversion_events --> log_metrics --> end
```

Tasks run sequentially because DuckDB permits one writing process. A missing file leaves an empty table on first use and preserves existing rows on later runs. A partial JSON line can load once complete. Each run scans the files again, so keep a batch until a successful import.

**Configuration**:
- `DUCKDB_PATH`: Path to warehouse file (default `/data/searchflow.duckdb`)
- Source directory: `/data/raw/`
- Retries: 3, retry delay 2 minutes

### 2. Transformation DAG (`searchflow_transformation`)

**File**: `airflow/dags/transformation_dag.py`
**Schedule**: Hourly (`0 * * * *`)
**Max Active Runs**: 1

Runs dbt models in layer order: staging, intermediate, marts. Then runs `dbt test` and generates documentation.

**Task flow**:
```
start --> dbt_deps --> dbt_run_staging --> dbt_run_intermediate --> dbt_run_marts --> dbt_test --> dbt_docs_generate --> end
```

**dbt Models**:

| Layer | Models | Materialization |
|-|-|
| Staging | `stg_search_events`, `stg_click_events`, `stg_conversion_events` | View |
| Intermediate | `int_search_sessions`, `int_user_journeys` | View |
| Marts (analytics) | `fct_search_funnel`, `dim_users` | Table |
| Marts (marketing) | `mart_user_segments`, `mart_recommendations` | Table |
| Marts (ML) | `mart_ml_features` | Table. Not built by this DAG: it needs the hotel dataset, see `scripts/load_hotel_bookings.py` |

### 3. Reverse-ETL DAG (`searchflow_reverse_etl`)

**File**: `airflow/dags/reverse_etl_dag.py`
**Schedule**: Every 6 hours (`0 */6 * * *`)
**Max Active Runs**: 1

Syncs user segments to PostgreSQL and recommendation scores to Redis. Email triggers have a [separate command](../reverse_etl/src/main.py).

**Task flow**:
```
start --> [sync_user_segments, sync_recommendations] --> log_metrics --> end
```

Segment and recommendation syncs run in parallel since they write to different destinations.

### 4. Training DAG (`searchflow_training`)

**File**: `airflow/dags/training_dag.py`
**Schedule**: Weekly on Sundays (`0 0 * * 0`), paused on a new installation until somebody switches it on
**Max Active Runs**: 1

Orchestrates retraining of all 3 ML models via `docker exec` into the ml-engine container. Each model logs to MLflow.

**Task flow**:
```
train_churn → train_sentiment → train_recommender → serve_new_models
```

**SLA**: 30 minutes per task.

### 5. Monitoring DAG (`searchflow_model_monitoring`)

**File**: `airflow/dags/monitoring_dag.py`
**Schedule**: Daily at 6 AM (`0 6 * * *`)

Runs Evidently drift detection against hotel booking reference data. If drift exceeds threshold (score > 0.3), triggers the training DAG for automatic retraining. While that DAG is paused, no run is requested and the `retrain_paused` task says so.

**Task flow**:
```
check_drift → evaluate_drift → [trigger_retrain | retrain_paused | skip_retrain]
```

**SLA**: 20 minutes.

---

## Kafka Streaming Pipeline

In addition to file-based ingestion, SearchFlow supports real-time streaming via Apache Kafka 4.0 (KRaft mode — no ZooKeeper).

**Producer**: With `--output kafka` or `--output all`, the event generator publishes to the `searchflow.search-events`, `searchflow.click-events` and `searchflow.conversion-events` topics via `confluent-kafka`.
**Consumer**: `kafka_consumer/` reads from Kafka, batch-inserts into DuckDB and retries a failed write every 2 seconds, for example while another process holds the write lock.

```
Event Generator → Kafka (one topic per event type) → Kafka Consumer → DuckDB raw tables
```

For a local consumer outside Compose, install `kafka_consumer/requirements.txt` and run `python -m kafka_consumer.src.main` from the repository root so the shared `warehouse` package is on the import path.

**Configuration**: `KAFKA_BOOTSTRAP_SERVERS=kafka:9092`, consumer group `searchflow-consumers`.

---

## dbt Configuration

**Project file**: `dbt_transform/dbt_project.yml`
**Profile**: `searchflow` (DuckDB adapter)
**Packages**: Listed in `dbt_transform/packages.yml`

### How events count

The event producer assigns each session. A click must match the search ID and session. A booking must match the click ID and session. Unmatched events remain in staging. A late parent can change an earlier day's totals on the next build.

The daily funnel groups by session start date and dimensions. Its click rate counts searches with at least one click, divided by searches. Its conversion rate counts clicks with at least one booking, divided by clicks. The search-to-conversion rate uses booked searches over searches. Event totals count every linked event.

### Project variables

These values appear in the project configuration. The current SQL does not apply them. There is no automatic timeout, attribution cutoff or minimum batch size.

| Variable | Default | Description |
|-|-|-|
| `conversion_window_hours` | 24 | How long after a search a conversion can be attributed |
| `session_timeout_minutes` | 30 | Inactivity period that ends a session |
| `min_events_for_analysis` | 100 | Minimum events required before running analysis |

### Schema Layout

```
raw.*                 -- Append-only event storage
main_staging.*        -- Cleaned and typed views
main_intermediate.*   -- Business logic (sessions, journeys)
main_analytics.*      -- Fact and dimension tables
main_marketing.*      -- Reverse-ETL source tables
```

### Running dbt Manually

```bash
# Inside the Airflow container
docker compose exec airflow-scheduler bash

cd /dbt

# Install packages
dbt deps

# Build event models without the separately loaded hotel dataset
dbt run --exclude mart_ml_features

# Run a specific layer
dbt run --select staging
dbt run --select marts.analytics

# Test the event models
dbt test --exclude mart_ml_features

# Generate documentation under /dbt/target
dbt docs generate
```

---

## Data Quality

The [warehouse check](../scripts/check_warehouse.py) runs 104 data tests and 13 unit tests on generated events and two synthetic hotel rows. It fails on any test warning. The Airflow transformation skips the hotel mart and uses the project's configured test severity.

The [source configuration](../dbt_transform/models/staging/_sources.yml) defines freshness thresholds separately. Run `dbt source freshness` to measure them. File ingestion timestamps show when a row arrived in the warehouse.

---

## Event Schemas

### Search Event

| Field | Type | Description |
|-|-|-|
| `event_id` | UUID | Unique event identifier |
| `event_type` | string | Always `"search"` |
| `timestamp` | ISO 8601 | When the search occurred |
| `user_id` | string or null | Null for anonymous users |
| `session_id` | UUID | Groups events in a browsing session |
| `query` | string | Search query text |
| `results_count` | int | Number of results returned |
| `platform` | string | `web`, `ios`, or `android` |
| `device_type` | string | `desktop`, `mobile`, or `tablet` |
| `geo.country` | string | Two-letter country code |
| `geo.city` | string | City name |
| `utm_source` | string or null | Marketing source |
| `filters` | object | Price, date, and traveler filters |

### Click Event

| Field | Type | Description |
|-|-|-|
| `event_id` | UUID | Unique event identifier |
| `search_event_id` | UUID | Links to the parent search |
| `result_position` | int | Position in search results (1-8) |
| `result_type` | string | `flight`, `hotel`, `car`, or `package` |
| `result_price` | float | Displayed price |
| `result_provider` | string | Provider name (e.g., `expedia`) |
| `result_destination` | string | Destination name |

### Conversion Event

| Field | Type | Description |
|-|-|-|
| `event_id` | UUID | Unique event identifier |
| `click_event_id` | UUID | Links to the parent click |
| `booking_value` | float | Total booking amount |
| `commission` | float | Platform commission (5-15% of value) |
| `product_type` | string | `flight`, `hotel`, `car`, or `package` |
| `provider` | string | Provider name |
| `currency` | string | Currency code (default `CAD`) |

---

## Troubleshooting

### Ingestion DAG fails with "database locked"

DuckDB only allows one writer at a time. Ensure `max_active_runs: 1` is set and no other process holds the database file open.

### dbt models fail with "relation does not exist"

Run ingestion first to create the raw tables. Models depend on raw data being present.

```bash
make run-ingest
# Wait for completion
make run-transform
```

### Reverse-ETL shows 0 rows synced

The mart tables may be empty. Verify data exists:

```bash
make shell-airflow
python -c "import duckdb; c=duckdb.connect('/data/searchflow.duckdb'); print(c.sql('SELECT COUNT(*) FROM main_marketing.mart_user_segments'))"
```

### Events not appearing in raw files

Check the event generator container is running:

```bash
docker compose logs event-generator
```

Verify files exist in `data/raw/`:

```bash
ls -la data/raw/*.jsonl
```
