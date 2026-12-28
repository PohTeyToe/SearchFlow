# SearchFlow Dashboard

The browser demo of SearchFlow: a hotel that shows why more rooms are sold than there are, and the pages around it.

## Quick Start

```bash
# Install dependencies
npm install

# Start development server
npm run dev

# Build for production
npm run build
```

The dashboard will be available at http://localhost:5173

## Tech Stack

React with TypeScript, built by Vite. Tailwind CSS, Zustand, React Query, Recharts, Framer Motion and Lucide icons. The versions are in `package.json`.

## Project Structure

```
src/
├── components/       # One folder per area (ui, charts, layout, pipeline, metrics, search, ...)
├── pages/            # One file per page
├── stores/           # Zustand stores
├── hooks/            # React Query hooks for data fetching
├── services/         # Simulated data and the API the pages call
├── types/            # TypeScript type definitions
└── utils/            # Utility functions (formatting, styling)
```

## Features

The dashboard runs without a backend. The first page plays [nights of real held-out bookings](../docs/BROWSER_MODEL.md#the-nights-of-the-first-page). `src/components/hotel/film.ts` decides who goes where and knows nothing about pixels. A picture that is not played (a reload, a link, Back, another size, less motion) always comes from its `put`, which starts from nothing. `painter.ts` draws it in layers, so that only what moves is drawn again. Where a short test finds that drawing is slow, or frames keep coming late, the backdrop is one flat picture and dusk moves in steps. The story keeps time either way, and `Stage.tsx` holds the controls. Opening a booking fetches the trained model, which runs in a [web worker](../docs/BROWSER_MODEL.md). The other pages are simulated. `src/services/sampleData.ts` plans activity for 400 travelers, seeded by UTC date. Only travelers with activity in the last 60 days appear. `samplePipelines.ts` does the same for the runs of the Airflow DAGs. `dbtTests.json` is the one real result: the 117 dbt tests from a run of `dbt_transform` on 10,000 generated events and two synthetic hotel bookings. Run `python -m scripts.check_warehouse` from the repository root to reproduce the checks.

- **Dark and light mode**: chosen in Settings, or follows the system
- **One menu** leads to every page and the assistant, on phone and desktop
- **Refresh**: pipelines, record counts, the search funnel and the latest events refresh every 5 to 30 seconds. Settings can change that or turn it off, except for the latest events
- **Assistant**: `Cmd+K` or `Ctrl+K`. On your own computer it asks the search assistant on port 8001 if that is running. Otherwise it answers from the sample data and says so

## Pages

| Page | Description |
|------|-------------|
| **The hotel** (`/`) | Night after night by itself or by hand: how many rooms to sell, one booking and its twin, and the answer for another house. `?booking=9-62&sold=159` opens a booking on a night with that many sold, and `?booking=9-62&sold=141&instead=159` one that the model sold, compared with 159 |
| **Dashboard** | The simulated week: funnel, latest events, top routes, users with a high demo score |
| **Search Analytics** | Funnel for the week or by day, top queries, user segments |
| **Users** | Demo scores in points based on idle days and unclicked searches, with search, segment and high-score filters |
| **User profile** | Score breakdown, recent search history, destination suggestions and activity |
| **Pipelines** | Schedule, latest run and run durations per DAG |
| **Metrics** | dbt test results, rows per table |
| **Settings** | Theme, refresh interval |

## Development

```bash
# Run linting
npm run lint

# Tests
npm test

# Build for production
npm run build
```
