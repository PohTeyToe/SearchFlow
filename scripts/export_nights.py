"""Export the nights of the first page: real held-out bookings, put together into invented nights.

Run from the repo root with python -m scripts.export_nights [--model-path DIR] [--check].
"""

import argparse
import json
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np
import pandas as pd

from ml_engine.src.models import churn
from scripts.export_browser import DATA, MAPS, ROOT

OUTPUT = ROOT / "dashboard/src/components/hotel/data"
ROOMS = 100
NIGHTS = 20_000
LONGEST = 260
#: The night of the first two rounds comes with the page. The others follow.
FIRST = 3
COLUMNS = [
    "line", "risk", "came", "lead_time", "total_stay_nights", "weekend_nights", "adr", "is_repeated_guest",
    "previous_cancellations", "previous_bookings_not_canceled", "booking_changes", "total_of_special_requests",
    "days_in_waiting_list", "guests_total", *MAPS,
]


def pack(line, risk, canceled, row):
    """One booking in the order of COLUMNS. A choice becomes its place in the category map."""
    children = 0 if pd.isna(row.children) else row.children
    choices = [list(MAPS[name]).index(getattr(row, name)) for name in MAPS]
    return [
        int(line), round(float(risk), 3), int(1 - canceled), int(row.lead_time),
        int(row.stays_in_week_nights + row.stays_in_weekend_nights), int(row.stays_in_weekend_nights),
        round(float(row.adr), 2), int(row.is_repeated_guest), int(row.previous_cancellations),
        int(row.previous_bookings_not_canceled), int(row.booking_changes), int(row.total_of_special_requests),
        int(row.days_in_waiting_list), int(row.adults + children + row.babies), *choices,
    ]


class Nights:
    """20,000 nights of bookings drawn at random from the held-out set, in the order they are sold."""

    def __init__(self, risk, canceled):
        draw = np.random.default_rng(7).integers(0, len(risk), (NIGHTS, LONGEST))
        self.came = np.cumsum(1 - canceled[draw], axis=1)
        self.expected = np.cumsum(1 - risk[draw], axis=1)

    def measure(self, sold, rooms=ROOMS):
        """Average rooms left dark and bookings left outside, and in how many of the nights there was one outside.

        A booking needs one room, however many people it is for. The nights are counted, because a rounded share
        turns 2 in 20,000 into never.
        """
        came = self.came[np.arange(NIGHTS), sold - 1]
        outside = np.maximum(0, came - rooms)
        return [
            round(float(np.maximum(0, rooms - came).mean()), 2),
            round(float(outside.mean()), 2),
            int((outside > 0).sum()),
        ]

    def same_number(self, sold, rooms=ROOMS):
        return self.measure(np.full(NIGHTS, sold), rooms)

    def by_the_model(self, target):
        """Sell for as long as no more than this many bookings are expected to come."""
        sold = (self.expected <= target).sum(axis=1)
        return [round(float(sold.mean()), 1), *self.measure(sold)]


def write(path, obj):
    path.write_text(json.dumps(obj, separators=(",", ":"), allow_nan=False) + "\n", encoding="utf-8")


def export(out, model_path=None):
    raw = pd.read_csv(DATA)
    train, test, y, labels = churn.split_bookings(churn.engineer_features(raw))
    predictor = churn.ChurnPredictor.load(model_path) if model_path else churn.ChurnPredictor().fit(train, y)
    index = test.index.to_numpy()
    risk = predictor.predict_proba(test).astype(float)
    canceled = labels.to_numpy().astype(int)
    out.mkdir(parents=True, exist_ok=True)

    def packed(places):
        rows = raw.loc[index[places]].itertuples()
        return [pack(index[p] + 2, risk[p], canceled[p], row) for p, row in zip(places, rows, strict=True)]

    rng = np.random.default_rng(20261228)
    nights = [packed(rng.choice(len(risk), 220, replace=False)) for _ in range(30)]
    # A twin has the same risk and the other ending. Where a risk is nearly certain, the thirty nights hold none.
    rare = np.flatnonzero(((risk >= 0.8) & (canceled == 0)) | ((risk <= 0.02) & (canceled == 1)))
    write(out / "first-night.json", nights[FIRST])
    write(out / "nights.json", {"nights": [None if i == FIRST else n for i, n in enumerate(nights)], "rare": packed(rare)})

    many = Nights(risk, canceled)
    write(out / "averages.json", {
        "nights": NIGHTS, "rooms": ROOMS, "columns": COLUMNS, "first": FIRST,
        "came": round(float(1 - canceled.mean()), 4),
        "sameNumber": [many.same_number(sold) for sold in range(ROOMS, 2 * ROOMS + 1)],
        "model": {str(target): many.by_the_model(target) for target in range(90, 103)},
    })
    # The same nights in other houses. A small house swings more, so none of this can be scaled from 100 rooms.
    write(out / "houses.json", {
        str(rooms): [many.same_number(sold, rooms) for sold in range(rooms, 2 * rooms + 1)]
        for rooms in range(40, LONGEST // 2 + 1, 10)
    })


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model-path", type=Path, help="Directory created by ChurnPredictor.save")
    parser.add_argument("--out", type=Path, default=OUTPUT)
    parser.add_argument("--check", action="store_true", help="Fail if the committed files are not what this makes")
    args = parser.parse_args()
    if not args.check:
        return export(args.out, args.model_path)
    with TemporaryDirectory() as tmp:
        export(Path(tmp), args.model_path)
        for path in Path(tmp).iterdir():
            if path.read_bytes() != (OUTPUT / path.name).read_bytes():
                raise ValueError(f"Stale nights: {path.name}")
    print("The nights are what the data and the model make")


if __name__ == "__main__":
    main()
