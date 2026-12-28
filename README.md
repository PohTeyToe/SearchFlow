# SearchFlow

SearchFlow turns travel searches, clicks and bookings into a funnel. It shows where travelers leave, which searches lead to a booking and how much revenue those bookings represent. The same event can arrive twice, and a booking can arrive before its click. The warehouse keeps the history and counts each linked booking once.

[Try the live demo](https://searchflow-app.vercel.app) · [Replay events locally](#reproduce-the-funnel) · [Model results](#models) · [CI workflow](.github/workflows/ci.yml)

**Stack** · Python, Kafka, Airflow, DuckDB, dbt, PostgreSQL, Redis, scikit-learn, XGBoost, MLflow, FastAPI and React with TypeScript.

The [browser demo](dashboard) needs no login. Its first page answers a question people really have: *I booked, how can there be no room?* It uses real past hotel bookings and the trained [cancellation model](#cancellation-benchmark), right in the browser. Everything else in the demo uses simulated activity. The local pipeline processes events in DuckDB.

![A pink hotel by the sea at night. Its sign says 159 sold, every window is lit, and 20 figures with suitcases stand outside, one for each booking without a room.](docs/screenshots/dashboard-hero.png)

## Read the demo

- **The first page** is a hotel with 100 rooms, and it plays by itself. Sell every room once, and 38 stay dark. Sell 159, and on one night it nearly works while on another 20 bookings have no room. Each figure is one booking and needs one room, however many people it is for. Then the model looks at the same bookings. It is better on average, not every night, and the page shows both. Each night is made of [real held-out bookings](docs/BROWSER_MODEL.md#the-nights-of-the-first-page) in an invented combination.
- **Take over at any point.** Pull the roof up to sell more rooms, or let the model choose. Touch a figure or a window to open the booking: what the model thought, why, and whether they came. Move the booking date to see the chance change. One step further is a booking with the same risk and the other ending. Below, *Your hotel* says how many rooms to sell for another size of house.
- Everything behind **Menu** is simulated. **Dashboard and Search Analytics** count the last seven UTC dates, including today so far. The funnel shows how many more bookings would reach an assumed 8% booking rate, valued at $450 each. This is a hypothetical gap.
- **Users** shows a demo score in points. Open [a profile](docs/screenshots/user-score.png) to check the arithmetic against 60 days of activity. Days away and the share of searches without a click determine the score. The history lists the latest eight searches. Suggestions come from the traveler’s searches and popular destinations.
- **Pipelines** simulates the schedules of the [five Airflow DAGs](airflow/dags). [Metrics](docs/screenshots/metrics.png) separates simulated table counts from a [saved dbt run](dashboard/src/services/dbtTests.json).
- **Ctrl+K or Cmd+K** opens the [assistant](docs/screenshots/command-palette.png). The hosted demo answers a fixed set of questions from the same sample traffic. A local dashboard can ask a separately configured LangChain service on port 8001.

[Desktop user table](docs/screenshots/users-table.png) · [Phone user table](docs/screenshots/users-phone.png)

## Where to start

```text
event_generator/     Simulated travel events
kafka_consumer/      Stream ingestion
warehouse/           Shared raw table definitions and upgrades
airflow/dags/        Ingestion, transformation, sync, training and monitoring
dbt_transform/       Staging, session and journey models, marts and tests
reverse_etl/         PostgreSQL and Redis syncs
ml_engine/           Training, evaluation and model API
search_assistant/    Local assistant and tools
dashboard/           Browser demo
scripts/             File import, warehouse checks and model benchmark
```

## Reproduce the funnel

Two clicks on one of two searches make a 50% click-through rate. Both clicks count toward volume. Only one search advances. The [session model](dbt_transform/models/intermediate/int_search_sessions.sql) links events by parent ID and session, and the [daily mart](dbt_transform/models/marts/analytics/fct_search_funnel.sql) aggregates those counts by session start date.

From a clone, run these commands with Python 3.11 in a fresh environment. They use temporary DuckDB files. The first dbt run downloads its packages.

```bash
python -m pip install pytest 'dbt-duckdb>=1.8.0' 'pandas<3' confluent-kafka python-dotenv
python -m pytest tests/test_event_replay.py tests/test_warehouse_upgrade.py -q
python -m scripts.check_warehouse
```

The [replay test](tests/test_event_replay.py) sends duplicate IDs, rotates an input file, leaves out parents, adds a late search and runs again. The [upgrade tests](tests/test_warehouse_upgrade.py) reopen a database from the old file loader through all three writers. The [counting rules](docs/DATA_SCHEMAS.md) explain how multiple bookings on one click affect rates.

The warehouse check builds the dbt models on 10,000 generated events and two synthetic hotel records. It checks the results of 117 dbt tests, including 13 unit tests, and fails if a test warns, fails or is skipped. Pass `--snapshot results.json` to inspect the same format used by Metrics. The two hotel records exercise the feature mart. Evaluating a model requires a separate benchmark.

## Run the dashboard

```bash
git clone https://github.com/PohTeyToe/SearchFlow.git
cd SearchFlow/dashboard
npm ci
npm run dev
```

Open [localhost:5173](http://localhost:5173). In the dashboard folder, run `npm test` for Vitest and `npm run build` for TypeScript and the production bundle.

## Test the components

Run each Python suite in its own component directory so its local `src` package resolves. Use the [CI dependency list](.github/workflows/ci.yml) for Python 3.11. From the repository root, run the following in Bash.

```bash
for component in ml_engine event_generator kafka_consumer search_assistant reverse_etl; do
    (cd "$component" && python -m pytest tests/ -q) || break
done
python -m pytest airflow/tests/ tests/ -q -rs
(cd dashboard && npm ci && npm run build && npm test)
```

The [testing guide](docs/TESTING.md) describes each suite. The DAG import checks require Airflow and are skipped by the standard Python job.

## Local data pipeline

```mermaid
flowchart LR
    Generator --> Files[JSONL files] --> Ingestion[Airflow ingestion] --> Raw[(DuckDB raw)]
    Generator -. optional .-> Kafka --> Consumer --> Raw
    Raw --> dbt --> Marts[(DuckDB marts)]
    Marts --> Sync[Reverse ETL] --> Postgres[PostgreSQL]
    Sync --> Redis
    dbt --> Signals[Search queries and linked clicks] --> Ranking[Hybrid recommender]
    Trips[Optional trip data] -.-> Ranking
    Reviews[Labeled reviews or generated templates] --> Sentiment[Sentiment classifier]
    Bookings[Hotel Booking Demand] --> Cancellation[XGBoost cancellation model]
    Ranking --> API[FastAPI models]
    Sentiment --> API
    Cancellation --> API
    Marts --> Assistant[Local search assistant]
    API --> Assistant
```

The [Compose file](docker-compose.yml) defines 20 services, including initialization. The generator writes files by default. Kafka provides a second ingestion path. Airflow runs transformations hourly and syncs SQL segments and recommendations every six hours. The weekly training DAG starts paused.

### Tradeoffs

- DuckDB keeps the local pipeline in one file. It accepts one writing process at a time. Pause other writers before importing by hand.
- Event IDs are immutable. Replays are safe, but a changed payload cannot correct a stored event. Unmatched children stay in staging until a rebuild can link their parents.
- The demo runs without the warehouse or trained models. Its score illustrates activity rules. Cancellation prediction requires details of an actual reservation.
- The model benchmark groups identical inputs. It measures performance on unseen inputs in historical data. Future bookings and new guests remain untested.

### Start the services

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
| Recommendations | Truncated SVD and cosine similarity over TF-IDF character sequences in item names | On one generated warehouse sample, [popular unseen items beat the hybrid](docs/ML_MODELS.md#evaluation) with 31 top-ten hits versus 3 for the same 100 users. Unseen users get an empty list. |
| Review sentiment | TF-IDF and logistic regression by default, with an optional DistilBERT training path | Generated reviews exercise the code. They cannot establish accuracy on real reviews. |

### Cancellation benchmark

[Hotel Booking Demand](https://github.com/rfordatascience/tidytuesday/tree/master/data/2020/2020-02-11) contains 119,390 booking rows. Training and evaluation exclude bookings without guests. The [shared split](ml_engine/src/models/churn.py) reserves 20% of the distinct feature vectors with seed 42. All copies stay together, even with conflicting labels. The split tests unseen inputs. It does not isolate future dates or individual guests.

In the [CI benchmark](.github/workflows/ci.yml), 95,069 rows went into training and 24,141 into testing. The cancellation rate in the test set was 38.34%.

| AUC-ROC | Accuracy | Precision | Recall | F1 |
|---|---|---|---|---|
| 0.8765 | 0.8217 | 0.8510 | 0.6485 | 0.7361 |

The [browser engine](docs/BROWSER_MODEL.md) exports the same benchmark, 40 held-out examples and calibration data. Another script puts the [nights of the first page](docs/BROWSER_MODEL.md#the-nights-of-the-first-page) together. CI rebuilds both, and compares the engine's predictions and signed contributions with the original scorer on every held-out booking.

The [model evaluation job](.github/workflows/ci.yml) fails below 0.83 AUC-ROC. To repeat it, run these commands from the repository root. The [download script](scripts/download_datasets.sh) saves TidyTuesday’s `hotels.csv` as `data/raw/hotel_bookings.csv` and skips the optional datasets.

```bash
python -m pip install -r scripts/requirements-browser.txt
bash scripts/download_datasets.sh --hotel-only
python scripts/evaluate_model.py
```

[CI](https://github.com/PohTeyToe/SearchFlow/actions/workflows/ci.yml) runs on pull requests targeting main and pushes to main. It also runs Python tests, the dbt build, dashboard tests, the production build and linting.

## License

[MIT](LICENSE)
