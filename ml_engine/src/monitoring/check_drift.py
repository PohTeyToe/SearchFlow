"""
Check the hotel bookings for drift and publish the result.

The daily monitoring DAG runs this in the ml-engine container. The API serves
the two files it writes at /monitor/drift and /monitor/drift/report.
"""

import json
import logging
import os

import pandas as pd

from src.models.churn import engineer_features
from src.monitoring.drift import DriftDetector


def check_drift(data_path: str, report_dir: str) -> dict:
    """Compare the most recent 20% of bookings against the rest."""
    # Load reference data
    raw = pd.read_csv(data_path)
    raw["children"] = raw["children"].fillna(0)
    total_guests = raw["adults"] + raw["children"] + raw["babies"]
    raw = raw[total_guests > 0].reset_index(drop=True)

    # Use most recent 20% as "current" (sorted by date proxy)
    raw_sorted = raw.sort_values(
        ["arrival_date_year", "arrival_date_week_number"]
    ).reset_index(drop=True)
    split = int(len(raw_sorted) * 0.8)
    ref_raw = raw_sorted.iloc[:split]
    cur_raw = raw_sorted.iloc[split:]

    ref_features = engineer_features(ref_raw).drop(columns=["is_canceled"])
    cur_features = engineer_features(cur_raw).drop(columns=["is_canceled"])

    detector = DriftDetector(share_threshold=0.3)
    os.makedirs(report_dir, exist_ok=True)
    report_path = os.path.join(report_dir, "latest_drift_report.html")

    result = detector.check(
        ref_features, cur_features,
        save_report=True, report_path=report_path,
    )

    # Save result JSON for API endpoint
    result_dict = result.to_dict()
    result_path = os.path.join(report_dir, "latest_result.json")
    with open(result_path, "w") as f:
        json.dump(result_dict, f, indent=2)

    # Log to MLflow
    try:
        detector.log_to_mlflow(result, report_path=report_path)
    except Exception as e:
        logging.getLogger(__name__).warning("MLflow logging failed: %s", e)

    return result_dict


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser()
    parser.add_argument("--data-path", default="/data/raw/hotel_bookings.csv")
    parser.add_argument("--report-dir", default="/data/reports/drift")
    args = parser.parse_args()

    drift = check_drift(args.data_path, args.report_dir)
    print(f"Drift detected: {drift['drift_detected']} (score {drift['drift_score']:.2f})")
