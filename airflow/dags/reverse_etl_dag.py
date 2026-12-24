"""
SearchFlow Reverse-ETL DAG

Syncs transformed data back to operational systems:
- User segments → CRM (Postgres)
- Email triggers → Email queue
- Recommendations → Redis cache

Runs every 6 hours.
"""

import os
from datetime import datetime, timedelta

from airflow.operators.empty import EmptyOperator
from airflow.operators.python import PythonOperator

from airflow import DAG

default_args = {
    'owner': 'searchflow',
    'depends_on_past': False,
    'email_on_failure': False,
    'retries': 2,
    'retry_delay': timedelta(minutes=5),
    'sla': timedelta(minutes=15),
}


def _sync_error(step, error):
    """Build a task failure that is safe to log.

    Driver messages can quote hosts, logins and row values such as user IDs, so
    keep only the error class and, for Postgres, the SQLSTATE code. Callers first
    clear ``args``, which holds the message. A cancellation that waited for a
    blocked driver call can be raised as soon as this function is entered, and its
    traceback would otherwise print the driver error.
    """
    detail = type(error).__name__
    sqlstate = getattr(error, 'pgcode', None)
    if sqlstate:
        detail = f"{detail}, SQLSTATE {sqlstate}"
    return RuntimeError(f"{step} failed: {detail}")


def _close(name, close, driver_error):
    """Close a client without replacing the sync's own result or error.

    Only ordinary cleanup errors are ignored. Airflow can cancel a task by raising
    an ordinary Exception at any point, so everything else must propagate: a task
    cancelled here must not carry on and write.
    """
    try:
        close()
    except (driver_error, OSError) as e:
        print(f"Warning: Could not close {name}: {type(e).__name__}")


def _read_warehouse(query):
    """Return all rows. A failed read raises, so it never looks like no rows."""
    import duckdb

    duckdb_path = os.getenv('DUCKDB_PATH', '/data/searchflow.duckdb')
    warehouse = None
    try:
        warehouse = duckdb.connect(duckdb_path, read_only=True)
        return warehouse.execute(query).fetchall()
    except duckdb.Error as e:
        e.args = ()
        raise _sync_error('Warehouse read', e) from None
    finally:
        if warehouse is not None:
            _close('warehouse', warehouse.close, duckdb.Error)


def sync_user_segments(**context):
    """Sync user segments to CRM table."""
    import psycopg2
    from psycopg2.extras import execute_values

    segments = _read_warehouse("""
            SELECT
                user_id,
                segment,
                engagement_score,
                lifetime_revenue,
                lifetime_conversions,
                primary_platform,
                primary_country,
                first_seen_at,
                last_seen_at
            FROM main_marketing.mart_user_segments
            WHERE user_id IS NOT NULL
        """)

    print(f"Extracted {len(segments)} segments from warehouse")

    if not segments:
        return {'segments_synced': 0}

    # Load to CRM (Postgres)
    postgres_config = {
        'host': os.getenv('POSTGRES_HOST', 'postgres'),
        'port': int(os.getenv('POSTGRES_PORT', '5432')),
        'dbname': os.getenv('POSTGRES_DB', 'searchflow'),
        'user': os.getenv('POSTGRES_USER', 'airflow'),
        'password': os.getenv('POSTGRES_PASSWORD', 'airflow'),
        # Limit common stalls (connect, dead peer, lock, slow statement) so they
        # fail and retry instead of holding the only active run. Not covered: a
        # live peer that never answers, and the task's total time.
        'connect_timeout': 10,  # seconds, per resolved address
        'keepalives_idle': 30,  # seconds; a dead peer is noticed in about 60
        'keepalives_interval': 10,
        'keepalives_count': 3,
        'tcp_user_timeout': 60_000,  # milliseconds sent data may go unacknowledged
        'options': '-c lock_timeout=30s -c statement_timeout=60s',  # server side
    }

    conn = None
    try:
        conn = psycopg2.connect(**postgres_config)
        cursor = conn.cursor()

        # Ensure table exists
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS crm_user_segments (
                user_id VARCHAR(36) PRIMARY KEY,
                segment VARCHAR(50),
                engagement_score INTEGER,
                lifetime_revenue DECIMAL(12,2),
                lifetime_conversions INTEGER,
                primary_platform VARCHAR(20),
                primary_country VARCHAR(2),
                first_seen_at TIMESTAMP,
                last_seen_at TIMESTAMP,
                synced_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        """)

        # Upsert segments
        execute_values(
            cursor,
            """
            INSERT INTO crm_user_segments
            (user_id, segment, engagement_score, lifetime_revenue,
             lifetime_conversions, primary_platform, primary_country,
             first_seen_at, last_seen_at, synced_at)
            VALUES %s
            ON CONFLICT (user_id) DO UPDATE SET
                segment = EXCLUDED.segment,
                engagement_score = EXCLUDED.engagement_score,
                lifetime_revenue = EXCLUDED.lifetime_revenue,
                lifetime_conversions = EXCLUDED.lifetime_conversions,
                primary_platform = EXCLUDED.primary_platform,
                primary_country = EXCLUDED.primary_country,
                first_seen_at = EXCLUDED.first_seen_at,
                last_seen_at = EXCLUDED.last_seen_at,
                synced_at = CURRENT_TIMESTAMP
            """,
            [(
                row[0], row[1], row[2], row[3], row[4],
                row[5], row[6], row[7], row[8], datetime.utcnow()
            ) for row in segments]
        )

        conn.commit()
    except psycopg2.Error as e:
        e.args = ()
        raise _sync_error('Postgres sync', e) from None
    finally:
        # Closing also drops the cursor and rolls back anything uncommitted
        if conn is not None:
            _close('Postgres', conn.close, psycopg2.Error)

    print(f"Synced {len(segments)} segments to CRM")

    return {'segments_synced': len(segments)}


def sync_recommendations_to_redis(**context):
    """Sync recommendation scores to Redis for real-time lookup."""
    import redis
    from redis.backoff import NoBackoff
    from redis.retry import Retry

    redis_host = os.getenv('REDIS_HOST', 'redis')
    redis_port = int(os.getenv('REDIS_PORT', '6379'))

    recommendations = _read_warehouse("""
            SELECT
                user_id,
                recommended_destination,
                recommendation_score,
                rank
            FROM main_marketing.mart_recommendations
            WHERE recommendation_score > 0.5
              AND rank <= 10
            ORDER BY user_id, rank
        """)

    print(f"Extracted {len(recommendations)} recommendation records")

    if not recommendations:
        return {'users_updated': 0}

    redis_client = redis.Redis(
        host=redis_host,
        port=redis_port,
        decode_responses=True,
        socket_connect_timeout=10,  # seconds, per resolved address
        socket_timeout=60,  # seconds, per socket read or write
        # Newer redis-py versions resend a command after a timeout or lost
        # connection (8.2.0: up to 10 times). Send it once; Airflow retries the task.
        retry=Retry(NoBackoff(), 0),
    )

    try:
        redis_client.ping()

        # Group recommendations by user
        users_data = {}
        for row in recommendations:
            user_id, destination, score, rank = row
            if user_id not in users_data:
                users_data[user_id] = {}
            users_data[user_id][destination] = float(score)

        # Write to Redis using pipeline for efficiency
        pipe = redis_client.pipeline()

        for user_id, destinations in users_data.items():
            key = f"searchflow:reco:{user_id}"
            pipe.delete(key)
            if destinations:
                pipe.hset(key, mapping=destinations)
                pipe.expire(key, 60 * 60 * 24 * 7)  # 7 day TTL

        pipe.execute()

        # Store sync timestamp
        redis_client.set(
            'searchflow:reco:last_sync',
            datetime.utcnow().isoformat()
        )
    except redis.RedisError as e:
        e.args = ()
        raise _sync_error('Redis sync', e) from None
    finally:
        _close('Redis', redis_client.connection_pool.disconnect, redis.RedisError)

    print(f"Synced recommendations for {len(users_data)} users")

    return {'users_updated': len(users_data)}


def log_reverse_etl_metrics(**context):
    """Log reverse-ETL sync metrics."""
    ti = context['task_instance']

    segments_result = ti.xcom_pull(task_ids='sync_user_segments') or {}
    reco_result = ti.xcom_pull(task_ids='sync_recommendations') or {}

    print(f"""
    ========================================
    Reverse-ETL Complete
    ========================================
    User Segments Synced: {segments_result.get('segments_synced', 0):,}
    Users with Recos:     {reco_result.get('users_updated', 0):,}
    ========================================
    """)


with DAG(
    'searchflow_reverse_etl',
    default_args=default_args,
    description='Sync marts to operational systems',
    schedule_interval='0 */6 * * *',  # Every 6 hours
    start_date=datetime(2024, 1, 1),
    catchup=False,
    tags=['reverse-etl', 'searchflow'],
    max_active_runs=1,
) as dag:

    start = EmptyOperator(task_id='start')

    sync_segments = PythonOperator(
        task_id='sync_user_segments',
        python_callable=sync_user_segments,
    )

    sync_recos = PythonOperator(
        task_id='sync_recommendations',
        python_callable=sync_recommendations_to_redis,
    )

    log_metrics = PythonOperator(
        task_id='log_metrics',
        python_callable=log_reverse_etl_metrics,
    )

    end = EmptyOperator(task_id='end')

    # Syncs run in parallel, then log metrics
    start >> [sync_segments, sync_recos] >> log_metrics >> end
