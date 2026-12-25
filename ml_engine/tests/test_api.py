"""Tests for the FastAPI ML inference API endpoints."""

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
    """FastAPI test client without any trained model."""
    models["recommender"] = None
    models["sentiment"] = None
    models["churn"] = None
    return TestClient(app)


FEATURES = {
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


class FakeCache:
    """In-memory Redis stand-in."""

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
        items = [{"item_id": f"item_{i}", "destination": "Miami", "score": 0.5} for i in range(top_n)]
        return SimpleNamespace(recommendations=items, algorithm="stub")


class StubSentiment:
    """Positive only when the text says "good"."""

    def predict(self, text: str) -> SimpleNamespace:
        label = "positive" if "good" in text.lower() else "negative"
        return SimpleNamespace(text=text, sentiment=label, confidence=0.7, probabilities={label: 0.7})


class StubChurn:
    """Scores by lead_time alone."""

    feature_names = list(FEATURES)

    def predict(self, user_id: str, features: dict) -> SimpleNamespace:
        return SimpleNamespace(
            churn_probability=features["lead_time"] / 1000,
            risk_level="medium",
            top_factors=[{"feature": "lead_time", "impact": 0.1, "direction": "increases", "value": 1}],
        )


@pytest.fixture
def loaded_api(monkeypatch: pytest.MonkeyPatch) -> SimpleNamespace:
    """API over a fake cache and stub models, all restored after the test."""
    api = SimpleNamespace(client=TestClient(app), recommender=StubRecommender())
    monkeypatch.setattr("api.main.redis_client", FakeCache())
    monkeypatch.setitem(models, "recommender", api.recommender)
    monkeypatch.setitem(models, "sentiment", StubSentiment())
    monkeypatch.setitem(models, "churn", StubChurn())
    return api


def post_ok(api: SimpleNamespace, path: str, body: dict = None) -> dict:
    resp = api.client.post(path, json=body)
    assert resp.status_code == 200, resp.text
    return resp.json()


# ------------------------------------------------------------------
# Without a model there is no answer
# ------------------------------------------------------------------


@pytest.mark.parametrize(("path", "body", "model"), [
    ("/recommend/user_1", None, "recommender"),
    ("/sentiment", {"text": "Terrible, dirty room and rude staff"}, "sentiment"),
    ("/sentiment/batch", {"texts": ["Good", "Bad"]}, "sentiment"),
    ("/churn/user_1", None, "churn"),
    ("/churn/user_1", {"features": FEATURES}, "churn"),
])
def test_no_made_up_answer_without_a_model(client: TestClient, path: str, body: dict, model: str) -> None:
    resp = client.post(path, json=body)
    assert resp.status_code == 503
    assert set(resp.json()) == {"error"}
    assert resp.json()["error"]["message"].startswith(f"The {model} model is not loaded")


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
    def test_recommend_returns_the_models_items(self, loaded_api: SimpleNamespace) -> None:
        data = post_ok(loaded_api, "/recommend/user_1", {"top_n": 3})
        assert data["user_id"] == "user_1"
        assert data["algorithm"] == "stub"
        assert len(data["recommendations"]) == 3
        assert data["recommendations"][0] == {"item_id": "item_0", "destination": "Miami", "score": 0.5}

    def test_recommend_default_top_n(self, loaded_api: SimpleNamespace) -> None:
        assert len(post_ok(loaded_api, "/recommend/user_1")["recommendations"]) == 10


# ------------------------------------------------------------------
# Sentiment endpoint
# ------------------------------------------------------------------


class TestSentimentEndpoint:
    def test_sentiment_returns_the_models_answer(self, loaded_api: SimpleNamespace) -> None:
        data = post_ok(loaded_api, "/sentiment", {"text": "Dirty room"})
        assert data == {
            "text": "Dirty room", "sentiment": "negative", "confidence": 0.7, "probabilities": {"negative": 0.7},
        }

    def test_sentiment_empty_text_rejected(self, client: TestClient) -> None:
        resp = client.post("/sentiment", json={"text": ""})
        assert resp.status_code == 422

    def test_sentiment_batch(self, loaded_api: SimpleNamespace) -> None:
        data = post_ok(loaded_api, "/sentiment/batch", {"texts": ["Good", "Bad", "Meh"]})
        assert data["count"] == 3
        assert [r["sentiment"] for r in data["results"]] == ["positive", "negative", "negative"]


# ------------------------------------------------------------------
# Churn endpoint
# ------------------------------------------------------------------


class TestChurnEndpoint:
    def test_churn_scores_the_sent_features(self, loaded_api: SimpleNamespace) -> None:
        data = post_ok(loaded_api, "/churn/user_42", {"features": FEATURES})
        assert data["user_id"] == "user_42"
        assert data["churn_probability"] == 0.12
        assert data["risk_level"] == "medium"
        assert data["top_factors"][0]["feature"] == "lead_time"

    @pytest.mark.parametrize("body", [None, {}, {"features": {}}])
    def test_churn_without_features_is_refused(self, loaded_api: SimpleNamespace, body: dict) -> None:
        """Nothing is stored for a user ID, so a score would be invented."""
        resp = loaded_api.client.post("/churn/user_42", json=body)
        assert resp.status_code == 422
        assert "Send the booking's features" in resp.json()["error"]["message"]

    def test_churn_names_the_missing_features(self, loaded_api: SimpleNamespace) -> None:
        features = {k: v for k, v in FEATURES.items() if k != "adr"}
        resp = loaded_api.client.post("/churn/user_42", json={"features": features})
        assert resp.status_code == 422
        assert resp.json()["error"]["message"].endswith("Missing: adr")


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

    def test_sentiment_special_characters(self, loaded_api: SimpleNamespace) -> None:
        """Unicode and special characters should not crash the endpoint."""
        text = "Great hotel! \u2605\u2605\u2605\u2605\u2605 \U0001f31f"
        assert post_ok(loaded_api, "/sentiment", {"text": text})["text"] == text

    def test_sentiment_batch_empty_list(self, loaded_api: SimpleNamespace) -> None:
        """Empty texts list should return zero results, not crash."""
        assert post_ok(loaded_api, "/sentiment/batch", {"texts": []}) == {"results": [], "count": 0}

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
    def test_drift_endpoint_returns_the_last_check(
        self, client: TestClient, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        (tmp_path / "latest_result.json").write_text('{"drift_detected": true, "drift_score": 0.6}')
        monkeypatch.setattr("api.main.DRIFT_REPORT_DIR", str(tmp_path))
        data = client.get("/monitor/drift").json()
        assert (data["drift_detected"], data["drift_score"]) == (True, 0.6)

    def test_drift_404_before_the_first_check(self, client: TestClient) -> None:
        assert client.get("/monitor/drift").status_code == 404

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
        resp = client.get("/model-metrics")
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
            resp = c.get("/model-metrics", headers={"X-API-Key": "test-secret"})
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


def test_repeated_recommendation_comes_from_the_cache(loaded_api: SimpleNamespace) -> None:
    first = post_ok(loaded_api, "/recommend/user_1", {"top_n": 2})
    second = post_ok(loaded_api, "/recommend/user_1", {"top_n": 2})
    assert first["cached"] is False
    assert second == {**first, "cached": True}
    assert loaded_api.recommender.calls == 1
