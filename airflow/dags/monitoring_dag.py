"""
Airflow DAG for automated ML model drift monitoring.

Runs daily drift checks against the hotel bookings reference data,
evaluates whether drift exceeds thresholds, and conditionally triggers
model retraining via the searchflow_training DAG. While that DAG is paused,
nothing is requested and the retrain_paused task says so.
"""

import json
import logging
import os
from datetime import datetime, timedelta

from airflow.models import DagModel
from airflow.operators.empty import EmptyOperator
from airflow.operators.python import BranchPythonOperator, PythonOperator
from airflow.operators.trigger_dagrun import TriggerDagRunOperator
from ml_engine_exec import run_in_ml_engine

from airflow import DAG

default_args = {
    "owner": "ml-team",
    "retries": 1,
    "retry_delay": timedelta(minutes=5),
    "sla": timedelta(minutes=20),
}

DATA_PATH = os.getenv("HOTEL_DATA_PATH", "/data/raw/hotel_bookings.csv")
# Under /data so Airflow can read the result and the API can serve it
REPORT_DIR = os.getenv("DRIFT_REPORT_DIR", "/data/reports/drift")
TRAINING_DAG = "searchflow_training"


def _check_drift(**context):
    """Run the drift check in the ml-engine container and pass on its result."""
    run_in_ml_engine(
        "src.monitoring.check_drift",
        "--data-path", DATA_PATH,
        "--report-dir", REPORT_DIR,
    )
    with open(os.path.join(REPORT_DIR, "latest_result.json")) as f:
        context["ti"].xcom_push(key="drift_result", value=json.load(f))


def _evaluate_drift(**context):
    """Decide whether to trigger retraining based on drift results."""
    result = context["ti"].xcom_pull(task_ids="check_drift", key="drift_result")
    if result and result.get("drift_detected") and result.get("drift_score", 0) > 0.3:
        training = DagModel.get_dagmodel(TRAINING_DAG)
        # Airflow would accept the request and leave it queued until the DAG is unpaused
        if training and training.is_paused:
            return "retrain_paused"
        return "trigger_retrain"
    return "skip_retrain"


def _report_paused():
    """Tell the user that drift was found but nothing will be retrained."""
    logging.getLogger(__name__).warning(
        "Drift is above the threshold, but %s is paused, so no retraining was requested. "
        "Switch that DAG on in Airflow to retrain. It replaces the current models.",
        TRAINING_DAG,
    )


with DAG(
    dag_id="searchflow_model_monitoring",
    default_args=default_args,
    description="Daily ML model drift monitoring with conditional retraining",
    schedule="0 6 * * *",
    start_date=datetime(2024, 1, 1),
    catchup=False,
    tags=["monitoring", "ml"],
) as dag:

    check_drift = PythonOperator(
        task_id="check_drift",
        python_callable=_check_drift,
    )

    evaluate_drift = BranchPythonOperator(
        task_id="evaluate_drift",
        python_callable=_evaluate_drift,
    )

    trigger_retrain = TriggerDagRunOperator(
        task_id="trigger_retrain",
        trigger_dag_id=TRAINING_DAG,
        conf={"trigger_reason": "drift_detected"},
        trigger_rule="none_failed",
    )

    retrain_paused = PythonOperator(
        task_id="retrain_paused",
        python_callable=_report_paused,
    )

    skip_retrain = EmptyOperator(
        task_id="skip_retrain",
    )

    check_drift >> evaluate_drift >> [trigger_retrain, retrain_paused, skip_retrain]
