"""Tests for training data loaders and evaluation metrics."""

import sys
from pathlib import Path

import duckdb
import pytest

sys.path.insert(0, str(Path(__file__).parent.parent))

from src.evaluation.metrics import ndcg_at_k
from src.training.train_recommender import load_booking_com_trips, load_interaction_data
from src.training.train_sentiment import load_reviews

# ------------------------------------------------------------------
# load_reviews tests
# ------------------------------------------------------------------


class TestLoadReviews:
    def test_loads_csv_with_text_and_rating(self, tmp_path):
        csv_path = tmp_path / "reviews.csv"
        csv_path.write_text(
            "text,rating\n"
            "Great hotel,5\n"
            "Terrible stay,1\n"
            "It was okay,3\n"
        )
        df = load_reviews(str(tmp_path))
        assert df is not None
        assert "text" in df.columns
        assert "sentiment" in df.columns
        assert df.loc[df["text"] == "Great hotel", "sentiment"].iloc[0] == "positive"
        assert df.loc[df["text"] == "Terrible stay", "sentiment"].iloc[0] == "negative"
        assert df.loc[df["text"] == "It was okay", "sentiment"].iloc[0] == "neutral"

    def test_loads_csv_with_text_and_sentiment(self, tmp_path):
        csv_path = tmp_path / "reviews.csv"
        csv_path.write_text(
            "text,sentiment\n"
            "Loved it,positive\n"
            "Hated it,negative\n"
        )
        df = load_reviews(str(tmp_path))
        assert df is not None
        assert len(df) == 2
        assert set(df["sentiment"].unique()) == {"positive", "negative"}

    def test_star_rating_boundaries(self, tmp_path):
        csv_path = tmp_path / "reviews.csv"
        csv_path.write_text("text,rating\nr1,1\nr2,2\nr3,3\nr4,4\nr5,5\n")
        df = load_reviews(str(tmp_path))
        sentiments = dict(zip(df["text"], df["sentiment"]))
        assert sentiments["r1"] == "negative"
        assert sentiments["r2"] == "negative"
        assert sentiments["r3"] == "neutral"
        assert sentiments["r4"] == "positive"
        assert sentiments["r5"] == "positive"

    def test_returns_none_when_no_csv(self, tmp_path):
        result = load_reviews(str(tmp_path))
        assert result is None

    def test_skips_csv_without_text_column(self, tmp_path):
        csv_path = tmp_path / "other.csv"
        csv_path.write_text("name,value\nfoo,1\nbar,2\n")
        result = load_reviews(str(tmp_path))
        assert result is None


# ------------------------------------------------------------------
# load_booking_com_trips tests
# ------------------------------------------------------------------


class TestLoadBookingComTrips:
    def test_loads_simple_trips_csv(self, tmp_path):
        csv_path = tmp_path / "trips.csv"
        csv_path.write_text(
            "user_id,city_id,checkin,checkout\n"
            "u1,c1,2024-01-01,2024-01-03\n"
            "u1,c2,2024-01-05,2024-01-07\n"
            "u2,c1,2024-02-01,2024-02-03\n"
        )
        interactions = load_booking_com_trips(str(tmp_path))
        assert interactions is not None
        assert "user_id" in interactions.columns
        assert "item_id" in interactions.columns
        assert len(interactions) == 3

    def test_returns_none_when_no_data(self, tmp_path):
        result = load_booking_com_trips(str(tmp_path))
        assert result is None


# ------------------------------------------------------------------
# load_interaction_data tests
# ------------------------------------------------------------------


class TestLoadInteractionData:
    """Only the loading step. No model is trained."""

    def _warehouse(self, tmp_path, search_column):
        path = str(tmp_path / "warehouse.duckdb")
        with duckdb.connect(path) as conn:
            conn.execute("CREATE SCHEMA main_staging")
            conn.execute("CREATE SCHEMA main_intermediate")
            conn.execute("""
                CREATE TABLE main_intermediate.int_user_journeys AS
                SELECT 'ada' AS user_id, 'click' AS click_event_id, 'Rome' AS result_destination
            """)
            conn.execute(
                f"CREATE TABLE main_staging.stg_search_events AS "
                f"SELECT 'ada' AS user_id, 'hotels in rome' AS {search_column} "
                f"FROM range(3)"  # a repeated search counts once
            )
            conn.execute(
                "CREATE TABLE main_staging.stg_click_events AS "
                "SELECT 'ada' AS user_id, 'Rome' AS result_destination"
            )
        return path

    def test_reads_the_staging_models(self, tmp_path):
        staging = Path(__file__).parents[2] / "dbt_transform/models/staging/stg_search_events.sql"
        assert " AS search_query," in staging.read_text()

        df = load_interaction_data(self._warehouse(tmp_path, "search_query"))

        rows = sorted(df.itertuples(index=False, name=None))
        assert rows == [("ada", "Rome", 3.0), ("ada", "hotels in rome", 1.0)]

    def test_failed_query_is_not_passed_off_as_warehouse_data(self, tmp_path):
        with pytest.raises(duckdb.Error):
            load_interaction_data(self._warehouse(tmp_path, "renamed"))


# ------------------------------------------------------------------
# NDCG@K tests
# ------------------------------------------------------------------


class TestNDCG:
    def test_perfect_ranking(self):
        relevant = ["a", "b", "c"]
        recommended = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"]
        score = ndcg_at_k(recommended, relevant, k=10)
        assert score == 1.0

    def test_empty_recommendations(self):
        score = ndcg_at_k([], ["a", "b"], k=10)
        assert score == 0.0

    def test_no_relevant_items_in_recommendations(self):
        score = ndcg_at_k(["d", "e", "f"], ["a", "b", "c"], k=10)
        assert score == 0.0

    def test_partial_match(self):
        score = ndcg_at_k(["a", "d", "e"], ["a", "b", "c"], k=10)
        assert 0.0 < score < 1.0
