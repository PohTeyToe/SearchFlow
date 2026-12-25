-- SearchFlow Database Initialization
-- Runs via /docker-entrypoint-initdb.d/ on first Postgres boot
-- If your Postgres volume is older than that, run it once by hand:
--   docker-compose exec -T postgres psql -U airflow < scripts/init_databases.sql

-- Create Metabase database (for Metabase metadata)
SELECT 'Creating metabase database...' AS status;
CREATE DATABASE metabase;

-- Create SearchFlow database (for application data)
SELECT 'Creating searchflow database...' AS status;
CREATE DATABASE searchflow;

-- Create searchflow user
SELECT 'Creating searchflow user...' AS status;
CREATE USER searchflow WITH PASSWORD 'searchflow123';

-- Grant privileges
GRANT ALL PRIVILEGES ON DATABASE searchflow TO searchflow;

SELECT 'Database initialization complete!' AS status;
