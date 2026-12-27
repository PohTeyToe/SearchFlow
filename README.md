# SearchFlow

[Explore the travel search demo](https://searchflow-app.vercel.app) · [Run the warehouse checks](#reproduce-the-funnel) · [See how the models are evaluated](#models)

SearchFlow follows a travel search from the first query through clicks and bookings. It answers two different questions. Where do travelers leave the funnel? And, given the details of a hotel reservation, how likely is a cancellation?

The [React demo](dashboard) runs on simulated activity in your browser. The [warehouse](dbt_transform) and [model API](ml_engine) run separately. The demo needs no login or API key.

![SearchFlow showing the gap to an assumed booking target](docs/screenshots/dashboard-hero.png)

## Read the demo

- **Dashboard and Search Analytics** count the last seven UTC dates, including today so far. The headline shows how many more bookings would reach an assumed 8% booking rate, valued at $450 each. It measures a hypothetical gap. There is no measurement of lost or recovered revenue.
- **Users** shows an illustrative activity score. Open [a profile](docs/screenshots/user-score.png) to see how the segment, time away and share of unclicked searches affect it. Suggestions come from search history and popular destinations. The browser has no hotel reservation features or trained models.
- **Pipelines** simulates runs on the schedules of the [five Airflow DAGs](airflow/dags). **Metrics** shows browser row counts separately from [saved dbt results](dashboard/src/services/dbtTests.json).
- **Ctrl+K or Cmd+K** opens the [assistant](docs/screenshots/command-palette.png). The hosted demo answers a fixed set of questions from the same sample traffic. A local dashboard can ask a separately configured LangChain service on port 8001.

[Desktop user table](docs/screenshots/users-table.png) · [Phone user table](docs/screenshots/users-phone.png)

## Reproduce the funnel

Two clicks on one of two searches make a 50% click-through rate. Both clicks count toward volume. Only one search advances. The [session model](dbt_transform/models/intermediate/int_search_sessions.sql) links events by parent ID and session, and the [daily mart](dbt_transform/models/marts/analytics/fct_search_funnel.sql) aggregates those counts by session start date.

From a clone, run these commands with Python 3.11 in a fresh environment. They use temporary DuckDB files. The first dbt run downloads its packages.

```bash
python -m pip install pytest 'dbt-duckdb>=1.8.0' 'pandas<3'
python -m pytest tests/test_event_replay.py -q
python -m scripts.check_warehouse
```

The [replay test](tests/test_event_replay.py) sends duplicate IDs, rotates an input file, leaves out parents, adds a late search and runs again. Children stay in staging until a matching parent exists. The event ID identifies an immutable event. A later payload with the same ID cannot correct a stored event.

The warehouse check builds the actual dbt models on 10,000 generated events and two synthetic hotel records. It checks the results of 117 dbt tests, including 13 unit tests, and fails if a test warns, fails or is skipped. Pass `--snapshot results.json` to inspect the same format used by Metrics. The two hotel records exercise the feature mart. Evaluating a model requires a separate benchmark.

## Run the dashboard

```bash
git clone https://github.com/PohTeyToe/SearchFlow.git
cd SearchFlow/dashboard
npm ci
npm run dev
```

Open [localhost:5173](http://localhost:5173). Run `npm test` for Vitest and `npm run build` for TypeScript and the production bundle.

## Local data pipeline

```mermaid
flowchart LR
    Generator --> Files[JSONL files] --> Ingestion[Airflow ingestion] --> Raw[(DuckDB raw)]
    Generator -. optional .-> Kafka[Kafka 4.0] --> Consumer --> Raw
    Raw --> dbt --> Marts[(DuckDB marts)]
    Marts --> Sync[Reverse ETL] --> Postgres[PostgreSQL]
    Sync --> Redis
    Marts --> Assistant[Local search assistant]
    Bookings[Hotel booking features] --> API[FastAPI models] --> Assistant
```

The [Compose file](docker-compose.yml) defines 20 services, including initialization. The generator writes files by default. The Kafka consumer provides a second ingestion path. DuckDB allows one writing process at a time, so pause other writers before a manual import. Airflow schedules transformations and syncs segments and recommendations to PostgreSQL and Redis. Training starts paused.

With Docker Compose and Make installed, run these commands from the repository root. On Linux the Makefile supplies the user and Docker group IDs for Airflow.

```bash
# On a fresh checkout, skip the copy if you already have a local .env
cp .env.example .env
make start
```

The dashboard runs separately. See the [architecture](docs/ARCHITECTURE.md), [pipeline guide](docs/DATA_PIPELINE.md), [script reference](scripts/README.md) and [incident runbook](docs/INCIDENT_RUNBOOK.md).

| Service | Local address |
|---|---|
| Airflow | http://localhost:8080 |
| ML API | http://localhost:8000 |
| MLflow | http://localhost:5000 |
| Search assistant | http://localhost:8001 |
| Metabase | http://localhost:3000 |
| Grafana | http://localhost:3001 |

## Models

The [FastAPI service](ml_engine/api/main.py) loads artifacts at startup. An uncached prediction needs a loaded model. If it is missing, the API returns HTTP 503. Recommendations check Redis first. See [training instructions](docs/ML_MODELS.md) and [API examples](docs/API.md).

| Task | What runs | What the evaluation means |
|---|---|---|
| Hotel cancellation | XGBoost on 14 features, with signed SHAP contributions in log-odds | The test set holds out distinct booking inputs. Booking changes and waiting times may only be known later in the reservation. |
| Recommendations | Truncated SVD and cosine similarity over TF-IDF character sequences in item names | A held-out positive item tests ranking for a known user. Unseen users get an empty list. |
| Review sentiment | TF-IDF and logistic regression by default, with an optional DistilBERT training path | Generated reviews exercise the code. They cannot establish accuracy on real reviews. |

### Cancellation benchmark

[Hotel Booking Demand](https://github.com/rfordatascience/tidytuesday/tree/master/data/2020/2020-02-11) contains 119,390 booking rows. Training and evaluation exclude bookings without guests. The [shared split](ml_engine/src/models/churn.py) reserves 20% of the distinct feature vectors with seed 42. All copies stay together, even with conflicting labels. The split tests unseen inputs. It does not isolate future dates or individual guests.

In the [CI benchmark](https://github.com/PohTeyToe/SearchFlow/actions/runs/52125878022/job/161182517272), 95,069 rows went into training and 24,141 into testing. The cancellation rate in the test set was 38.34%.

| AUC-ROC | Accuracy | Precision | Recall | F1 |
|---|---|---|---|---|
| 0.8765 | 0.8217 | 0.8510 | 0.6485 | 0.7361 |

The [model evaluation job](.github/workflows/ci.yml) fails below 0.83 AUC-ROC. To repeat the benchmark, put a local copy of the dataset in `data/raw/hotel_bookings.csv` and run these commands from the repository root.

```bash
python -m pip install numpy pandas scikit-learn xgboost shap joblib
python scripts/evaluate_model.py
```

[CI](https://github.com/PohTeyToe/SearchFlow/actions/workflows/ci.yml) runs on pull requests targeting main and pushes to main. It also runs Python tests, the dbt build, dashboard tests, the production build and linting.

## License

[MIT](LICENSE)
