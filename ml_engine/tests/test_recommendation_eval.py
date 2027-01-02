"""Synthetic interactions for ranking evaluation and serving."""

from math import log2

import pandas as pd
from src.models.recommendation import HybridRecommender
from src.training import train_recommender as trainer


def ratings() -> pd.DataFrame:
    return pd.DataFrame(
        [(user, item, score) for user in ("x", "y", "z")
         for item, score in [("A", 1), ("A", 5), ("B", 3), ("C", 1)]]
        + [("one", "A", 5), ("lonely", "D", 1)],
        columns=["user_id", "item_id", "rating"],
    )


def test_holdout_hides_pairs_not_entire_users():
    train, test = trainer.split_interactions(ratings())
    assert len(test) > 0
    assert test.user_id.is_unique
    assert set(test.user_id) <= {"x", "y", "z"}
    assert set(test.user_id) <= set(train.user_id)
    assert set(test.item_id) <= set(train.item_id)
    assert test.rating.ge(3).all()
    assert train.merge(test, on=["user_id", "item_id"]).empty
    assert len(train) + len(test) == 11
    assert pd.concat([train, test]).query("item_id == 'A'").rating.eq(5).all()
    again = trainer.split_interactions(ratings().iloc[::-1])
    for first, second in zip((train, test), again, strict=True):
        pd.testing.assert_frame_equal(first, second)


def test_ranking_does_not_repeat_training_items():
    data = ratings()
    features = trainer.generate_item_features(["A", "B", "C", "D"])
    model = HybridRecommender(n_factors=2)
    model.fit(data, features, [c for c in features if c != "item_id"])
    items = [r["item_id"] for r in model.predict("x").recommendations]
    assert items == ["D"]


def test_only_chosen_items_are_recommended_and_searches_still_count(monkeypatch, tmp_path):
    from unittest.mock import MagicMock

    # More phrases than places, so they would crowd the cities out of the list.
    cities = ["Paris", "Tokyo", "Miami"]
    phrases = [f"{kind} {city}" for city in cities for kind in
               ("flights to", "hotels in", "cheap", "car rental", "weekend in", "visit", "stay in", "trip to", "deals")]
    pairs = pd.DataFrame(
        [(f"u{i}", phrase, 1.0) for i in range(3) for phrase in phrases]
        + [(f"u{i}", city, 3.0) for i in range(3) for city in cities]
        + [("searcher", "flights to Tokyo", 1.0), ("searcher", "hotels in Tokyo", 1.0)],
        columns=["user_id", "item_id", "rating"],
    )
    monkeypatch.setattr(trainer, "mlflow", MagicMock())
    monkeypatch.setattr(trainer, "load_training_data", lambda *args: (pairs, "warehouse"))
    model, _ = trainer.train_recommender(model_path=str(tmp_path / "models" / "recommendation"))
    for top_n in (1, 10):
        items = [r["item_id"] for r in model.predict("searcher", top_n).recommendations]
        assert set(items) <= set(cities)
        assert len(items) == min(top_n, len(cities))
        assert items[0] == "Tokyo"


def test_models_saved_before_the_setting_still_predict():
    data = ratings()
    features = trainer.generate_item_features(["A", "B", "C", "D"])
    model = HybridRecommender(n_factors=2).fit(data, features, [c for c in features if c != "item_id"])
    del model.recommendable  # as unpickled from an older file
    assert [r["item_id"] for r in model.predict("x").recommendations] == ["D"]


def test_content_comes_from_item_text_and_is_order_independent():
    names = ["Paris", "Paris hotels", "Tokyo"]
    features = trainer.generate_item_features(names).set_index("item_id")
    reversed_features = trainer.generate_item_features(names[::-1]).set_index("item_id")
    pd.testing.assert_frame_equal(features, reversed_features.loc[names])
    scores = features @ features.loc["Paris"]
    assert scores["Paris hotels"] > scores["Tokyo"]


def test_metrics_distinguish_no_examples_from_zero_hits():
    from unittest.mock import Mock

    model = Mock()
    model.predict.return_value.recommendations = [{"item_id": "A"}, {"item_id": "B"}]
    empty = ratings().iloc[:0]
    assert trainer.evaluate_ranking(model, empty) == {}
    assert trainer.evaluate_ranking(model, ratings().iloc[[0]]) == {
        "precision_at_10": 0.1, "recall_at_10": 1.0, "ndcg_at_10": 1.0
    }
    assert trainer.evaluate_ranking(model, ratings().iloc[[-1]]) == {
        "precision_at_10": 0.0, "recall_at_10": 0.0, "ndcg_at_10": 0.0
    }


def test_popularity_baseline_excludes_seen_items_and_holdout_labels():
    pairs = pd.DataFrame([
        ("x", "known", 3), ("y", "known", 5), ("z", "known", 3),
        ("y", "B", 3), ("z", "B", 1), ("z", "B", 1),
        ("z", "A", 5), ("u", "A", 1), ("v", "C", 3),
    ], columns=["user_id", "item_id", "rating"])
    # The most popular item is already seen. B repeats one user, so A and B tie and A ranks first.
    held = pd.DataFrame([("x", "B", 3)], columns=pairs.columns)
    baseline = trainer.popularity_baseline(pairs, held)
    assert baseline["popular_recall_at_10"] == 1
    assert baseline["popular_ndcg_at_10"] == 1 / log2(3)
    assert trainer.popularity_baseline(pairs, held.iloc[:0]) == {}


def test_training_logs_and_saves_both_results_before_refitting(monkeypatch, tmp_path):
    import json
    from unittest.mock import MagicMock

    tracker = MagicMock()
    monkeypatch.setattr(trainer, "mlflow", tracker)
    monkeypatch.setattr(trainer, "load_training_data", lambda *args: (ratings(), "synthetic"))
    model, _ = trainer.train_recommender(model_path=str(tmp_path / "models" / "recommendation"))
    results = json.loads((tmp_path / "training_results/recommender_results.json").read_text())
    logged = tracker.log_metrics.call_args.args[0]
    for prefix in ("", "popular_"):
        for metric in ("recall_at_10", "precision_at_10", "ndcg_at_10"):
            assert logged[prefix + metric] == results[prefix + metric]
    assert set(model.user_history["x"]) == {"A", "B", "C"}
