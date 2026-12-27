"""Export the published cancellation benchmark or a saved ChurnPredictor.

Run from the repo root with python -m scripts.export_browser [--model-path DIR].
"""

import argparse
import gzip
import hashlib
import json
import struct
import sys
from importlib.metadata import version
from pathlib import Path

import numpy as np
import pandas as pd

from ml_engine.src.models import churn

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data/raw/hotel_bookings.csv"
OUTPUT = ROOT / "dashboard/src/model/data"
MAPS = {
    "deposit_type": churn.DEPOSIT_TYPE_MAP,
    "market_segment": churn.MARKET_SEGMENT_MAP,
    "customer_type": churn.CUSTOMER_TYPE_MAP,
}
RAW_COLUMNS = [
    "lead_time", "stays_in_week_nights", "stays_in_weekend_nights", "adr",
    "is_repeated_guest", "previous_cancellations", "previous_bookings_not_canceled",
    "booking_changes", "total_of_special_requests", "days_in_waiting_list",
    "adults", "children", "babies", *MAPS,
]


def digest(data):
    return hashlib.sha256(data).hexdigest()


def write(path, obj):
    path.write_text(json.dumps(obj, indent=2, allow_nan=False, ensure_ascii=False) + "\n", encoding="utf-8")


def forest(predictor, out):
    booster = predictor.model.get_booster()
    native = booster.save_raw(raw_format="json")
    learner = json.loads(native)["learner"]
    objective = learner["objective"]["name"]
    gradient = learner["gradient_booster"]
    if objective != "binary:logistic" or gradient["name"] != "gbtree":
        raise ValueError("Expected a binary logistic tree ensemble")
    if (predictor.feature_names != list(predictor.scaler.feature_names_in_)
            or predictor.feature_names != churn.ChurnPredictor.FEATURE_NAMES):
        raise ValueError("Unexpected feature order")

    # Keep original node indices for direct comparisons with pred_leaf. XGBoost's
    # split_conditions holds the already weighted leaf output on terminal nodes.
    nodes = bytearray()
    sizes = []
    for tree in gradient["model"]["trees"]:
        size = len(tree["left_children"])
        if size > 255 or any(tree["split_type"]):
            raise ValueError("Only small numerical trees are supported")
        sizes.append(size)
        for i, left in enumerate(tree["left_children"]):
            right = tree["right_children"][i]
            nodes.extend(struct.pack(
                "<BBBBff", tree["split_indices"][i], left if left >= 0 else 255,
                right if right >= 0 else 255, tree["default_left"][i],
                tree["split_conditions"][i], tree["sum_hessian"][i],
            ))

    # A fixed timestamp keeps the asset reproducible across runs.
    with (out / "trees.bin").open("wb") as file, gzip.GzipFile(filename="", fileobj=file, mode="wb", mtime=0) as stream:
        stream.write(nodes)
    probability = np.float32(json.loads(learner["learner_model_param"]["base_score"])[0])
    margin = -np.log(np.float32(1) / probability - np.float32(1))
    code = ["ml_engine/src/models/churn.py", "scripts/evaluate_model.py", "scripts/export_browser.py"]
    write(out / "manifest.json", {
        "format": 1, "objective": objective, "baseMargin": float(margin),
        "features": predictor.feature_names, "categories": MAPS,
        "mean": predictor.scaler.mean_.tolist(), "scale": predictor.scaler.scale_.tolist(),
        "treeSizes": sizes,
        "versions": {"python": f"{sys.version_info.major}.{sys.version_info.minor}", "predictor": predictor.MODEL_VERSION, **{
            package: version(package) for package in ("numpy", "pandas", "scikit-learn", "xgboost", "shap", "scipy")
        }},
        "sha256": {
            "data": digest(DATA.read_bytes()), "booster": digest(native), "nodes": digest(nodes),
            **{file: digest((ROOT / file).read_bytes()) for file in code},
        },
    })
    print(f"Native booster SHA-256 {digest(native)}, {len(sizes)} trees, {(out / 'trees.bin').stat().st_size} bytes")


def raw_inputs(raw):
    """Expose only the source columns needed to derive the 14 inputs."""
    return raw[RAW_COLUMNS].astype(object).where(raw[RAW_COLUMNS].notna(), None).to_dict("records")


def select_bookings(scores, labels):
    # Original 0-based data index plus two gives the physical line including the header.
    selected = [line - 2 for line in (25334, 69723, 1149, 1260)]
    assert set(selected) <= set(labels.index)
    selected.extend([int(scores[labels == 0].idxmax()), int(scores[labels == 1].idxmin())])
    rng = np.random.default_rng(42)
    # Fill the largest shortfalls in the joint distribution of score band and outcome.
    bands = np.minimum((scores * 10).astype(int), 9)
    target = round(40 * labels.mean())
    for outcome, n in [(1, target), (0, 40 - target)]:
        group = bands[labels == outcome]
        quota = group.value_counts(normalize=True).sort_index() * n
        quota -= group[group.index.isin(selected)].value_counts().reindex(quota.index, fill_value=0)
        while quota.sum() > 0.5:
            band = quota.idxmax()
            pool = group[(group == band) & ~group.index.isin(selected)]
            selected.append(int(rng.choice(pool.index)))
            quota[band] -= 1
    assert len(set(selected)) == 40
    return selected[:6] + rng.permutation(selected[6:]).tolist()


def counts(labels):
    return {"count": len(labels), "canceled": int(labels.sum())}


def examples_and_facts(predictor, raw, test, labels, out):
    metrics = predictor.evaluate(test, labels)
    print(metrics)
    scores = pd.Series(predictor.predict_proba(test).astype(float), index=test.index)
    selected = select_bookings(scores, labels)
    near, far, first, second = selected[:4]
    assert list(test.columns[test.loc[near] != test.loc[far]]) == ["lead_time"]
    assert test.loc[first].equals(test.loc[second]) and labels.at[first] != labels.at[second]
    rows = raw.loc[selected]
    write(out / "bookings.json", [
        {"line": i + 2, "hotel": raw.at[i, "hotel"], "canceled": bool(labels.at[i]), "raw": values}
        for i, values in zip(selected, raw_inputs(rows), strict=True)
    ])
    bands = np.minimum((scores * 10).astype(int), 9)
    calibration = []
    for i in range(10):
        band = scores[bands == i]
        calibration.append({
            "from": i / 10, "to": (i + 1) / 10, **counts(labels.loc[band.index]),
            "meanScore": float(band.mean()), "observed": float(labels.loc[band.index].mean()),
        })
    deposits = raw[raw.deposit_type == "Non Refund"]
    write(out / "facts.json", {
        "source": {
            "title": "Hotel booking demand datasets", "authors": "Nuno Antonio, Ana de Almeida and Luis Nunes (2019)",
            "url": "https://doi.org/10.1016/j.dib.2018.11.126",
            "csv": "https://github.com/rfordatascience/tidytuesday/tree/master/data/2020/2020-02-11",
            "license": "CC BY 4.0", "licenseUrl": "https://creativecommons.org/licenses/by/4.0/",
            "changes": "Selected rows and columns, combined nights and guests, calculated rates and model scores.",
        },
        "rawCount": len(raw), "heldOut": counts(labels), "sample": counts(labels.loc[selected]),
        "selection": (
            "Two comparison pairs and the largest errors in both directions, then a seeded sample "
            "to match the held-out mix of scores and outcomes. Rates use the entire held-out set."
        ),
        "auc": metrics.auc, "accuracy": metrics.accuracy, "calibration": calibration,
        "nonRefund": {
            "all": counts(deposits.is_canceled),
            "heldOut": counts(labels[labels.index.isin(deposits.index)]),
            "segments": {name: counts(group.is_canceled) for name, group in deposits.groupby("market_segment")},
            "note": (
                "The authors inferred this label from payments covering the full stay before arrival or cancellation. "
                "Most of these bookings came from groups or offline travel agents and tour operators. "
                "The records cannot tell us why guests canceled or what changing a deposit would do."
            ),
        },
    })


def export(out, model_path=None):
    raw = pd.read_csv(DATA)
    train, test, y, labels = churn.split_bookings(churn.engineer_features(raw))
    predictor = churn.ChurnPredictor.load(model_path) if model_path else churn.ChurnPredictor().fit(train, y)
    out.mkdir(parents=True, exist_ok=True)
    forest(predictor, out)
    examples_and_facts(predictor, raw, test, labels, out)
    return predictor, raw, test


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model-path", type=Path, help="Directory created by ChurnPredictor.save")
    parser.add_argument("--out", type=Path, default=OUTPUT)
    args = parser.parse_args()
    export(args.out, args.model_path)
