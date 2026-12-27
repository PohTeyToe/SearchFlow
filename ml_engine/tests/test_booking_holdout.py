"""Demonstrate why splitting booking rows at random leaks identical inputs."""

import pandas as pd
from sklearn.model_selection import train_test_split
from src.models import churn


def test_grouped_holdout_prevents_the_overlap_present_in_a_row_split():
    names = churn.ChurnPredictor.FEATURE_NAMES
    assert len(names) == 14
    rows = pd.DataFrame([
        {**dict.fromkeys(names, 0), "guests_total": guests, "lead_time": i // 2,
         "adr": i % 2, "is_canceled": label}
        for i in range(50) for guests in [0, 1] for label in [0, 1]
    ])

    def vectors(data):
        return set(data[names].itertuples(index=False, name=None))

    valid = rows[rows.guests_total > 0]
    left, right = train_test_split(valid, test_size=0.2, random_state=42)
    assert vectors(left) & vectors(right)

    train, test, y_train, y_test = churn.split_bookings(rows)
    assert list(train) == list(test) == names
    assert not vectors(train) & vectors(test)
    assert vectors(train) | vectors(test) == vectors(valid)
    assert len(train) == 80 and len(test) == 20
    for features, labels in [(train, y_train), (test, y_test)]:
        assert features.guests_total.eq(1).all()
        assert labels.equals(rows.loc[features.index, "is_canceled"])
    assert vectors(churn.split_bookings(rows.iloc[::-1])[1]) == vectors(test)


def test_rate_input_excludes_zero_guest_bookings(tmp_path):
    from src.training.train_churn import load_hotel_bookings

    pd.DataFrame([
        {"adults": guests, "children": None, "babies": 0, "agent": None, "company": None,
         "is_canceled": canceled}
        for guests, canceled in [(0, 1), (1, 1), (2, 0)]
    ]).to_csv(tmp_path / "hotel_bookings.csv", index=False)
    assert load_hotel_bookings(str(tmp_path)).is_canceled.mean() == 0.5
