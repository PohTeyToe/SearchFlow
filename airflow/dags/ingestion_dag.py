"""
SearchFlow Ingestion DAG

Ingests events from raw files to the DuckDB warehouse.
Runs every 5 minutes.
"""

from datetime import datetime, timedelta
from pathlib import Path

from airflow.operators.empty import EmptyOperator
from airflow.operators.python import PythonOperator

from airflow import DAG

default_args = {
    'owner': 'searchflow',
    'depends_on_past': False,
    'email_on_failure': False,
    'email_on_retry': False,
    'retries': 3,
    'retry_delay': timedelta(minutes=2),
    'sla': timedelta(minutes=5),
}


def ingest_events(event_type: str, **context):
    """
    Load events from JSONL files to raw tables.

    This function is idempotent - running it multiple times
    won't create duplicate records.
    """
    import os

    import duckdb

    duckdb_path = os.getenv('DUCKDB_PATH', '/data/searchflow.duckdb')
    source_dir = Path('/data/raw')
    source_file = source_dir / f'{event_type}_events.jsonl'

    # Connect to DuckDB
    conn = duckdb.connect(duckdb_path)

    try:
        # Ensure schema exists
        conn.execute("CREATE SCHEMA IF NOT EXISTS raw")

        # Ensure table exists
        conn.execute(f"""
            CREATE TABLE IF NOT EXISTS raw.{event_type}_events (
                event_id VARCHAR PRIMARY KEY,
                payload JSON,
                ingested_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                source_file VARCHAR,
                batch_id VARCHAR
            )
        """)

        # dbt needs a relation for every stream, even before its first file.
        rows_ingested = 0
        if source_file.exists() and source_file.stat().st_size:
            # Read and insert events
            batch_id = context['run_id']
            count_rows = f"SELECT COUNT(*) FROM raw.{event_type}_events"
            rows_before = conn.execute(count_rows).fetchone()[0]

            # Every run reads the whole file, so it must not cost a statement per line. As one statement it
            # also adds everything or nothing. Invalid lines come back as NULL. A last line that is still
            # being written is one of them, and the next run reads it complete. NOT IN drops stored events
            # early: without it, a run needs gigabytes of memory even when nothing is new.
            conn.execute(f"""
                INSERT OR IGNORE INTO raw.{event_type}_events
                (event_id, payload, source_file, batch_id)
                SELECT json->>'event_id', json, $file, $batch
                FROM read_ndjson_objects($file, ignore_errors=true)
                WHERE json_valid(json) AND TRIM(json->>'event_id') <> ''
                  AND (json->>'event_id') NOT IN (SELECT event_id FROM raw.{event_type}_events)
            """, {'file': str(source_file), 'batch': batch_id})

            # Only the table says how many events are new
            rows_ingested = conn.execute(count_rows).fetchone()[0] - rows_before
    finally:
        conn.close()

    print(f"Ingested {rows_ingested} new {event_type} events")

    # Push metrics to XCom for downstream tasks
    context['task_instance'].xcom_push(
        key=f'{event_type}_rows',
        value=rows_ingested
    )

    return {'rows_ingested': rows_ingested}


def log_ingestion_metrics(**context):
    """Log total ingestion metrics."""
    ti = context['task_instance']

    search_rows = ti.xcom_pull(key='search_rows', task_ids='ingest_search_events') or 0
    click_rows = ti.xcom_pull(key='click_rows', task_ids='ingest_click_events') or 0
    conversion_rows = ti.xcom_pull(key='conversion_rows', task_ids='ingest_conversion_events') or 0

    total = search_rows + click_rows + conversion_rows

    print(f"""
    ========================================
    Ingestion Complete
    ========================================
    Search events:     {search_rows:,}
    Click events:      {click_rows:,}
    Conversion events: {conversion_rows:,}
    ----------------------------------------
    Total:             {total:,}
    ========================================
    """)


with DAG(
    'searchflow_ingestion',
    default_args=default_args,
    description='Ingest events from sources to raw tables',
    schedule_interval='*/5 * * * *',  # Every 5 minutes
    start_date=datetime(2024, 1, 1),
    catchup=False,
    tags=['ingestion', 'searchflow'],
    max_active_runs=1,
) as dag:

    start = EmptyOperator(task_id='start')

    ingest_searches = PythonOperator(
        task_id='ingest_search_events',
        python_callable=ingest_events,
        op_kwargs={'event_type': 'search'},
    )

    ingest_clicks = PythonOperator(
        task_id='ingest_click_events',
        python_callable=ingest_events,
        op_kwargs={'event_type': 'click'},
    )

    ingest_conversions = PythonOperator(
        task_id='ingest_conversion_events',
        python_callable=ingest_events,
        op_kwargs={'event_type': 'conversion'},
    )

    log_metrics = PythonOperator(
        task_id='log_metrics',
        python_callable=log_ingestion_metrics,
    )

    end = EmptyOperator(task_id='end')

    # DAG structure: sequential ingestion (DuckDB single-writer limitation), then log metrics
    start >> ingest_searches >> ingest_clicks >> ingest_conversions >> log_metrics >> end
