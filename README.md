<p align="center">
  <img src="dashboard/public/favicon.svg" width="48" height="48" alt="SearchFlow" />
</p>

<h1 align="center">SearchFlow</h1>

<p align="center">
  <strong>Turn search abandonment into retained revenue.</strong><br>
  Streaming search events through ML models that explain why users leave and what to do about it.
</p>

<p align="center">
  <a href="https://searchflow-app.vercel.app"><strong>Live Demo</strong></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Python-3.11-blue?logo=python&logoColor=white" alt="Python" />
  <img src="https://img.shields.io/badge/React-18.3-61DAFB?logo=react&logoColor=black" alt="React" />
  <img src="https://img.shields.io/badge/TypeScript-5.5-3178C6?logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Kafka-4.0-231F20?logo=apachekafka&logoColor=white" alt="Kafka" />
  <img src="https://img.shields.io/badge/Docker-20%20services-2496ED?logo=docker&logoColor=white" alt="Docker" />
  <img src="https://img.shields.io/badge/Tests-500%2B%20passing-brightgreen" alt="Tests" />
  <img src="https://img.shields.io/badge/License-MIT-yellow" alt="License" />
</p>

---

## Dashboard

A cinematic dark-mode analytics experience built with React, Framer Motion, and Recharts. Every number counts up, every chart animates in, and the SHAP waterfall explains *why* each user is predicted to churn.

<p align="center">
  <img src="docs/demo.gif" alt="SearchFlow demo — Dashboard, Users table, SHAP waterfall, AI command palette" width="100%" />
</p>

<details>
<summary><strong>More screenshots</strong></summary>

#### Users Table
Sortable churn risk table with inline risk bars, segment filter tabs, and animated row entry.
<img src="docs/screenshots/users-table.png" alt="Users page with churn risk table" width="100%" />

#### User Profile — SHAP Explainability
The "aha moment" — click any user to see *why* they're predicted to churn. Animated SHAP waterfall chart with value annotations, risk gauge, search history, and AI-generated recommendations.
<img src="docs/screenshots/user-profile-shap.png" alt="User profile with SHAP waterfall and risk gauge" width="100%" />

#### Pipelines — Bento Grid
Airflow DAG monitoring with sparklines, status indicators, and animated metrics.
<img src="docs/screenshots/pipelines-bento.png" alt="Pipeline monitoring bento grid" width="100%" />

#### AI Command Palette
Press `Cmd+K` to ask about the data. The live demo answers from its sample data. On your own computer, the LangChain assistant answers if it is running.
<img src="docs/screenshots/command-palette.png" alt="AI command palette" width="100%" />

</details>

---

## What It Does

Travel platforms lose most users between search and booking. SearchFlow captures the full funnel, identifies where drop-off happens, and activates interventions.

| Capability | Implementation |
|-|-|
| Funnel tracking | Search, click, and conversion events with session context |
| Churn prediction | XGBoost scores how likely a hotel booking is to be cancelled, with SHAP explanations |
| Recommendations | Hybrid collaborative + content-based filtering (SVD) |
| Real-time streaming | Kafka 4.0 (KRaft) event pipeline with DuckDB consumer |
| Experiment tracking | MLflow 3.x for model versioning and metrics |
| AI assistant | LangChain/LangGraph agent for natural-language analytics queries |
| Batch analytics | PySpark session analysis and user segmentation |
| Reverse-ETL | Syncs insights back to CRM, email queue, and Redis cache |

## Architecture

```mermaid
flowchart LR
    EG["Event Generator"] --> K["Kafka 4.0\n(KRaft)"]
    K --> KC["Kafka Consumer\n(DuckDB)"]
    K --> AF["Airflow"]
    AF --> DBT["dbt\nstaging → marts"]
    DBT --> DDB[("DuckDB\n10,000 events\n1,221 users")]
    DDB --> RETL["Reverse-ETL\nRedis · Postgres"]
    DDB --> ML["ML Engine\n(FastAPI)"]
    ML --> MLFLOW["MLflow 3.x\nExperiments"]
    ML --> SA["Search Assistant\nLangGraph + Claude"]
    SA --> DASH["React Dashboard\nFramer Motion"]

    style K fill:#231f20,color:#fff
    style ML fill:#6366f1,color:#fff
    style DASH fill:#6366f1,color:#fff
    style DDB fill:#10b981,color:#fff
```

| Layer | Technology |
|-|-|
| Orchestration | Airflow |
| Streaming | Apache Kafka 4.0 (KRaft mode) |
| Transformations | dbt-core + DuckDB |
| ML Serving | FastAPI + Redis caching |
| Experiment Tracking | MLflow 3.x |
| Churn | XGBoost + SHAP explainability |
| Recommendations | Scikit-learn SVD (hybrid CF + content-based) |
| Sentiment | TF-IDF baseline + PyTorch DistilBERT |
| Batch Analytics | PySpark |
| AI Assistant | LangChain + LangGraph + Claude |
| Dashboard | React 18 + TypeScript + Framer Motion + Recharts + Cobe |
| Load Testing | Locust |

## Dashboard Features

The live demo is the React app on its own, on Vercel. No backend is connected, and every page says so: the traffic, users, churn scores and pipeline runs are simulated in the browser. All pages count from the same simulated events, so their figures agree. The dbt test list is the exception: it is the output of a real run of `dbt_transform`.

| Feature | Details |
|-|-|
| Animated metrics | Count-up numbers, sparklines, border beam effects |
| SHAP waterfall | Animated bars grow from center with scan line reveal |
| Risk gauge | Semi-circular SVG arc with color-coded glow |
| 3D globe | Cobe WebGL globe showing travel route markers |
| AI command palette | `Cmd+K` opens a cmdk-based assistant |
| Latest events feed | The newest simulated searches, clicks and bookings, the same ones the funnel counts |
| Pipelines | The five DAGs from `airflow/dags` with their real schedules and simulated runs |
| Data quality | The 117 dbt tests with the results of a real run on 10,000 generated events (114 pass, 3 warn) |
| Code splitting | Every page loads on demand via React.lazy + Vite |
| Mobile responsive | Menu panel on small screens, stacked layouts |

## Quick Start

```bash
git clone https://github.com/PohTeyToe/SearchFlow.git
cd SearchFlow

# Full stack (20 Docker services)
cp .env.example .env
docker compose up -d

# Dashboard only (no backend needed)
cd dashboard && npm install && npm run dev
```

| Service | URL |
|-|-|
| Dashboard | http://localhost:5173 |
| Airflow | http://localhost:8080 (admin/admin) |
| ML API | http://localhost:8000 |
| MLflow | http://localhost:5000 |
| Search Assistant | http://localhost:8001 |
| Metabase | http://localhost:3000 |
| Grafana | http://localhost:3001 (admin/admin) |

## ML Engine

Three models served via FastAPI, with recommendations cached in Redis. No trained model is in the repository: train them first (see [docs/ML_MODELS.md](docs/ML_MODELS.md)). Until then the prediction endpoints answer 503 and say which model is missing.

| Model | Algorithm | Purpose |
|-|-|-|
| Churn | XGBoost + SHAP | Chance that a hotel booking is cancelled, with the reasons |
| Recommendations | Hybrid CF + Content-based (SVD) | Personalized destination suggestions |
| Sentiment | TF-IDF + DistilBERT | Review classification |

```bash
curl -X POST http://localhost:8000/recommend/user_123     # Get recommendations
curl -X POST http://localhost:8000/sentiment \
  -H "Content-Type: application/json" \
  -d '{"text": "Amazing hotel!"}'                         # Analyze sentiment
```

`POST /churn/{user_id}` needs the booking's 14 features in the request: [docs/API.md](docs/API.md) has an example.

### Model Performance

The churn model trains on the [Hotel Booking Demand](https://www.kaggle.com/datasets/jessemostipak/hotel-booking-demand) dataset (119,390 bookings, CC BY 4.0). It predicts cancellations. Scores on the fifth of the bookings it was not trained on:

| Metric | Score |
|-|-|
| AUC-ROC | 0.89 |
| Accuracy | 0.83 |
| Precision | 0.85 |
| Recall | 0.65 |
| F1 | 0.74 |

To get the same numbers:

```bash
pip install numpy pandas scikit-learn xgboost shap joblib
bash scripts/download_datasets.sh
python scripts/evaluate_model.py
```

Every push runs the same script in the "Model Evaluation Gate" job, which fails below an AUC-ROC of 0.83.

The sentiment and recommendation models have no scores here. Out of the box they train on generated reviews and generated search traffic, so a score would say nothing about real travelers.

## Testing

```bash
# Backend (Python)
cd ml_engine && python -m pytest tests/ -v
cd event_generator && python -m pytest tests/ -v
cd kafka_consumer && python -m pytest tests/ -v
cd search_assistant && python -m pytest tests/ -v

# Frontend (TypeScript)
cd dashboard && npm test

# Load testing
./benchmarks/run_benchmark.sh http://localhost:8000 100 10 60s
```

| Suite | Count |
|-|-|
| Python tests (pytest) | 400+ |
| dbt tests | 117 (104 data tests, 13 unit tests) |
| Frontend tests (Vitest) | 150+ |
| Docker services | 20 |

## Architecture Decisions

<details>
<summary>Why these technologies?</summary>

- **FastAPI over Flask** — Async support for concurrent ML predictions, automatic OpenAPI docs, Pydantic validation
- **dbt for transforms** — Version-controlled SQL with built-in testing, easier to audit than pandas pipelines
- **Redis for caching** — A repeated recommendation request skips the model, and entries expire on their own
- **Kafka 4.0 KRaft** — No ZooKeeper dependency, single container deployment, built-in consensus
- **MLflow 3.x** — Centralized experiment tracking with visual comparison and artifact lineage
- **LangGraph ReAct agent** — Structured tool-calling with state management for multi-turn analytics queries
- **Framer Motion** — Spring-based animations with `useReducedMotion` accessibility, layout animations for tab indicators
- **Cobe globe** — A small WebGL globe without Three.js
- **cmdk** — Linear/Vercel-style command palette, unstyled for full design control
- **OKLCH color tokens** — Wider gamut than sRGB, perceptually uniform for programmatic palette generation

</details>

## Project Structure

```
SearchFlow/
├── dashboard/             React + TypeScript + Framer Motion (Vercel)
├── ml_engine/             Churn, sentiment, recommendations (FastAPI + MLflow)
├── event_generator/       Synthetic search traffic (Kafka producer)
├── airflow/               DAG orchestration (ingestion, transform, training)
├── dbt_transform/         SQL transforms (staging -> intermediate -> marts)
├── kafka_consumer/        Real-time Kafka consumer (DuckDB analytics)
├── search_assistant/      LangChain + LangGraph AI agent
├── spark/                 PySpark batch analytics
├── reverse_etl/           Sync marts to CRM, email, Redis
├── warehouse/             DuckDB schema init
├── benchmarks/            Locust load testing
└── docker-compose.yml     20 services
```

## License

MIT
