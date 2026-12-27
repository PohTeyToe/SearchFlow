"""The benchmark must evaluate unseen inputs, even with conflicting labels."""

import pandas as pd

from src.models.churn import ChurnPredictor, split_bookings


def test_repeated_inputs_stay_together_across_reordered_runs():
    rows = pd.DataFrame([
        {**dict.fromkeys(ChurnPredictor.FEATURE_NAMES, 0), "guests_total": guests,
         "lead_time": i, "is_canceled": label}
        for i in range(50) for guests in [0, 1] for label in [0, 1]
    ])
    train, test, y_train, y_test = split_bookings(rows)
    assert list(train) == list(test) == ChurnPredictor.FEATURE_NAMES
    assert set(train.lead_time).isdisjoint(test.lead_time)
    assert len(train) == 80 and len(test) == 20
    for features, labels in [(train, y_train), (test, y_test)]:
        assert features.guests_total.eq(1).all()
        assert labels.equals(rows.loc[features.index, "is_canceled"])
    assert set(split_bookings(rows.iloc[::-1])[1].lead_time) == set(test.lead_time)
