"""ML API tools for querying churn, sentiment, and recommendations."""

import httpx
from langchain_core.tools import tool

from src.config import ML_ENGINE_HEADERS, ML_ENGINE_URL


def failure_reason(exc: Exception) -> str:
    """The ML engine's own words when it refuses, such as a model that is not loaded."""
    if isinstance(exc, httpx.HTTPStatusError):
        try:
            return exc.response.json()["error"]["message"]
        except (ValueError, KeyError, TypeError):
            pass
    return str(exc)


@tool
def query_churn_model(user_id: str, features: dict[str, float] | None = None) -> str:
    """Query the churn (booking cancellation) model for a user's booking.

    The model needs the booking's features. Ask for them if they are not known, never guess them:
    lead_time, total_stay_nights, adr, is_repeated_guest, previous_cancellations,
    previous_bookings_not_canceled, booking_changes, total_of_special_requests, days_in_waiting_list,
    guests_total, deposit_type_encoded, market_segment_encoded, customer_type_encoded, weekend_stay_ratio.
    Returns the probability, risk level, and top contributing factors.
    """
    try:
        with httpx.Client(timeout=30, headers=ML_ENGINE_HEADERS) as client:
            resp = client.post(f"{ML_ENGINE_URL}/churn/{user_id}", json={"features": features})
            resp.raise_for_status()
            data = resp.json()

        prob = data.get("churn_probability", 0)
        risk = data.get("risk_level", "unknown")
        factors = data.get("top_factors", [])

        lines = [
            f"Churn prediction for user {user_id}:",
            f"  Probability: {prob:.1%}",
            f"  Risk level: {risk}",
        ]
        if factors:
            lines.append("  Top factors:")
            for f in factors[:5]:
                lines.append(
                    f"    - {f['feature']}: impact {f['impact']:+.3f} log-odds ({f['direction']})"
                )
        return "\n".join(lines)
    except Exception as exc:
        return f"Error querying churn model for user {user_id}: {failure_reason(exc)}"


@tool
def query_sentiment(text: str) -> str:
    """Analyze the sentiment of a piece of text.

    Returns the sentiment label (positive/negative/neutral) and confidence score.
    """
    try:
        with httpx.Client(timeout=30, headers=ML_ENGINE_HEADERS) as client:
            resp = client.post(f"{ML_ENGINE_URL}/sentiment", json={"text": text})
            resp.raise_for_status()
            data = resp.json()

        sentiment = data.get("sentiment", "unknown")
        confidence = data.get("confidence", 0)
        return f"Sentiment: {sentiment} (confidence: {confidence:.1%})"
    except Exception as exc:
        return f"Error analyzing sentiment: {failure_reason(exc)}"


@tool
def query_recommendations(user_id: str) -> str:
    """Get personalized travel recommendations for a user.

    Returns a ranked list of destinations with relevance scores.
    """
    try:
        with httpx.Client(timeout=30, headers=ML_ENGINE_HEADERS) as client:
            resp = client.post(f"{ML_ENGINE_URL}/recommend/{user_id}")
            resp.raise_for_status()
            data = resp.json()

        recs = data.get("recommendations", [])
        if not recs:
            return f"No recommendations found for user {user_id}."

        lines = [f"Recommendations for user {user_id}:"]
        for r in recs:
            dest = r.get("destination", "Unknown")
            score = r.get("score", 0)
            lines.append(f"  - {dest} (score: {score:.2f})")
        return "\n".join(lines)
    except Exception as exc:
        return f"Error getting recommendations for user {user_id}: {failure_reason(exc)}"
