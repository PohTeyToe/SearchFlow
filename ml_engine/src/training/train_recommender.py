"""
Train the hybrid recommendation model.

Loads user interaction data from DuckDB or Booking.com trip sequences,
trains collaborative + content-based models, and evaluates precision@10 + NDCG@10.
"""

import json
import os
import sys
from collections.abc import Iterable
from itertools import islice
from pathlib import Path
from typing import Optional, Tuple

import mlflow
import mlflow.sklearn
import numpy as np
import pandas as pd
from sklearn.feature_extraction.text import TfidfVectorizer

# Add parent to path
sys.path.insert(0, str(Path(__file__).parent.parent.parent))

from src.evaluation.metrics import ndcg_at_k
from src.models.recommendation import HybridRecommender


def load_booking_com_trips(data_dir: str) -> Optional[pd.DataFrame]:
    """Load Booking.com MDT trip sequences and convert to interaction pairs.

    Looks for a train_set.csv in the Booking.com dataset clone directory.
    Returns DataFrame with user_id, item_id, rating columns, or None.
    """
    # Check for Booking.com dataset directory structure
    for candidate in [
        os.path.join(data_dir, "booking_com", "data", "train_set.csv"),
        os.path.join(data_dir, "booking_com", "train_set.csv"),
    ]:
        if os.path.exists(candidate):
            df = pd.read_csv(candidate)
            # Booking.com dataset has utrip_id, city_id columns
            if "utrip_id" in df.columns and "city_id" in df.columns:
                rows = []
                for utrip, group in df.groupby("utrip_id"):
                    user_id = str(utrip)
                    for city in group["city_id"].unique():
                        rows.append({
                            "user_id": user_id,
                            "item_id": str(city),
                            "rating": 3.0,  # implicit positive signal
                        })
                return pd.DataFrame(rows)

    # Also check for a simple trips.csv format
    trip_file = os.path.join(data_dir, "trips.csv")
    if os.path.exists(trip_file):
        df = pd.read_csv(trip_file)
        if {"user_id", "city_id"}.issubset(df.columns):
            rows = []
            for _, row in df.iterrows():
                rows.append({
                    "user_id": str(row["user_id"]),
                    "item_id": str(row["city_id"]),
                    "rating": 3.0,
                })
            return pd.DataFrame(rows)

    return None


def load_interaction_data(duckdb_path: str) -> pd.DataFrame:
    """Load user-item interactions from warehouse."""
    import duckdb

    conn = duckdb.connect(duckdb_path, read_only=True)

    # Get search and click events
    query = """
    SELECT user_id, item_id, MAX(rating) AS rating
    FROM (
        SELECT user_id, search_query AS item_id, 1.0 AS rating
        FROM main_staging.stg_search_events
        UNION ALL
        SELECT user_id, result_destination AS item_id, 3.0 AS rating
        FROM main_intermediate.int_user_journeys
        WHERE click_event_id IS NOT NULL
    )
    WHERE user_id IS NOT NULL AND NULLIF(TRIM(item_id), '') IS NOT NULL
    GROUP BY user_id, item_id
    ORDER BY user_id, item_id
    """

    try:
        return conn.execute(query).fetchdf()
    finally:
        conn.close()


def generate_synthetic_interactions(n_users: int = 5000, n_items: int = 50) -> pd.DataFrame:
    """Generate synthetic interaction data for training."""
    np.random.seed(42)

    users = [f"user_{i}" for i in range(n_users)]
    items = [
        "Miami", "Toronto", "NYC", "Los Angeles", "Las Vegas",
        "Cancun", "Vancouver", "Montreal", "Chicago", "Boston",
        "San Francisco", "Seattle", "Denver", "Orlando", "Hawaii",
        "Paris", "London", "Tokyo", "Barcelona", "Rome",
        "flights to Miami", "hotels in NYC", "cheap Vegas deals",
        "Toronto vacation", "LA beach hotels", "Cancun resorts",
        "family vacation Orlando", "ski Denver", "Boston weekend",
        "Chicago downtown", "Seattle coffee tour", "SF tech district"
    ] + [f"destination_{i}" for i in range(n_items - 32)]

    interactions = []
    for user in users:
        # Each user has 5-20 interactions
        n_interactions = np.random.randint(5, 21)
        user_items = np.random.choice(items, size=n_interactions, replace=False)

        for item in user_items:
            # Rating based on position preference simulation
            rating = np.random.choice([1, 2, 3, 4, 5], p=[0.1, 0.15, 0.25, 0.3, 0.2])
            interactions.append({
                'user_id': user,
                'item_id': item,
                'rating': float(rating)
            })

    return pd.DataFrame(interactions)


def load_training_data(
    duckdb_path: str, data_dir: str, synthetic: bool = False
) -> Tuple[pd.DataFrame, str]:
    """Return the interactions to train on and the name of their source.

    Made-up users are only used on request. A locked, unreadable or empty
    warehouse raises, so the current model stays in place.
    """
    if synthetic:
        return generate_synthetic_interactions(), "synthetic"

    booking_data = load_booking_com_trips(data_dir)
    if booking_data is not None:
        return booking_data, "booking_com"

    interactions_df = load_interaction_data(duckdb_path)
    if interactions_df.empty:
        raise ValueError(
            f"No searches or clicks by known users in {duckdb_path}. "
            "Run the pipeline first, or pass --synthetic to train on made-up users."
        )
    return interactions_df, "warehouse"


def generate_item_features(items: list[str]) -> pd.DataFrame:
    """Represent names and queries by the character sequences they share."""
    vectorizer = TfidfVectorizer(analyzer="char_wb", ngram_range=(2, 4), max_features=256)
    features = pd.DataFrame(vectorizer.fit_transform(items).toarray()).add_prefix("text_")
    features.insert(0, "item_id", items)
    return features


def positive_items(pairs: pd.DataFrame) -> set[str]:
    """Items that can be recommended. In the warehouse only clicks rate 3, which leaves search phrases out."""
    return set(pairs.loc[pairs.rating.ge(3), "item_id"])


def split_interactions(data: pd.DataFrame) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Hide one positive pair per sampled user, keeping both IDs in training."""
    pairs = data.groupby(["user_id", "item_id"], as_index=False, sort=True).rating.max()
    counts = pairs.item_id.value_counts().to_dict()
    has_history = pairs.groupby("user_id").item_id.transform("size") > 1
    candidates = pairs[has_history & pairs.rating.ge(3)].sample(frac=1, random_state=42)
    held_out = {}
    for row in candidates.itertuples():
        if row.user_id not in held_out and counts[row.item_id] > 1:
            held_out[row.user_id] = row.Index
            counts[row.item_id] -= 1
            if len(held_out) == 100:
                break
    mask = pairs.index.isin(list(held_out.values()))
    return pairs[~mask], pairs[mask]


def ranking_metrics(predictions: Iterable[tuple[str, list[str]]]) -> dict[str, float]:
    """With one held-out positive, recall at ten is the hit rate."""
    hits, gains = [], []
    for target, predicted in predictions:
        hits.append(target in predicted)
        gains.append(ndcg_at_k(predicted, [target], k=10))
    if not hits:
        return {}
    return {
        "precision_at_10": float(np.mean(hits)) / 10,
        "recall_at_10": float(np.mean(hits)),
        "ndcg_at_10": float(np.mean(gains)),
    }


def evaluate_ranking(model: HybridRecommender, test: pd.DataFrame) -> dict[str, float]:
    return ranking_metrics(
        (row.item_id, [item["item_id"] for item in model.predict(row.user_id, top_n=10).recommendations])
        for row in test.itertuples()
    )


def popularity_baseline(train: pd.DataFrame, test: pd.DataFrame) -> dict[str, float]:
    """Rank by distinct training users, breaking ties by item ID. Skip seen items."""
    counts = train.groupby("item_id", sort=True).user_id.nunique()
    ranked = counts.sort_values(ascending=False, kind="stable").index
    seen = train[train.user_id.isin(test.user_id)].groupby("user_id").item_id.agg(set)
    metrics = ranking_metrics(
        (row.item_id, list(islice((item for item in ranked if item not in seen[row.user_id]), 10)))
        for row in test.itertuples()
    )
    return {f"popular_{name}": value for name, value in metrics.items()}


def train_recommender(
    duckdb_path: str = "/data/searchflow.duckdb",
    model_path: str = "./models/recommendation",
    data_dir: str = "data/raw",
    synthetic: bool = False,
):
    """Train and save the recommendation model."""
    tracking_uri = os.environ.get("MLFLOW_TRACKING_URI", "http://localhost:5000")
    mlflow.set_tracking_uri(tracking_uri)
    mlflow.set_experiment("recommendations")
    mlflow.sklearn.autolog()

    print("=" * 50)
    print("Training Hybrid Recommendation Engine")
    print("=" * 50)

    print("\n[1/4] Loading interaction data...")
    interactions_df, data_source = load_training_data(duckdb_path, data_dir, synthetic)

    print(f"  Source: {data_source}")
    print(f"  Loaded {len(interactions_df):,} interactions")
    print(f"  Users: {interactions_df['user_id'].nunique():,}")
    print(f"  Items: {interactions_df['item_id'].nunique():,}")

    print("\n[2/4] Building item features...")
    train_df, test_df = split_interactions(interactions_df)
    items = sorted(train_df.item_id.unique())
    items_df = generate_item_features(items)
    feature_cols = list(items_df.columns[1:])
    if len(items) < 2:
        raise ValueError("At least two distinct items are needed for ranking")
    factors = min(50, max(1, min(len(items), train_df.user_id.nunique()) - 1))
    params = {
        "n_factors": factors,
        "collab_weight": 0.6,
        "content_weight": 0.4,
        "data_source": data_source,
        "n_users_train": int(train_df.user_id.nunique()),
        "n_users_test": len(test_df),
        "n_interactions": len(train_df) + len(test_df),
        "n_items": len(items),
        "evaluation": "leave_one_positive_out",
    }

    with mlflow.start_run():
        print("\n[3/4] Evaluating held-out items...")
        recommender = HybridRecommender(n_factors=factors)
        recommender.fit(train_df, items_df, feature_cols, positive_items(train_df))
        metrics = evaluate_ranking(recommender, test_df)
        metrics.update(popularity_baseline(train_df, test_df))
        mlflow.log_params(params)
        if metrics:
            mlflow.log_metrics(metrics)
            print(f"  Recall@10: {metrics['recall_at_10']:.2%} on {len(test_df)} users")
            print(f"  Most popular unseen items, same users: {metrics['popular_recall_at_10']:.2%}")
            # The saved model can use all the interactions after evaluation.
            all_pairs = pd.concat([train_df, test_df]).sort_index()
            recommender.fit(all_pairs, items_df, feature_cols, positive_items(all_pairs))
        else:
            print("  No eligible held-out pairs. Ranking metrics unavailable.")

        # Log model artifact
        try:
            mlflow.sklearn.log_model(recommender, "model")
        except Exception:
            pass

        print(f"\n[4/4] Saving model to {model_path}...")
        recommender.save(model_path)
        results_dir = os.path.join(os.path.dirname(model_path), "..", "training_results")
        os.makedirs(results_dir, exist_ok=True)
        results = {"model": "hybrid_cf_cb", **params, **metrics}
        with open(os.path.join(results_dir, "recommender_results.json"), "w") as f:
            json.dump(results, f, indent=2)

    return recommender, metrics.get("precision_at_10")


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser()
    parser.add_argument("--duckdb-path", default="/data/searchflow.duckdb")
    parser.add_argument("--model-path", default="./models/recommendation")
    parser.add_argument("--data-dir", default="data/raw")
    parser.add_argument("--synthetic", action="store_true", help="train on made-up users")
    args = parser.parse_args()

    train_recommender(args.duckdb_path, args.model_path, args.data_dir, args.synthetic)
