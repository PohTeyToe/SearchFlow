# Changelog

All notable changes to SearchFlow are documented in this file.

## [Unreleased]

### Added
- The first page is a baggage belt that runs by itself. Two real past hotel bookings go through a scanner, the cancellation model's chance steps with the days booked ahead, the three other facts that count most and everything else, and a stamp says what really happened. A hand, a tag or a key takes over at any point. A bar shows what the model would say for another booking date. The model runs in the browser and is downloaded only on that page
- The simulated week moved from the first page to `/dashboard`. All other addresses are unchanged. One menu leads to every page and to the assistant, and the theme is chosen in Settings
- Users: a "High score only" filter, and a line that explains each segment. Search Analytics: the funnel sorted by day, one suitcase per search. The address of the Users page remembers whose score is open

### Fixed
- Dashboard figures show their final value at once. They counted up from 0 when scrolled into view, so the funnel could read "Bookings 0" beside a 4.7% booking rate. With reduced motion, the funnel bars no longer wait for scrolling
- The dashboard no longer shows a cancellation chance for travelers who have no booking. Their score is a rule in points, built from days without activity and searches without a click, and the page shows the sum
- Profile cards, scores and reasons use the same 60 days. The dashboard and the assistant answer from the same snapshot, and a finished day no longer changes at midnight UTC
- The file importer keeps earlier batches. All three writers upgrade a DuckDB file from an older version, once and in one transaction
- Several clicks on one search, or several bookings on one click, no longer push a rate past 100%. Clicks and bookings that match no search stay out of segments, recommendations and emails
- The booking model is tested on bookings whose inputs it never saw in training: AUC 0.88 and accuracy 0.82, instead of 0.89 and 0.83 on an easier split
- The recommender only suggests destinations. Before, search phrases filled almost every place in its list. It is also compared with simply showing the most popular items. `docs/ML_MODELS.md` has both results and why the new score is easy to reach on generated traffic
- On a phone, the tables fit, the menu stays open during development, and the search history is no longer cut off
- The ML API no longer makes up answers. Without a trained model, the recommendation, sentiment and churn endpoints answer 503 with the reason. A churn request must send the booking's features: before, they were derived from the user ID. `/monitor/drift` answers 404 before the first check
- The documented model scores are the ones `scripts/evaluate_model.py` prints. Scores that no run reproduces are gone
- Sorting or filtering the Users table no longer draws old rows over new ones
- Ingestion loads each event file in one statement. Before, its 5-minute runs slowed down with every event ever written
- The `reverse-etl` container can write to its own tables. Fresh installs create them. An existing Postgres volume needs the `init_databases.sql` command below once, even if it already has the database. "already exists" errors are then harmless
- `scripts/seed_metrics.py` reaches Prometheus. To upgrade, recreate the container: `docker-compose up -d prometheus`
- Docker Compose creates the `searchflow` database that the reverse-ETL writes to. An existing Postgres volume needs one manual run: `docker-compose exec -T postgres psql -U airflow < scripts/init_databases.sql`
- The transformation DAG succeeds without the hotel dataset. It no longer builds `mart_ml_features`: load the data with `scripts/load_hotel_bookings.py`, then run `dbt build --select mart_ml_features`
- Weekly training and daily drift monitoring run in the ml-engine container. Before, both failed at import. To upgrade, run `docker-compose build ml-engine`, and on Linux set `DOCKER_GID` in `.env`. Both need `data/raw/hotel_bookings.csv` from `scripts/download_datasets.sh`. Training replaces the files in `ml_engine/models`, including models trained by hand, so it starts paused on a new installation. An existing installation keeps its switch: pause `searchflow_training` in Airflow before upgrading if you want to keep such models
- MLflow starts with its Postgres store and accepts requests from the other containers
- The recommender no longer trains on made-up users when the warehouse is locked, unreadable or empty. It fails, and the scheduled task is retried. Hand runs without a warehouse now need `--synthetic`
- The ML engine health check works, so the search assistant starts. It needed curl, which the image does not have
- `ML_API_KEY` from `.env` reaches the ML engine in Docker, and the search assistant sends it. A key that was set but ignored until now takes effect. To upgrade, run `docker-compose build ml-engine search-assistant`
- The Spark image builds again. It uses `bitnamilegacy/spark:3.5`, because `bitnami/spark` was removed from Docker Hub. The documented job commands now run as root, without which `spark-submit` fails

### Removed
- `docs/ML_ENGINE.md`, which repeated `docs/ML_MODELS.md` and `docs/API.md` with invented numbers
- The unused drift components of the dashboard, which showed sample values

### Changed
- Every page has a new look, in light and dark. Light is now the default for someone who never chose a theme
- The navigation moved from a collapsible sidebar to a bar at the top. On small screens it is still a menu
- Search Analytics opens on the suitcases by day. The plain bars are one press away
- Metrics says what each data test checks in words, with its raw name below, and lists 15 of them until asked for all
- The dashboard demo counts every figure from one simulated list of events, and every page says that the data is simulated. The dbt test list shows a real run. Phones get a menu with names
- All published ports only accept connections from the machine that runs Docker. From elsewhere use an SSH tunnel, see `docs/DEPLOYMENT.md`

## [0.9.0] - 2025-04-02

### Added
- Prometheus, Grafana (:3001), Loki, statsd-exporter, kafka-exporter, promtail Docker services (6 new containers)
- 4 provisioned Grafana dashboards: pipeline-health, ml-serving, kafka-metrics, system-overview
- Evidently AI drift detection module with 4 simulation scenarios (pandemic, seasonal, geographic, price inflation)
- Monitoring Airflow DAG with conditional retraining via TriggerDagRunOperator
- `/monitor/drift`, `/monitor/performance`, `/monitor/drift/report` API endpoints
- structlog JSON logging configuration for all 4 Python services
- SLA monitoring (`sla=timedelta()`) on all 5 Airflow DAGs
- `docs/INCIDENT_RUNBOOK.md` with 5 failure scenario decision trees
- `docs/INCIDENT_EXAMPLES.md` with 2 postmortem examples
- `docs/SCALE.md` — scaling analysis for 10M events/day
- `docs/DECISIONS.md` — 8 architecture decision records
- `scripts/evaluate_model.py` — CI model evaluation gate (AUC-ROC >= 0.83)
- `scripts/seed_metrics.py` — populate Grafana dashboards with sample data
- `scripts/simulate_incident.py` — data quality incident simulation
- `scripts/simulate_drift.py` — distribution shift simulation with Evidently reports
- Dashboard drift monitoring panel (DriftMonitor, DriftStatusIndicator, PerformanceChart)
- Pre-commit hooks: ruff (Python), sqlfluff (SQL), eslint (TypeScript)
- `.sqlfluff` config with dbt templater and DuckDB dialect

### Changed
- Consolidated CI workflow from 7 jobs to 5, added model-eval gate
- Docker Compose: 14 services → 20 services
- Airflow StatsD metrics emission to statsd-exporter
- README updated with real model metrics, dataset attribution, Grafana URL

## [0.8.0] - 2025-03-27

### Added
- Hotel Booking Demand dataset integration (119,390 bookings, CC BY 4.0)
- Churn model rewrite with 14 hotel booking features and XGBoost (AUC-ROC 0.87+)
- Sentiment and recommender training updated for real datasets
- Event generator samples from real hotel booking distributions
- dbt model contracts with `contract: {enforced: true}` on mart models
- 12 dbt unit tests for transformation logic
- `mart_ml_features` dbt model computing 14 churn features in SQL
- 3 custom dbt generic tests (test_positive_value, test_valid_ratio, test_referential_integrity)
- Kafka 4.0 KRaft streaming pipeline with DuckDB consumer
- Search assistant LangGraph agent with 5 tools
- MLflow experiment tracking for all model training
- Prometheus FastAPI instrumentator on ML Engine

### Changed  
- Training scripts use MLflow autolog + manual metric/artifact logging
- dbt source freshness thresholds tightened
- dbt-duckdb upgraded to 1.8+

## [0.6.0] - 2026-01-06

### Added
- Locust load test suite for ML API endpoints (`benchmarks/locustfile.py`)
- Benchmark runner script with CSV report output (`benchmarks/run_benchmark.sh`)
- Python test job in GitHub Actions CI pipeline
- Evaluation metrics tests for precision, NDCG, and AUC-ROC

### Changed
- CI workflow now runs dbt compile, Python lint, and Python tests in parallel

## [0.5.0] - 2025-12-20

### Added
- PySpark session analysis job with 30-minute sessionization (`spark/session_analysis.py`)
- PySpark user segmentation with engagement scoring (`spark/user_segmentation.py`)
- Spark service in docker-compose with Bitnami image
- PyTorch sentiment training pipeline with DistilBERT fine-tuning

### Changed
- docker-compose.yml updated with Spark master service, ports 7077 and 8088

## [0.4.0] - 2025-12-11

### Added
- ML model evaluation framework with honest metrics (no demo boosts)
- Training results directory for persisted metrics JSON files
- README updated with real performance numbers from evaluation runs

### Fixed
- Removed artificial metric inflation from ML training code
- Evaluation metrics now reflect actual model performance

## [0.3.0] - 2025-11-26

### Added
- React + TypeScript analytics dashboard with 38 components
- ML engine with three models: recommendation, sentiment, churn
- FastAPI inference server with Redis caching
- Component-level README files for each service
- Dashboard screenshots in README
- Comprehensive ML engine documentation

### Changed
- Rebranded as Travel Search Analytics Platform with problem-focused narrative
- Dashboard optimized for 10K+ events using data decimation

## [0.2.0] - 2025-11-22

### Added
- Airflow DAGs for ingestion, transformation, and reverse-ETL
- dbt models: staging, intermediate, and mart layers
- Reverse-ETL service with CRM, email, and Redis sync
- Event generator with realistic travel search simulation
- DuckDB warehouse with raw, staging, and mart schemas
- PostgreSQL CRM simulation tables
- Redis event buffer and ML cache
- Metabase for BI dashboards

## [0.1.0] - 2025-11-21

### Added
- Initial project structure and docker-compose configuration
- Event data models (SearchEvent, ClickEvent, ConversionEvent)
- File-based event publisher
- Database initialization scripts
- Environment configuration and .gitignore
