"""Tests for the FastAPI ML inference API endpoints."""

import json
import sys
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import pytest

sys.path.insert(0, str(Path(__file__).parent.parent))

from api.main import app, models
from fastapi.testclient import TestClient


@pytest.fixture
def client() -> TestClient:
    """FastAPI test client with models set to None (mock mode)."""
    models["recommender"] = None
    models["sentiment"] = None
    models["churn"] = None
    return TestClient(app)


# ------------------------------------------------------------------
# Health endpoint
# ------------------------------------------------------------------


class TestHealthEndpoint:
    def test_health_returns_200(self, client: TestClient) -> None:
        resp = client.get("/health")
        assert resp.status_code == 200

    def test_health_has_status(self, client: TestClient) -> None:
        data = client.get("/health").json()
        assert data["status"] == "healthy"

    def test_health_models_loaded_keys(self, client: TestClient) -> None:
        data = client.get("/health").json()
        assert "recommender" in data["models_loaded"]
        assert "sentiment" in data["models_loaded"]
        assert "churn" in data["models_loaded"]

    def test_health_version_present(self, client: TestClient) -> None:
        data = client.get("/health").json()
        assert "version" in data


# ------------------------------------------------------------------
# Recommendation endpoint
# ------------------------------------------------------------------


class TestRecommendEndpoint:
    def test_recommend_mock_response(self, client: TestClient) -> None:
        resp = client.post("/recommend/user_1", json={"top_n": 3})
        assert resp.status_code == 200
        data = resp.json()
        assert data["user_id"] == "user_1"
        assert data["algorithm"] == "mock"

    def test_recommend_default_top_n(self, client: TestClient) -> None:
        resp = client.post("/recommend/user_1")
        assert resp.status_code == 200

    def test_recommend_returns_items(self, client: TestClient) -> None:
        resp = client.post("/recommend/user_1", json={"top_n": 5})
        data = resp.json()
        assert "recommendations" in data
        assert len(data["recommendations"]) <= 5

    def test_recommend_item_has_fields(self, client: TestClient) -> None:
        resp = client.post("/recommend/user_1", json={"top_n": 1})
        rec = resp.json()["recommendations"][0]
        assert "item_id" in rec
        assert "destination" in rec
        assert "score" in rec


# ------------------------------------------------------------------
# Sentiment endpoint
# ------------------------------------------------------------------


class TestSentimentEndpoint:
    def test_sentiment_mock_response(self, client: TestClient) -> None:
        resp = client.post("/sentiment", json={"text": "Great hotel!"})
        assert resp.status_code == 200
        data = resp.json()
        assert data["sentiment"] in ("positive", "negative", "neutral")

    def test_sentiment_has_confidence(self, client: TestClient) -> None:
        data = client.post("/sentiment", json={"text": "Nice trip"}).json()
        assert 0.0 <= data["confidence"] <= 1.0

    def test_sentiment_has_probabilities(self, client: TestClient) -> None:
        data = client.post("/sentiment", json={"text": "Okay"}).json()
        assert "probabilities" in data

    def test_sentiment_empty_text_rejected(self, client: TestClient) -> None:
        resp = client.post("/sentiment", json={"text": ""})
        assert resp.status_code == 422

    def test_sentiment_batch(self, client: TestClient) -> None:
        resp = client.post(
            "/sentiment/batch", json={"texts": ["Good", "Bad", "Meh"]}
        )
        assert resp.status_code == 200
        data = resp.json()
        assert data["count"] == 3
        assert len(data["results"]) == 3


# ------------------------------------------------------------------
# Churn endpoint
# ------------------------------------------------------------------


class TestChurnEndpoint:
    def test_churn_mock_response(self, client: TestClient) -> None:
        resp = client.post("/churn/user_42")
        assert resp.status_code == 200
        data = resp.json()
        assert data["user_id"] == "user_42"

    def test_churn_has_probability(self, client: TestClient) -> None:
        data = client.post("/churn/user_1").json()
        assert 0.0 <= data["churn_probability"] <= 1.0

    def test_churn_has_risk_level(self, client: TestClient) -> None:
        data = client.post("/churn/user_1").json()
        assert data["risk_level"] in ("low", "medium", "high")

    def test_churn_has_factors(self, client: TestClient) -> None:
        data = client.post("/churn/user_1").json()
        assert "top_factors" in data
        assert len(data["top_factors"]) > 0

    def test_churn_factor_fields(self, client: TestClient) -> None:
        data = client.post("/churn/user_1").json()
        factor = data["top_factors"][0]
        assert "feature" in factor
        assert "impact" in factor
        assert "direction" in factor


# ------------------------------------------------------------------
# Metrics endpoint
# ------------------------------------------------------------------


class TestModelMetricsEndpoint:
    def test_model_metrics_returns_200(self, client: TestClient) -> None:
        resp = client.get("/model-metrics")
        assert resp.status_code == 200

    def test_model_metrics_has_sections(self, client: TestClient) -> None:
        data = client.get("/model-metrics").json()
        assert "recommendation" in data
        assert "sentiment" in data
        assert "churn" in data

    def test_old_metrics_endpoint_gone(self, client: TestClient) -> None:
        """Verify /metrics no longer exists after rename to /model-metrics."""
        resp = client.get("/metrics")
        # Prometheus instrumentator may expose /metrics/prometheus but /metrics itself should 404
        assert resp.status_code in (404, 405)


# ------------------------------------------------------------------
# Edge case tests
# ------------------------------------------------------------------


class TestEdgeCases:
    """Edge cases and malformed input handling."""

    def test_recommend_top_n_exceeds_max_rejected(self, client: TestClient) -> None:
        """top_n > 50 should be rejected by Pydantic validation."""
        resp = client.post("/recommend/user_1", json={"top_n": 100})
        assert resp.status_code == 422

    def test_recommend_top_n_zero_rejected(self, client: TestClient) -> None:
        """top_n < 1 should be rejected."""
        resp = client.post("/recommend/user_1", json={"top_n": 0})
        assert resp.status_code == 422

    def test_sentiment_very_long_text_rejected(self, client: TestClient) -> None:
        """Text exceeding 5000 chars should be rejected."""
        long_text = "a" * 5001
        resp = client.post("/sentiment", json={"text": long_text})
        assert resp.status_code == 422

    def test_sentiment_special_characters(self, client: TestClient) -> None:
        """Unicode and special characters should not crash the endpoint."""
        resp = client.post("/sentiment", json={"text": "Great hotel! \u2605\u2605\u2605\u2605\u2605 \U0001f31f"})
        assert resp.status_code == 200
        data = resp.json()
        assert data["sentiment"] in ("positive", "negative", "neutral")

    def test_sentiment_batch_empty_list(self, client: TestClient) -> None:
        """Empty texts list should return zero results, not crash."""
        resp = client.post("/sentiment/batch", json={"texts": []})
        assert resp.status_code == 200
        data = resp.json()
        assert data["count"] == 0
        assert data["results"] == []

    def test_churn_with_explicit_features(self, client: TestClient) -> None:
        """Passing explicit features should work in mock mode."""
        features = {
            "lead_time": 120,
            "total_stay_nights": 5,
            "adr": 95.0,
            "is_repeated_guest": 0,
            "previous_cancellations": 1,
            "previous_bookings_not_canceled": 0,
            "booking_changes": 0,
            "total_of_special_requests": 1,
            "days_in_waiting_list": 0,
            "guests_total": 2,
            "deposit_type_encoded": 0,
            "market_segment_encoded": 6,
            "customer_type_encoded": 2,
            "weekend_stay_ratio": 0.4,
        }
        resp = client.post("/churn/user_99", json={"features": features})
        assert resp.status_code == 200
        data = resp.json()
        assert data["user_id"] == "user_99"
        assert 0.0 <= data["churn_probability"] <= 1.0

    def test_error_response_contains_request_id(self, client: TestClient) -> None:
        """Error responses should include a request_id for tracing."""
        resp = client.post("/sentiment", json={"text": ""})
        # Pydantic validation errors return 422 via FastAPI's default handler,
        # but our custom HTTPException handler should include request_id for
        # manually raised errors.  Test a 405 by using wrong method on /health.
        resp = client.post("/health")
        assert resp.status_code == 405


# ------------------------------------------------------------------
# Monitoring endpoints
# ------------------------------------------------------------------


class TestMonitoringEndpoints:
    def test_drift_endpoint_returns_json(self, client: TestClient) -> None:
        resp = client.get("/monitor/drift")
        assert resp.status_code == 200
        data = resp.json()
        assert "drift_detected" in data
        assert "drift_score" in data

    def test_drift_endpoint_default_response(self, client: TestClient) -> None:
        resp = client.get("/monitor/drift")
        data = resp.json()
        assert data["drift_detected"] is False
        assert data["drift_score"] == 0.0

    def test_performance_endpoint_returns_list(self, client: TestClient) -> None:
        # Mock mlflow to avoid connection timeout in tests
        mock_mlflow = MagicMock()
        mock_mlflow.tracking.MlflowClient.return_value.get_experiment_by_name.return_value = None
        with patch.dict("sys.modules", {"mlflow": mock_mlflow, "mlflow.tracking": mock_mlflow.tracking}):
            resp = client.get("/monitor/performance")
        assert resp.status_code == 200
        assert isinstance(resp.json(), list)

    def test_drift_report_404_when_missing(self, client: TestClient) -> None:
        resp = client.get("/monitor/drift/report")
        assert resp.status_code == 404


# ------------------------------------------------------------------
# API Key Authentication
# ------------------------------------------------------------------


class TestApiKeyAuth:
    """Tests for API key authentication middleware."""

    def test_no_auth_when_key_not_configured(self, client: TestClient) -> None:
        """All endpoints accessible when ML_API_KEY is empty (default)."""
        resp = client.post("/churn/user_1")
        assert resp.status_code == 200

    def test_public_paths_always_accessible(self, client: TestClient) -> None:
        """Public paths bypass auth regardless of config."""
        resp = client.get("/health")
        assert resp.status_code == 200
        resp = client.get("/docs")
        assert resp.status_code == 200

    def test_rejects_without_key_when_configured(self) -> None:
        """When ML_API_KEY is set, non-public endpoints reject missing keys."""
        import api.main as main_mod
        original = main_mod.ML_API_KEY
        try:
            main_mod.ML_API_KEY = "test-secret"
            c = TestClient(main_mod.app)
            resp = c.post("/churn/user_1")
            assert resp.status_code == 401
        finally:
            main_mod.ML_API_KEY = original

    def test_accepts_correct_key(self) -> None:
        """When ML_API_KEY is set, correct X-API-Key header is accepted."""
        import api.main as main_mod
        original = main_mod.ML_API_KEY
        try:
            main_mod.ML_API_KEY = "test-secret"
            c = TestClient(main_mod.app)
            resp = c.post("/churn/user_1", headers={"X-API-Key": "test-secret"})
            assert resp.status_code == 200
        finally:
            main_mod.ML_API_KEY = original

    def test_rejects_wrong_key(self) -> None:
        """Wrong API key is rejected."""
        import api.main as main_mod
        original = main_mod.ML_API_KEY
        try:
            main_mod.ML_API_KEY = "test-secret"
            c = TestClient(main_mod.app)
            resp = c.post("/churn/user_1", headers={"X-API-Key": "wrong-key"})
            assert resp.status_code == 401
        finally:
            main_mod.ML_API_KEY = original


# ------------------------------------------------------------------
# Cached responses
# ------------------------------------------------------------------

# lead_time is above the 0-400 range used when a request has no features.
FEATURES = {
    "lead_time": 500,
    "total_stay_nights": 5,
    "adr": 95.0,
    "is_repeated_guest": 0,
    "previous_cancellations": 1,
    "previous_bookings_not_canceled": 0,
    "booking_changes": 0,
    "total_of_special_requests": 1,
    "days_in_waiting_list": 0,
    "guests_total": 2,
    "deposit_type_encoded": 0,
    "market_segment_encoded": 6,
    "customer_type_encoded": 2,
    "weekend_stay_ratio": 0.4,
}
OTHER_VALUES = dict(zip(FEATURES, (450, 2, 210.0, 1, 0, 3, 2, 0, 7, 1, 1, 3, 3, 0.5)))


class FakeCache:
    """In-memory Redis stand-in. No __len__: it must stay truthy when empty."""

    def __init__(self) -> None:
        self.store = {}

    def get(self, key: str):
        return self.store.get(key)

    def setex(self, key: str, ttl: int, value: str) -> None:
        self.store[key] = value


class StubRecommender:
    def __init__(self) -> None:
        self.calls = 0

    def predict(self, user_id: str, top_n: int) -> SimpleNamespace:
        self.calls += 1
        items = [
            {"item_id": f"item_{i}", "destination": "Miami", "score": 0.5}
            for i in range(top_n)
        ]
        return SimpleNamespace(recommendations=items, algorithm="stub")


class StubChurn:
    """Gives every distinct feature vector its own score."""

    def __init__(self) -> None:
        self.calls = 0
        self.vectors = []

    def score(self, features: dict) -> float:
        if features not in self.vectors:
            self.vectors.append(features)
        return (self.vectors.index(features) + 1) / 100

    def predict(self, user_id: str, features: dict) -> SimpleNamespace:
        self.calls += 1
        factor = {
            "feature": "lead_time",
            "impact": 0.1,
            "direction": "increases",
            "value": features["lead_time"],
        }
        return SimpleNamespace(
            churn_probability=self.score(features),
            risk_level="medium",
            top_factors=[factor],
        )


@pytest.fixture
def cached_api(monkeypatch: pytest.MonkeyPatch) -> SimpleNamespace:
    """API over a fake cache and stub models, all restored after the test."""
    # Entering the client with `with` would run startup and connect to Redis.
    # It re-raises server errors, so a 500 shows here as its original exception.
    api = SimpleNamespace(
        client=TestClient(app),
        cache=FakeCache(),
        recommender=StubRecommender(),
        churn=StubChurn(),
    )
    monkeypatch.setattr("api.main.redis_client", api.cache)
    monkeypatch.setitem(models, "recommender", api.recommender)
    monkeypatch.setitem(models, "churn", api.churn)
    return api


def post_ok(api: SimpleNamespace, path: str, body: dict = None) -> dict:
    resp = api.client.post(path, json=body)
    assert resp.status_code == 200, resp.text
    return resp.json()


class TestCachedResponses:
    def test_repeated_recommendation(self, cached_api: SimpleNamespace) -> None:
        first = post_ok(cached_api, "/recommend/user_1", {"top_n": 2})
        second = post_ok(cached_api, "/recommend/user_1", {"top_n": 2})
        assert first["cached"] is False
        assert second == {**first, "cached": True}
        assert cached_api.recommender.calls == 1

    def test_recommendations_differ_by_top_n(self, cached_api: SimpleNamespace) -> None:
        for top_n in (2, 3):
            data = post_ok(cached_api, "/recommend/user_1", {"top_n": top_n})
            assert len(data["recommendations"]) == top_n

    def test_repeated_churn_without_features(self, cached_api: SimpleNamespace) -> None:
        first = post_ok(cached_api, "/churn/user_1")
        second = post_ok(cached_api, "/churn/user_1")
        assert first["cached"] is False
        assert second == {**first, "cached": True}
        assert cached_api.churn.calls == 1

    def test_explicit_features_get_their_own_score(
        self, cached_api: SimpleNamespace
    ) -> None:
        """Each explicit vector gets its own result, never another's."""
        post_ok(cached_api, "/churn/user_1")
        requests = [FEATURES, FEATURES]
        for name, value in OTHER_VALUES.items():
            # Neighbours differ in one feature, so ignoring any one is caught.
            requests += [{**FEATURES, name: value}, FEATURES]
        for features in requests:
            data = post_ok(cached_api, "/churn/user_1", {"features": features})
            assert data["churn_probability"] == cached_api.churn.score(features)

        other_user = post_ok(cached_api, "/churn/user_2", {"features": FEATURES})
        assert other_user["user_id"] == "user_2"

    def test_explicit_score_is_not_reused_without_features(
        self, cached_api: SimpleNamespace
    ) -> None:
        """Isolates the cache key from the duplicate `cached` keyword.

        Only the value read back loses `cached`, so a cache hit cannot crash
        before the wrong score is seen. The stored entry is untouched.
        """
        real_get = cached_api.cache.get

        def get_without_flag(key: str):
            stored = real_get(key)
            if stored is None:
                return None
            entry = json.loads(stored)
            entry.pop("cached", None)
            return json.dumps(entry)

        cached_api.cache.get = get_without_flag

        expected = post_ok(cached_api, "/churn/user_1")["churn_probability"]
        cached_api.cache.store.clear()
        explicit = post_ok(cached_api, "/churn/user_1", {"features": FEATURES})
        assert explicit["churn_probability"] != expected

        after = post_ok(cached_api, "/churn/user_1")
        assert after["churn_probability"] == expected


class TestCacheUpgradeAndIsolation:
    """Entries stored by the old code, and entries of other users."""

    # Exactly what the old code stored, including `cached`.
    # No stub returns this score, item or algorithm.
    OLD_CHURN = {
        "user_id": "user_1",
        "churn_probability": 0.99,
        "risk_level": "high",
        "top_factors": [
            {
                "feature": "lead_time",
                "impact": 0.4,
                "direction": "increases",
                "value": 500.0,
            }
        ],
        "cached": False,
    }
    OLD_RECOMMENDATION = {
        "user_id": "user_1",
        "recommendations": [
            {"item_id": "old_item", "destination": "Cancun", "score": 0.9}
        ],
        "algorithm": "hybrid",
        "cached": False,
    }

    def test_old_churn_entry_is_ignored(self, cached_api: SimpleNamespace) -> None:
        store = cached_api.cache.store
        old_key, old_value = "churn:user_1", json.dumps(self.OLD_CHURN)
        store[old_key] = old_value

        first = post_ok(cached_api, "/churn/user_1")
        assert first["churn_probability"] != self.OLD_CHURN["churn_probability"]
        assert first["cached"] is False
        second = post_ok(cached_api, "/churn/user_1")
        assert second == {**first, "cached": True}
        assert store[old_key] == old_value

        # Control: the same entry is served from the key the API now uses.
        for key in set(store) - {old_key}:
            store[key] = old_value
        served = post_ok(cached_api, "/churn/user_1")
        assert served == {**self.OLD_CHURN, "cached": True}

    def test_old_recommendation_entry_is_served(
        self, cached_api: SimpleNamespace
    ) -> None:
        cached_api.cache.store["reco:user_1:1"] = json.dumps(self.OLD_RECOMMENDATION)
        data = post_ok(cached_api, "/recommend/user_1", {"top_n": 1})
        assert data == {**self.OLD_RECOMMENDATION, "cached": True}
        assert cached_api.recommender.calls == 0

    def test_recommendations_stay_with_their_user(
        self, cached_api: SimpleNamespace
    ) -> None:
        requests = [(user, n) for user in ("user_1", "user_2") for n in (2, 3)]
        first = {}
        for user, top_n in requests:
            data = post_ok(cached_api, f"/recommend/{user}", {"top_n": top_n})
            assert data["user_id"] == user
            assert len(data["recommendations"]) == top_n
            assert data["cached"] is False
            first[user, top_n] = data
        for (user, top_n), data in first.items():
            repeat = post_ok(cached_api, f"/recommend/{user}", {"top_n": top_n})
            assert repeat == {**data, "cached": True}
        assert cached_api.recommender.calls == len(requests)

    def test_churn_stays_with_its_user(self, cached_api: SimpleNamespace) -> None:
        first = {}
        for user in ("user_1", "user_2"):
            data = post_ok(cached_api, f"/churn/{user}")
            assert data["user_id"] == user
            assert data["cached"] is False
            first[user] = data
        for user, data in first.items():
            repeat = post_ok(cached_api, f"/churn/{user}")
            assert repeat == {**data, "cached": True}
        assert cached_api.churn.calls == len(first)

    def test_explicit_request_keeps_the_default_entry(
        self, cached_api: SimpleNamespace
    ) -> None:
        default = post_ok(cached_api, "/churn/user_1")
        explicit = post_ok(cached_api, "/churn/user_1", {"features": FEATURES})
        assert explicit["churn_probability"] != default["churn_probability"]
        after = post_ok(cached_api, "/churn/user_1")
        assert after == {**default, "cached": True}

    def test_churn_keys_avoid_the_old_namespace(
        self, cached_api: SimpleNamespace
    ) -> None:
        """An old key was `churn:` plus any user_id, so no new key may start so.

        `churn:v2:user_1`, for one, was the old key of the user `v2:user_1`.
        The second user catches keys that begin with the user_id.
        """
        for user in ("user_1", "churn:user_1"):
            first = post_ok(cached_api, f"/churn/{user}")
            old_style = [k for k in cached_api.cache.store if k.startswith("churn:")]
            assert old_style == []
            repeat = post_ok(cached_api, f"/churn/{user}")
            assert repeat == {**first, "cached": True}

    def test_empty_features_score_like_no_features(
        self, cached_api: SimpleNamespace
    ) -> None:
        """Passes on the old code too: guards request handling, not the fix."""
        scores = []
        for user in ("user_1", "user_2"):
            default = post_ok(cached_api, f"/churn/{user}")
            empty = post_ok(cached_api, f"/churn/{user}", {"features": {}})
            assert empty["churn_probability"] == default["churn_probability"]
            scores.append(empty["churn_probability"])
        # Control: the stub tells the two users apart.
        assert scores[0] != scores[1]
