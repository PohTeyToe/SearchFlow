"""
SearchFlow Model Training DAG

Orchestrates weekly retraining of all ML models (churn, sentiment,
recommendation) with MLflow experiment tracking. Training runs in the
ml-engine container, which restarts to serve the new models: once after churn
and sentiment, and again after the recommender.

Schedule: Weekly on Sundays at midnight (0 0 * * 0), once switched on. The DAG
starts paused on a new installation because it replaces the current models,
including models trained by hand.
"""

from datetime import datetime, timedelta

from airflow.operators.python import PythonOperator
from ml_engine_exec import restart_ml_engine, run_in_ml_engine

from airflow import DAG

default_args = {
    "owner": "searchflow",
    "depends_on_past": False,
    "email_on_failure": False,
    "email_on_retry": False,
    "retries": 2,
    "retry_delay": timedelta(minutes=5),
    "sla": timedelta(minutes=30),
}


with DAG(
    dag_id="searchflow_training",
    default_args=default_args,
    description="Weekly ML model retraining. Starts paused: it replaces the current models",
    schedule_interval="0 0 * * 0",
    start_date=datetime(2024, 1, 1),
    catchup=False,
    is_paused_upon_creation=True,
    max_active_runs=1,
    tags=["training", "mlflow", "searchflow"],
) as dag:

    train_churn = PythonOperator(
        task_id="train_churn",
        python_callable=run_in_ml_engine,
        op_args=[
            "src.training.train_churn",
            "--data-dir", "/data/raw",
            "--model-path", "/app/models/churn",
        ],
    )

    train_sentiment = PythonOperator(
        task_id="train_sentiment",
        python_callable=run_in_ml_engine,
        op_args=[
            "src.training.train_sentiment",
            "--data-dir", "/data/raw",
            "--model-path", "/app/models/sentiment",
        ],
    )

    # Before the recommender, so that these two are served even if it fails
    serve_churn_and_sentiment = PythonOperator(
        task_id="serve_churn_and_sentiment",
        python_callable=restart_ml_engine,
    )

    # Fails, and is retried, if the warehouse is locked or unreadable. Do not
    # pass --data-dir /data/raw here: with the Booking.com download present,
    # the model's dense user x city table needs tens of GB of memory.
    train_recommender = PythonOperator(
        task_id="train_recommender",
        python_callable=run_in_ml_engine,
        op_args=[
            "src.training.train_recommender",
            "--duckdb-path", "/data/searchflow.duckdb",
            "--model-path", "/app/models/recommendation",
        ],
        # Ingestion locks the warehouse every 5 minutes, so do not retry in step with it
        retry_delay=timedelta(minutes=7),
    )

    serve_new_models = PythonOperator(
        task_id="serve_new_models",
        python_callable=restart_ml_engine,
    )

    train_churn >> train_sentiment >> serve_churn_and_sentiment >> train_recommender >> serve_new_models
