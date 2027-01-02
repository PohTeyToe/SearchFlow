# SearchFlow architecture

## What a visitor sees

The [public dashboard](https://searchflow-app.vercel.app) works without the local services. [Browser traffic](../dashboard/src/services/sampleData.ts) supplies the searches, clicks and bookings. [Sample runs](../dashboard/src/services/samplePipelines.ts) follow the Airflow schedules. Metrics includes a [snapshot of a dbt run](../dashboard/src/services/dbtTests.json). The dashboard does not query a running warehouse.

A browser profile shows a demo score in points based on idle days and the share of searches without a click. The XGBoost model takes a different input, a hotel reservation. The demo has no link from a simulated traveler to a reservation in the training data.

## What a local pipeline writes

The [Compose configuration](../docker-compose.yml) runs the event generator continuously with file output. The generator targets ten events per second. It chooses whether to generate clicks for a search, then emits one to three clicks if selected. Each click has its own chance of a booking. These settings are simulation parameters. Throughput and conversion rates vary.

| Stage | Input | Output |
|---|---|---|
| [Ingestion](../airflow/dags/ingestion_dag.py) | Three JSONL files, scanned every five minutes | DuckDB tables in `raw` |
| [Optional Kafka consumer](../kafka_consumer/src/consumer.py) | Topics from a generator started with `--output kafka` or `--output all` | The same raw tables |
| [Transformation](../airflow/dags/transformation_dag.py) | Raw events | Staging views, session and journey views, hourly analytics and marketing tables |
| [Reverse ETL](../airflow/dags/reverse_etl_dag.py) | Segments and destination rankings | PostgreSQL CRM rows and Redis hashes every six hours |

The optional [email queue command](../reverse_etl/src/syncs/email_triggers_sync.py) runs separately. The [ML feature mart](../dbt_transform/models/marts/ml/mart_ml_features.sql) needs a separate hotel booking table. Airflow excludes that mart from the event pipeline.

## Replaying a file

Suppose a file contains searches S1 and S2. Two clicks point at S1. A later file repeats one of those clicks and adds a booking.

1. Each raw table uses the event ID as its key. Replaying the same click ID leaves two click rows. A new payload for a stored ID cannot update that event.
2. [Sessions](../dbt_transform/models/intermediate/int_search_sessions.sql) link a click to a search and a booking to a click by parent ID and session. If the booking arrives first, it can join on a later rebuild. A partial JSON line can be read again after the writer finishes it.
3. The [funnel](../dbt_transform/models/marts/analytics/fct_search_funnel.sql) counts two clicks and one clicked search. Click-through is 1/2. If the booking links to one of the clicks, click-to-booking is also 1/2.
4. The [verification command](../scripts/verify_marts.py) weights the daily rates by the number of searches and clicks in each slice. A small segment cannot influence the overall rate as much as a large one.

[Run the replay test and the warehouse build](../README.md#reproduce-the-funnel). The test fixes event times and compares counts, rates and revenue across repeated imports. Rebuilding a mart can change recency-based segments and generation timestamps as the clock moves.

Keep files until a successful import. A malformed line can be skipped. DuckDB allows one writing process, so use separate windows for manual loads and scheduled writes. A lock can make a writer retry. There is no end-to-end delivery guarantee across DuckDB, PostgreSQL and Redis.

## Three ways to suggest a destination

- The [browser](../dashboard/src/services/mockApi.ts) suggests destinations from the traveler's searches and popular places.
- The [SQL mart](../dbt_transform/models/marts/marketing/mart_recommendations.sql) finds users with at least two shared destinations, weights clicks and bookings, and ranks other destinations for reverse ETL.
- The [model API](../ml_engine/api/main.py) loads an independently trained recommender. It blends collaborative scores with item similarity and can cache its own responses in Redis. On the generated example it [finds the hidden destination for 98 of 100 users](ML_MODELS.md#evaluation), because their own searches name it. Popular unseen items find 31.

The [model guide](ML_MODELS.md) explains the ranking holdout, sentiment training and hotel cancellation benchmark. The [local assistant](../search_assistant/src/tools) can query DuckDB and the model API. Its language model requires separate configuration.

## Operations

See the [pipeline guide](DATA_PIPELINE.md) for schedules and the [incident runbook](INCIDENT_RUNBOOK.md) for troubleshooting. [Prometheus](../monitoring/prometheus/prometheus.yml) collects service metrics. [Grafana](../monitoring/grafana/provisioning/dashboards) includes dashboards for pipeline health, model serving, Kafka and system status. Promtail ships logs to Loki.

The [scaling analysis](SCALE.md) discusses a larger deployment. The repository runs a local, single-node warehouse. There is no production traffic benchmark here.
