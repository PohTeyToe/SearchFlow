# ML Model Documentation

## Overview

SearchFlow includes three models served through a FastAPI endpoint at `http://localhost:8000`. No trained model is in the repository. Until one is trained, its endpoint answers 503 and names the missing model.

| Model | Trained on | Scores |
|-|-|-|
| Churn | Hotel Booking Demand, 119,390 real bookings | Below, reproducible |
| Sentiment | Generated reviews, or your own CSV | None: generated text says nothing about real reviews |
| Recommendations | The warehouse, which holds generated traffic, or the Booking.com trips dataset | None, for the same reason |

---

## 1. Recommendation Engine

### Algorithm

Hybrid approach combining collaborative filtering and content-based filtering:

- **Collaborative filtering**: truncated SVD on the user-item ratings (a search counts 1, a click 3)
- **Content-based filtering**: cosine similarity between items. The item features (price level, popularity, beach, city, family, luxury) are random numbers for now, so this half adds no real knowledge about a destination
- **Hybrid blending**: 0.6 collaborative + 0.4 content-based

A user the model has not seen gets an empty list.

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

Scores on the fifth of the bookings that was held out of training:

| Metric | Score |
|-|-|
| AUC-ROC | 0.89 |
| Accuracy | 0.83 |
| Precision | 0.85 |
| Recall | 0.65 |
| F1 | 0.74 |

To get the same numbers, from the project root:

```bash
pip install numpy pandas scikit-learn xgboost shap joblib
bash scripts/download_datasets.sh
python scripts/evaluate_model.py
```

CI runs the same script on every push and fails below an AUC-ROC of 0.83.

### Serving

- Endpoint: `POST /churn/{user_id}`, with all 14 features in the request
- Nothing is stored for a user ID, so a request without features is refused with 422
- Not cached

### SHAP Explanations

Every prediction includes the top contributing features via SHAP. The `top_factors` array shows which features increased or decreased churn risk, enabling targeted interventions.

### Risk Levels

| Level | Probability Range | Recommended Action |
|-|-|-|
| Low | < 0.30 | No action needed |
| Medium | 0.30 - 0.70 | Monitor, light engagement |
| High | > 0.70 | Immediate intervention (email, discount) |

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
cd ml_engine
pip install -r requirements.txt

# Churn. Needs data/raw/hotel_bookings.csv from scripts/download_datasets.sh
python -m src.training.train_churn

# Sentiment: TF-IDF, or DistilBERT with --use-bert
python -m src.training.train_sentiment

# Recommendations. Fails if the warehouse is locked, unreadable or empty
python -m src.training.train_recommender --duckdb-path ../data/searchflow.duckdb

# The same on made-up users, recorded as "synthetic" in MLflow and /model-metrics
python -m src.training.train_recommender --synthetic
```

Restart the API afterwards: it only loads models when it starts.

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
