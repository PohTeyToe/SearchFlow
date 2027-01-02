# Data schemas and counting rules

The [event types](../event_generator/src/models.py) define the JSON written by the generator. The links below point to the transformations and contracts used by the DuckDB pipeline.

## Events and raw storage

All events carry an `event_id`, type, timestamp, producer-assigned `session_id` and optional `user_id`.

| Event | Parent | Examples of event fields | Staging view |
|---|---|---|---|
| Search | Starts a journey | Query, result count, platform, geography, campaign | [stg_search_events](../dbt_transform/models/staging/stg_search_events.sql) |
| Click | `search_event_id` | Result position, destination, provider, price | [stg_click_events](../dbt_transform/models/staging/stg_click_events.sql) |
| Conversion | `click_event_id` | Booking value, commission, currency, product type | [stg_conversion_events](../dbt_transform/models/staging/stg_conversion_events.sql) |

The [raw table definitions](../warehouse/event_tables.py) apply to `raw.search_events`, `raw.click_events` and `raw.conversion_events`. Each stores the ID as its primary key, the JSON payload, `ingested_at` and optional `source_file` and `batch_id` metadata.

The file importer, ingestion DAG and Kafka writer upgrade a legacy unkeyed table before inserting. The upgrade discards null and blank IDs and keeps the newest ingestion per ID, breaking timestamp ties by the last physical row. A failed rebuild rolls back. After migration, the first stored payload wins on replay.

Staging parses the JSON and normalizes fields such as the search query. Unmatched children stay available for later attribution. See the [sources](../dbt_transform/models/staging/_sources.yml) and [staging checks](../dbt_transform/models/staging/_staging.yml).

## Sessions and journeys

- [int_search_sessions](../dbt_transform/models/intermediate/int_search_sessions.sql) groups searches by the session ID supplied by the producer. It uses the earliest search for session context, breaking ties by event ID. The session ends at the last linked event. An idle interval does not create a new session.
- [int_user_journeys](../dbt_transform/models/intermediate/int_user_journeys.sql) starts with searches and left joins clicks and bookings. Both intermediate views require the parent ID and session ID to match at each step. A journey belongs to the person who booked, then to the person who clicked, then to the one who searched, because someone can sign in halfway. A later rebuild can include a previously unmatched event when its parent arrives.
- A journey row represents one path. A search with two clicks can appear twice, as can a click with two bookings. Count distinct parent IDs when measuring how many parents advanced.

## Analytics

The [daily funnel](../dbt_transform/models/marts/analytics/fct_search_funnel.sql) groups sessions by start date, platform, device type, country, source and campaign. Add the numerators and denominators separately before computing a rate across groups.

| Field | Numerator | Denominator |
|---|---|---|
| `click_through_rate` | `total_clicked_searches` | `total_searches` |
| `conversion_rate` | `total_converted_clicks` | `total_clicks` |
| `search_to_conversion_rate` | `total_converted_searches` | `total_searches` |

A zero denominator produces zero in this mart. With one search, one click and two bookings, all three rates are 1. Both bookings count in `total_conversions` and contribute to revenue. The [session checks](../dbt_transform/models/intermediate/_intermediate.yml) and [analytics contracts](../dbt_transform/models/marts/analytics/_analytics.yml) bound the number of distinct parents that advance.

[dim_users](../dbt_transform/models/marts/analytics/dim_users.sql) summarizes sessions for known users. It keeps averages of session rates separate from lifetime rates.

## Marketing, ML and downstream tables

- [mart_user_segments](../dbt_transform/models/marts/marketing/mart_user_segments.sql) assigns one segment per user in priority order. A recent booking must have a linked click and search to end abandonment.
- [mart_recommendations](../dbt_transform/models/marts/marketing/mart_recommendations.sql) ranks destinations from similar travelers using validated journeys. The [ML trainer](../ml_engine/src/training/train_recommender.py) separately learns from search queries and linked click destinations, and recommends only destinations.
- [mart_ml_features](../dbt_transform/models/marts/ml/mart_ml_features.sql) reads the [hotel bookings table](../scripts/load_hotel_bookings.py) separately from travel events.
- [PostgreSQL setup](../scripts/init_databases.sql) defines the CRM segments and email queue. See [reverse ETL](../reverse_etl/src/syncs) for the destination mappings, including Redis.

## Verification

[Run the warehouse checks](../README.md#reproduce-the-funnel) to exercise the SQL on generated events. The [dbt fixtures](../dbt_transform/models/_unit_tests.yml) cover individual models. The [replay tests](../tests/test_event_replay.py) and [upgrade tests](../tests/test_warehouse_upgrade.py) cover late parents, wrong sessions, repeats and legacy files.
