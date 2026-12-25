# SearchFlow Dashboard

A modern React + TypeScript dashboard for monitoring the SearchFlow analytics platform.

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

| Technology | Purpose |
|------------|---------|
| **React 18** | UI framework |
| **TypeScript 5.6** | Type safety |
| **Vite** | Build tooling |
| **Tailwind CSS** | Styling |
| **Zustand** | State management |
| **React Query** | Data fetching |
| **Recharts** | Visualizations |
| **Lucide React** | Icons |
| **Framer Motion** | Animations |

## Project Structure

```
src/
├── components/
│   ├── ui/           # 15 primitive components (Button, Card, Modal, etc.)
│   ├── charts/       # 7 chart components (LineChart, FunnelChart, etc.)
│   ├── layout/       # 4 layout components (Sidebar, Header, MainLayout)
│   ├── pipeline/     # 5 pipeline components (DAGCard, PipelineStatus)
│   ├── metrics/      # 4 metrics components (StatCard, DataQualityPanel)
│   ├── search/       # 3 search components (SearchInput, ResultsTable)
│   └── monitoring/   # 3 drift monitoring components + tests
├── pages/            # One file per page
├── stores/           # Zustand stores
├── hooks/            # React Query hooks for data fetching
├── services/         # Simulated data and the API the pages call
├── types/            # TypeScript type definitions
└── utils/            # Utility functions (formatting, styling)
```

## Features

The dashboard runs without a backend. `src/services/sampleData.ts` simulates 400 travelers and what they did in the last 60 days, and every page counts from that list. `samplePipelines.ts` does the same for the runs of the Airflow DAGs. `dbtTests.json` is the one real result: the 117 dbt tests from a run of `dbt_transform` on 10,000 generated events.

- **Dark and light mode**: system preference or manual choice
- **Phone and desktop**: the navigation becomes a menu panel on small screens
- **Refresh**: pipelines, record counts, the search funnel and the latest events refresh every 5 to 30 seconds. Settings can change that or turn it off, except for the latest events
- **Assistant**: `Cmd+K` or `Ctrl+K`. On your own computer it asks the search assistant on port 8001 if that is running. Otherwise it answers from the sample data and says so

## Pages

| Page | Description |
|------|-------------|
| **Dashboard** | Headline figures, booking funnel, latest events, top routes, users at risk |
| **Search Analytics** | Funnel, top queries, user segments |
| **Users** | Churn scores with search and segment filters |
| **User profile** | Churn factors, search history, recommendations, activity |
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
