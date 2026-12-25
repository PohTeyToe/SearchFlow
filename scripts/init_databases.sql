-- SearchFlow Database Initialization
-- Runs via /docker-entrypoint-initdb.d/ on first Postgres boot
-- If your Postgres volume is older than that, run it once by hand:
--   docker compose exec -T postgres psql -U airflow < scripts/init_databases.sql

-- Create Metabase database (for Metabase metadata)
SELECT 'Creating metabase database...' AS status;
CREATE DATABASE metabase;

-- Create SearchFlow database (for application data)
SELECT 'Creating searchflow database...' AS status;
CREATE DATABASE searchflow;

-- Create searchflow user
SELECT 'Creating searchflow user...' AS status;
CREATE USER searchflow WITH PASSWORD 'searchflow123';

-- Owning the database lets this user create tables in it. A grant on the database does not
ALTER DATABASE searchflow OWNER TO searchflow;

-- The reverse-ETL tables, owned by the user the reverse-etl container logs in as
\connect searchflow
-- On an older volume these tables may exist with another owner, the first without two columns
ALTER TABLE IF EXISTS public.crm_user_segments
    OWNER TO searchflow,
    ADD COLUMN IF NOT EXISTS previous_segment VARCHAR(50),
    ADD COLUMN IF NOT EXISTS segment_changed_at TIMESTAMP;
ALTER TABLE IF EXISTS public.email_queue OWNER TO searchflow;
SET ROLE searchflow;

-- ============================================
-- CRM SIMULATION TABLES (Reverse-ETL Destinations)
-- ============================================

CREATE TABLE IF NOT EXISTS public.crm_user_segments (
    user_id             VARCHAR(36) PRIMARY KEY,
    segment             VARCHAR(50) NOT NULL,
    engagement_score    INTEGER,
    lifetime_revenue    DECIMAL(12,2),
    lifetime_conversions INTEGER,
    primary_platform    VARCHAR(20),
    primary_country     VARCHAR(2),
    first_seen_at       TIMESTAMP,
    last_seen_at        TIMESTAMP,
    synced_at           TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    previous_segment    VARCHAR(50),
    segment_changed_at  TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_crm_segment ON public.crm_user_segments(segment);
CREATE INDEX IF NOT EXISTS idx_crm_synced ON public.crm_user_segments(synced_at);

-- ============================================
-- EMAIL QUEUE (Reverse-ETL Destination)
-- ============================================

CREATE TABLE IF NOT EXISTS public.email_queue (
    id                  SERIAL PRIMARY KEY,
    user_id             VARCHAR(36) NOT NULL,
    email_template      VARCHAR(100) NOT NULL,
    payload             JSON NOT NULL,
    priority            INTEGER DEFAULT 5,
    status              VARCHAR(20) DEFAULT 'pending',
    created_at          TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    processed_at        TIMESTAMP,
    
    CONSTRAINT valid_status CHECK (status IN ('pending', 'processing', 'sent', 'failed'))
);

CREATE INDEX IF NOT EXISTS idx_email_status ON public.email_queue(status, priority);

SELECT 'Database initialization complete!' AS status;
