# ML Engine

Recommendation, sentiment analysis, and churn prediction for SearchFlow.

## Features

| Model | Algorithm |
|-------|-----------|
| **Recommendations** | Collaborative + content-based hybrid |
| **Sentiment** | TF-IDF, or DistilBERT with `--use-bert` |
| **Churn Prediction** | XGBoost + SHAP. Predicts hotel booking cancellations |

What each one is trained on, its scores and how to reproduce them: [docs/ML_MODELS.md](../docs/ML_MODELS.md).

## Quick Start

```bash
# Install dependencies
pip install -r requirements.txt

# Train models
python -m src.training.train_recommender --duckdb-path ../data/searchflow.duckdb   # needs the warehouse; --synthetic trains on made-up users
python -m src.training.train_sentiment
python -m src.training.train_churn

# Start API server. Without a trained model, its endpoint answers 503
uvicorn api.main:app --port 8000

# Test endpoints
curl http://localhost:8000/health
curl -X POST http://localhost:8000/recommend/user_123
```

## API Endpoints

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/health` | GET | Health check |
| `/recommend/{user_id}` | POST | Get personalized recommendations |
| `/sentiment` | POST | Classify review sentiment |
| `/churn/{user_id}` | POST | Predict the chance of a cancellation from a booking's 14 features |
| `/model-metrics` | GET | Model performance data |
| `/metrics/prometheus` | GET | Prometheus metrics |
| `/monitor/drift` | GET | Drift detection status |
| `/monitor/performance` | GET | MLflow performance history |
| `/monitor/drift/report` | GET | Evidently HTML report |

## Architecture

```
Event Data (DuckDB) → Feature Engineering → Model Training
                                                ↓
User Request → FastAPI → Model Inference → Response (recommendations are cached in Redis)
```

## Configuration

| Variable | Default | Description |
|----------|---------|-------------|
| `DUCKDB_PATH` | `/data/searchflow.duckdb` | Warehouse path |
| `REDIS_HOST` | `redis` | Redis hostname |
| `REDIS_PORT` | `6379` | Redis port |
| `MODEL_PATH` | `./models` | Trained model directory |

## File Structure

```
ml_engine/
├── api/
│   ├── main.py          # FastAPI application
│   └── schemas.py       # Pydantic models
├── src/
│   ├── models/
│   │   ├── recommendation.py
│   │   ├── sentiment.py
│   │   └── churn.py
│   ├── training/
│   │   ├── train_recommender.py
│   │   ├── train_sentiment.py
│   │   └── train_churn.py
│   ├── monitoring/
│   │   ├── drift.py     # Evidently drift detection
│   │   └── scenarios.py # Drift simulation scenarios
│   └── settings.py
├── tests/
└── requirements.txt
```

## Monitoring

- Prometheus metrics auto-instrumented at `/metrics/prometheus`
- Evidently AI drift detection via `src/monitoring/drift.py`
- 4 drift simulation scenarios: pandemic, seasonal, geographic, price inflation
- MLflow experiment tracking at http://localhost:5000
- Model evaluation CI gate: AUC-ROC >= 0.83
