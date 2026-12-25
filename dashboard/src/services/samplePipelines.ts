import type { DAG, DAGRun, PipelineMetrics } from '../types';
import { DAY, seededRandom } from './sampleData';

/**
 * The five DAGs in airflow/dags with their real schedules and descriptions. The runs are simulated:
 * each scheduled time in the last 7 days gives one run, and the tiles are counted from those runs.
 */
const MINUTE = 60 * 1000;

interface Schedule extends Omit<DAG, 'lastRun'> {
    /** Time between runs. UTC midnight, plus the offset, is one of the start times. */
    every?: number;
    offset?: number;
    /** Seconds, [shortest, longest] */
    duration: [number, number];
    failureRate: number;
}

const SCHEDULES: Schedule[] = [
    {
        dagId: 'searchflow_ingestion', description: 'Ingest events from sources to raw tables',
        schedule: '*/5 * * * *', every: 5 * MINUTE, duration: [6, 18], failureRate: 0.006,
        isPaused: false, tags: ['ingestion', 'searchflow'],
    },
    {
        dagId: 'searchflow_transformation', description: 'Run dbt transformations',
        schedule: '0 * * * *', every: 60 * MINUTE, duration: [32, 58], failureRate: 0.02,
        isPaused: false, tags: ['transformation', 'dbt', 'searchflow'],
    },
    {
        dagId: 'searchflow_reverse_etl', description: 'Sync marts to operational systems',
        schedule: '0 */6 * * *', every: 6 * 60 * MINUTE, duration: [14, 33], failureRate: 0.03,
        isPaused: false, tags: ['reverse-etl', 'searchflow'],
    },
    {
        dagId: 'searchflow_model_monitoring', description: 'Daily ML model drift monitoring with conditional retraining',
        schedule: '0 6 * * *', every: DAY, offset: 6 * 60 * MINUTE, duration: [41, 75], failureRate: 0.02,
        isPaused: false, tags: ['monitoring', 'ml'],
    },
    {
        dagId: 'searchflow_training', description: 'Weekly ML model retraining. Starts paused: it replaces the current models',
        schedule: '0 0 * * 0', duration: [0, 0], failureRate: 0,
        isPaused: true, tags: ['training', 'mlflow', 'searchflow'],
    },
];

/** Newest first. A paused DAG has no runs. */
function runsOf({ dagId, every, offset = 0, duration: [shortest, longest], failureRate }: Schedule, now: number): DAGRun[] {
    if (!every) return [];
    const runs: DAGRun[] = [];
    for (let start = Math.floor((now - offset) / every) * every + offset; start > now - 7 * DAY; start -= every) {
        // Seeded by the start time, so a run keeps its result and duration on every refresh
        const rng = seededRandom(start / MINUTE + dagId.length * 1e6);
        const duration = Math.round(shortest + rng() * (longest - shortest));
        const end = start + duration * 1000;
        const finished = end <= now;
        runs.push({
            dagId,
            runId: `scheduled__${new Date(start).toISOString()}`,
            state: !finished ? 'running' : rng() < failureRate ? 'failed' : 'success',
            startDate: new Date(start).toISOString(),
            endDate: finished ? new Date(end).toISOString() : undefined,
            duration: finished ? duration : Math.floor((now - start) / 1000),
        });
    }
    return runs;
}

export const dagRuns = (now = Date.now()): DAGRun[] => SCHEDULES.flatMap((s) => runsOf(s, now));

export const dags = (now = Date.now()): DAG[] => SCHEDULES.map((s) => ({
    dagId: s.dagId, description: s.description, schedule: s.schedule, isPaused: s.isPaused, tags: s.tags,
    lastRun: runsOf(s, now)[0],
}));

/** Finished runs only, so that successful and failed add up to the total */
export function pipelineMetrics(now = Date.now()): PipelineMetrics {
    const finished = dagRuns(now).filter((r) => r.state !== 'running');
    const failedRuns = finished.filter((r) => r.state === 'failed').length;
    return {
        totalRuns: finished.length,
        successfulRuns: finished.length - failedRuns,
        failedRuns,
        averageDuration: finished.reduce((sum, r) => sum + r.duration!, 0) / finished.length,
        lastRunTime: finished.map((r) => r.endDate!).sort().at(-1)!,
    };
}
