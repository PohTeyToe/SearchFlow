-- SearchFlow Database Initialization
-- Run this to set up the warehouse schema

-- ============================================
-- ADDITIONAL DATABASES (for fresh deployments)
-- Note: This runs in the 'airflow' database context.
-- scripts/init_databases.sql creates the other databases and the reverse-ETL tables.
-- ============================================

-- ============================================
-- SCHEMAS
-- ============================================

CREATE SCHEMA IF NOT EXISTS raw;
CREATE SCHEMA IF NOT EXISTS staging;
CREATE SCHEMA IF NOT EXISTS intermediate;
CREATE SCHEMA IF NOT EXISTS analytics;
CREATE SCHEMA IF NOT EXISTS marketing;

-- ============================================
-- RAW TABLES (Append-Only Event Storage)
-- ============================================

CREATE TABLE IF NOT EXISTS raw.search_events (
    event_id        VARCHAR(36) PRIMARY KEY,
    payload         JSON NOT NULL,
    ingested_at     TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    source_file     VARCHAR(255),
    batch_id        VARCHAR(36)
);

CREATE TABLE IF NOT EXISTS raw.click_events (
    event_id        VARCHAR(36) PRIMARY KEY,
    payload         JSON NOT NULL,
    ingested_at     TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    source_file     VARCHAR(255),
    batch_id        VARCHAR(36)
);

CREATE TABLE IF NOT EXISTS raw.conversion_events (
    event_id        VARCHAR(36) PRIMARY KEY,
    payload         JSON NOT NULL,
    ingested_at     TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    source_file     VARCHAR(255),
    batch_id        VARCHAR(36)
);

-- Indexes for incremental processing
CREATE INDEX IF NOT EXISTS idx_raw_search_ingested ON raw.search_events(ingested_at);
CREATE INDEX IF NOT EXISTS idx_raw_click_ingested ON raw.click_events(ingested_at);
CREATE INDEX IF NOT EXISTS idx_raw_conversion_ingested ON raw.conversion_events(ingested_at);

-- ============================================
-- PIPELINE METADATA
-- ============================================

CREATE TABLE IF NOT EXISTS public.pipeline_runs (
    run_id              VARCHAR(36) PRIMARY KEY,
    dag_id              VARCHAR(100) NOT NULL,
    run_type            VARCHAR(50),
    started_at          TIMESTAMP NOT NULL,
    completed_at        TIMESTAMP,
    status              VARCHAR(20),
    rows_processed      INTEGER,
    error_message       TEXT
);

CREATE TABLE IF NOT EXISTS public.sync_log (
    sync_id             VARCHAR(36) PRIMARY KEY,
    sync_type           VARCHAR(100) NOT NULL,
    source_table        VARCHAR(100),
    destination         VARCHAR(100),
    started_at          TIMESTAMP NOT NULL,
    completed_at        TIMESTAMP,
    rows_extracted      INTEGER,
    rows_upserted       INTEGER,
    rows_unchanged      INTEGER,
    error_message       TEXT
);

-- ============================================
-- GRANT PERMISSIONS (for multi-user setup)
-- ============================================

-- Grant usage on schemas
GRANT USAGE ON SCHEMA raw TO PUBLIC;
GRANT USAGE ON SCHEMA staging TO PUBLIC;
GRANT USAGE ON SCHEMA intermediate TO PUBLIC;
GRANT USAGE ON SCHEMA analytics TO PUBLIC;
GRANT USAGE ON SCHEMA marketing TO PUBLIC;

-- Grant SELECT on all tables
GRANT SELECT ON ALL TABLES IN SCHEMA raw TO PUBLIC;
GRANT SELECT ON ALL TABLES IN SCHEMA staging TO PUBLIC;
GRANT SELECT ON ALL TABLES IN SCHEMA intermediate TO PUBLIC;
GRANT SELECT ON ALL TABLES IN SCHEMA analytics TO PUBLIC;
GRANT SELECT ON ALL TABLES IN SCHEMA marketing TO PUBLIC;
