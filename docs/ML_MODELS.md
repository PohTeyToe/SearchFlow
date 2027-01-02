# ML Model Documentation

## Overview

SearchFlow includes three models served through a FastAPI endpoint at `http://localhost:8000`. No trained model is in the repository. An uncached prediction returns 503 if the model is missing. Recommendations can still return a cached response until it expires.

| Model | Trained on | Scores |
|-|-|-|
| Churn | Hotel Booking Demand, 119,390 raw rows | [Grouped holdout results](../README.md#cancellation-benchmark) |
| Sentiment | Generated reviews, or your own CSV | None: generated text says nothing about real reviews |
| Recommendations | Warehouse interactions, synthetic data or Booking.com trips | [Finds the hidden destination for 98 of 100 generated users](#evaluation), because their searches name it |

---

## 1. Recommendation Engine

### Algorithm

Hybrid approach combining collaborative filtering and content-based filtering:

- **Collaborative filtering**: truncated SVD on the user-item ratings (a search counts 1, a click 3)
- **Content-based filtering**: cosine similarity between items. TF-IDF uses character sequences from item names and queries. Name similarity gives little information for opaque IDs
- **Hybrid blending**: 0.6 collaborative + 0.4 content-based

Warehouse interactions use queries from staging and click destinations from [validated journeys](../dbt_transform/models/intermediate/int_user_journeys.sql). A click with no matching search in its session has no weight. A user the model has not seen gets an empty list. Ranking excludes items in the user’s training history.

### Evaluation

Duplicate user-item pairs keep the strongest rating. The trainer hides one positive pair (rating at least 3) for up to 100 users, keeping both the user and item represented in training. It reports recall, precision and NDCG at 10 on that sample. Each user has one relevant item, so precision at 10 has a ceiling of 0.1. No eligible users means no metrics. The saved model is then fitted on all pairs. This measures recovery of missing interactions, without testing new users or future behavior.

The [trainer](../ml_engine/src/training/train_recommender.py) also ranks the most popular items missing from each user’s training history. Popularity counts distinct training users per item and breaks ties by item ID. Both methods exclude the same seen items and use the same held-out pairs. MLflow and `training_results/recommender_results.json` include the baseline under `popular_*` alongside the model metrics.

**The hybrid used to lose because it recommended search phrases.** Training treats searches and clicked destinations as items, and the hybrid ranked both. A phrase such as "cheap flights to Rome" took 993 of its 1,000 top-ten places, but the hidden item is always a clicked destination. Now only items with a rating of at least 3 in the training data can be recommended. Searches still shape the user's taste.

The [warehouse fixture](../scripts/check_warehouse.py) with seed 42 gives 4,784 distinct user-item pairs, 469 items and 100 test users:

| Ranking method | Recall@10 | Precision@10 | NDCG@10 |
|---|---|---|---|
| Hybrid, before the fix | 0.03 | 0.003 | 0.0117 |
| Hybrid, after the fix | 0.98 | 0.098 | 0.6970 |
| Most popular unseen items | 0.31 | 0.031 | 0.1574 |

Four more seeds (1 to 4) gave recall of 0.01 to 0.05 before, 0.94 to 0.98 after, and 0.26 to 0.29 for popular items.

**The 0.98 does not show good personalization.** In the generated traffic, a click always goes to the destination named in the search before it. So each test user's own searches name the hidden destination. Listing the unseen destinations a user has searched for finds all 100. In a separate check, the searches naming the hidden destination were left out. The hybrid then averaged 0.25 over the five seeds and popular items 0.29, about what random picks from 36 destinations give. These numbers describe generated traffic only and say nothing about real bookings.

### Serving

- Endpoint: `POST /recommend/{user_id}`
- Cache key: `reco:{user_id}:{top_n}`
- Cache TTL: 3600 seconds (configurable via `CACHE_TTL`)

---

## 2. Sentiment Analyzer

### Algorithm

Classifies text into positive, negative, or neutral. Two versions:

1. **TF-IDF + Logistic Regression**: the default, and what the weekly training uses
2. **DistilBERT**: `distilbert-base-uncased`, fine-tuned with `--use-bert`. A GPU is recommended

### Data

Training reads the first CSV in `data/raw` that has a `text` column and a `sentiment` or `rating` column. `scripts/download_datasets.sh` does not fetch one, so by default it generates 25,000 reviews from templates. The test reviews come from the same templates, which makes any score on them look far better than it is.

### Serving

- Single: `POST /sentiment`
- Batch: `POST /sentiment/batch` (up to 100 texts)
- Not cached

---

## 3. Churn Predictor

### Algorithm

XGBoost classifier (200 trees, max depth 6) with SHAP explanations. "Churn" here means that a hotel booking is cancelled.

### Features (14 total)

| Feature | Description |
|-|-|
| `lead_time` | Days between booking and arrival |
| `total_stay_nights` | Weekend + weekday nights combined |
| `adr` | Average daily rate in euros |
| `is_repeated_guest` | 1 if returning customer |
| `previous_cancellations` | Prior cancellation count |
| `previous_bookings_not_canceled` | Prior completed bookings |
| `booking_changes` | Number of booking modifications |
| `total_of_special_requests` | Special requests count |
| `days_in_waiting_list` | Days on waitlist |
| `guests_total` | Adults + children + babies |
| `deposit_type_encoded` | Deposit category (0=none, 1=non-refund, 2=refundable) |
| `market_segment_encoded` | Booking channel encoded |
| `customer_type_encoded` | Customer type encoded |
| `weekend_stay_ratio` | Fraction of stay on weekends |

### Evaluation

Training and the [benchmark](../scripts/evaluate_model.py) exclude zero-guest rows. The same split holds out 20% of unique 14-feature inputs with seed 42. It groups without the outcome and keeps the test rows out of fitting. This is a retrospective comparison. Booking changes and waiting-list duration can include information accumulated after the initial reservation.

See the [benchmark instructions](../README.md#cancellation-benchmark). The CI gate requires AUC-ROC of at least 0.83.

### Serving

- Endpoint: `POST /churn/{user_id}`, with all 14 features in the request
- Nothing is stored for a user ID, so a request without features is refused with 422
- Not cached

### SHAP Explanations

XGBoost returns the five largest absolute SHAP contributions in `top_factors`. Their signs show the direction of change in the model’s log-odds. The subset cannot reconstruct the probability by itself. The public demo uses separate activity rules.

### Risk Levels

| Level | Probability Range | Recommended Action |
|-|-|-|
| Low | < 0.30 | No action needed |
| Medium | 0.30 to below 0.70 | Monitor, light engagement |
| High | ≥ 0.70 | Immediate intervention (email, discount) |

---

## Model Artifacts

```
ml_engine/models/
    recommendation/
        recommender.joblib
    sentiment/
        sentiment_tfidf.joblib     # DistilBERT saves its own files and a config.json
    churn/
        churn_model.json
        scaler.joblib
        config.json
```

Training results are saved to `ml_engine/training_results/` and exposed via the `/model-metrics` endpoint.

---

## Training

```bash
# Start MLflow locally or set MLFLOW_TRACKING_URI to a running server.
bash scripts/download_datasets.sh --hotel-only
cd ml_engine
pip install -r requirements.txt

# Churn. Needs the repository's data/raw/hotel_bookings.csv
python -m src.training.train_churn --data-dir ../data/raw

# Sentiment: TF-IDF, or DistilBERT with --use-bert
python -m src.training.train_sentiment

# Recommendations. Fails if the warehouse is locked, unreadable or empty
python -m src.training.train_recommender --duckdb-path ../data/searchflow.duckdb

# The same on made-up users, recorded as "synthetic" in MLflow and /model-metrics
python -m src.training.train_recommender --synthetic
```

Restart the API afterwards to load the saved models.

## Retraining

Models should be retrained when new data accumulates (weekly for recommendations and churn, monthly for sentiment) or when performance metrics degrade. The weekly training DAG starts paused on a new installation. Once switched on, it retrains all three in the ML engine container and then restarts it, because the API only loads models at startup. It replaces the files in `ml_engine/models`, including models trained by hand. Pause the DAG in Airflow to keep those.

If the warehouse is locked, unreadable or empty, the recommender task fails and Airflow tries it twice more. The current recommender stays in place. The churn and sentiment models trained before it are already saved, but the API only serves them after ml-engine restarts: `docker compose restart ml-engine`.

---

## 4. Drift Monitoring

Evidently AI detects feature distribution drift between reference and current data. The monitoring DAG runs daily:

1. Splits hotel booking data into reference (80%) and current (20%) windows
2. Runs `DataDriftPreset` report on 14 features
3. Saves HTML report and JSON results to `/data/reports/drift`
4. Logs drift metrics to MLflow
5. Triggers retraining if drift_score > 0.3 and the training DAG is on. The bookings file is static, so once that is true it retrains every day until the file changes. While the training DAG is paused, nothing is requested or queued

The `/monitor/drift` API endpoint exposes the latest drift check results, or 404 before the first check. Four simulation scenarios test the detection framework: pandemic, seasonal, geographic, and price inflation shifts.

## 5. MLflow Integration

All training runs are tracked in MLflow at http://localhost:5000:

- Experiment: `churn-prediction`, `sentiment-analysis`, `recommendations`
- Logged: hyperparameters, evaluation metrics and model artifacts, plus a SHAP plot for churn
- The CI model-eval gate requires AUC-ROC >= 0.83
