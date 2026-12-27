"""Rebuild the export and produce independent native predictions for the dashboard tests."""

import argparse
import json
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np
import pandas as pd
import xgboost as xgb

from ml_engine.src.models import churn
from scripts.export_browser import OUTPUT, export, raw_inputs


def cases(predictor, raw, test):
    """Cover the actual rows, plausible edits and cases impossible to enter via sliders."""
    original = raw.loc[test.index]
    edits = pd.DataFrame([
        {**original.iloc[0].to_dict(), **changes}
        for changes in [
            {"lead_time": 0, "booking_changes": 2, "adr": 120.01},
            {"stays_in_week_nights": 0, "stays_in_weekend_nights": 0},
            {"stays_in_week_nights": 1, "stays_in_weekend_nights": 2, "children": None},
            {"deposit_type": "Non Refund", "market_segment": "Groups", "customer_type": "Contract"},
            {"deposit_type": "Refundable", "previous_cancellations": 4, "total_of_special_requests": 5},
            {"deposit_type": None, "market_segment": None, "customer_type": None},
            {"deposit_type": "unknown", "market_segment": "__proto__", "customer_type": "constructor"},
            {"adr": None},
        ]
    ])
    x = pd.concat([test, churn.engineer_features(edits)[list(test)]])
    scaled = predictor.scaler.transform(x).astype(np.float32)
    inputs = raw_inputs(pd.concat([original, edits]))
    names = [f"line {idx + 2}" for idx in test.index] + [f"edit {i}" for i in range(len(edits))]

    # Use an actual root so these comparisons always run, even when another
    # split on the same feature occurs deeper in the tree.
    edge = []
    model = json.loads(predictor.model.get_booster().save_raw(raw_format="json"))
    trees = model["learner"]["gradient_booster"]["model"]["trees"]
    for i, tree in enumerate(trees):
        if tree["left_children"][0] < 0:
            continue
        col = tree["split_indices"][0]
        cut = np.float32(tree["split_conditions"][0])
        for label, value in [
            ("below", np.nextafter(cut, np.float32(-np.inf))),
            ("at", cut),
            ("above", np.nextafter(cut, np.float32(np.inf))),
        ]:
            row = scaled[0].copy()
            row[col] = value
            edge.append(row)
            names.append(f"tree {i} {label} root")
    for col, name in enumerate(test):
        row = scaled[0].copy()
        row[col] = np.nan
        edge.append(row)
        names.append(f"missing {name}")
    edge.append(np.full_like(scaled[0], np.nan))
    names.append("all missing")
    return names, inputs, np.vstack([scaled, edge])


def reference(predictor, raw, test, path, sample):
    names, inputs, scaled = cases(predictor, raw, test)
    data = xgb.DMatrix(scaled)
    booster = predictor.model.get_booster()
    leaves = booster.predict(data, pred_leaf=True).astype(int)
    margin = booster.predict(data, output_margin=True)
    chance = booster.predict(data)
    contributions = booster.predict(data, pred_contribs=True, approx_contribs=False)
    print(f"Checking {len(test)} held-out bookings plus {len(names) - len(test)} probes")
    print(f"Native SHAP base {contributions[0, -1]:.12g}")
    with path.open("w") as full, sample.open("w") as fast:
        for i, name in enumerate(names):
            row = {
                "name": name,
                "raw": inputs[i] if i < len(inputs) else None,
                "scaled": [None if np.isnan(v) else float(v) for v in scaled[i]],
                "leaves": leaves[i].tolist(),
                "margin": float(margin[i]), "chance": float(chance[i]),
                "contributions": contributions[i, :-1].tolist(), "bias": float(contributions[i, -1]),
            }
            line = json.dumps(row, separators=(",", ":"), allow_nan=False) + "\n"
            full.write(line)
            if name in {"line 25334", "line 69723", "line 1149", "line 1260", "line 27468", "line 4784",
                        "all missing", "tree 0 at root", "tree 0 below root", "tree 0 above root"} or name.startswith("edit"):
                fast.write(line)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("reference", type=Path)
    parser.add_argument("--update", action="store_true", help="Replace the committed fast test sample")
    args = parser.parse_args()
    with TemporaryDirectory() as tmp:
        out = Path(tmp)
        predictor, raw, test = export(out)
        for path in out.iterdir():
            if path.read_bytes() != (OUTPUT / path.name).read_bytes():
                raise ValueError(f"Stale browser export: {path.name}")
        sample = OUTPUT.parent / "reference.jsonl"
        reference(predictor, raw, test, args.reference, out / sample.name)
        if args.update:
            sample.write_bytes((out / sample.name).read_bytes())
        elif sample.read_bytes() != (out / sample.name).read_bytes():
            raise ValueError("Stale dashboard test sample")


if __name__ == "__main__":
    main()
