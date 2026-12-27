import React from 'react';
import { MainLayout } from '../components/layout';
import { MetricNumber } from '../components/motion/MetricNumber';
import { LoadingRows } from '../components/ui/Notice';
import { usePipelineStatus, usePipelineRuns, usePipelineMetrics } from '../hooks';
import type { DAG, DAGRun } from '../types';
import { formatShare } from '../utils';

/** Finished runs shown on each belt */
const ON_BELT = 14;

const ago = (isoDate: string) => {
    const mins = Math.floor((Date.now() - new Date(isoDate).getTime()) / 60000);
    if (mins < 1) return 'Just now';
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    return hrs < 24 ? `${hrs}h ago` : `${Math.floor(hrs / 24)}d ago`;
};

/** The belt behind the wall: one case per finished run, as tall as the run was long. A failed one is set aside below. */
const RunBelt: React.FC<{ runs: DAGRun[]; running: boolean }> = ({ runs, running }) => {
    const longest = Math.max(1, ...runs.map((r) => r.duration ?? 0));
    const step = 30;
    // Room below the belt only when something was set aside there
    const depth = runs.some((r) => r.state === 'failed') ? 104 : 78;
    return (
        <svg className="run-belt" viewBox={`0 0 ${ON_BELT * step + 34} ${depth}`} role="img"
            aria-label={`Last ${runs.length} finished runs, longest ${Math.round(longest)} seconds, ${runs.filter((r) => r.state === 'failed').length} failed`}>
            <rect className="run-track" x="0" y="66" width={ON_BELT * step + 34} height="9" />
            {runs.map((run, i) => {
                const x = (ON_BELT - runs.length + i) * step + 3;
                const h = 16 + ((run.duration ?? 0) / longest) * 38;
                const failed = run.state === 'failed';
                return (
                    <g key={run.runId} className={failed ? 'run failed' : 'run'} transform={failed ? `translate(${x + 1} 82) rotate(-7)` : `translate(${x} ${66 - h})`}>
                        <title>{`${Math.round(run.duration ?? 0)}s, ${run.state}, ${ago(run.startDate)}`}</title>
                        {failed ? <rect width="24" height="17" rx="3" /> : <><path d="M8 1v-4h8v4" /><rect width="24" height={h} rx="3" /></>}
                        {failed && <path className="cross" d="m8 4 8 9M16 4l-8 9" />}
                    </g>
                );
            })}
            {running && <rect className="run-now" x={ON_BELT * step + 4} y="34" width="24" height="32" rx="3" />}
        </svg>
    );
};

const Lane: React.FC<{ dag: DAG; runs?: DAGRun[] }> = ({ dag, runs }) => {
    const state = dag.isPaused ? 'paused' : dag.lastRun?.state || 'pending';
    const finished = (runs ?? [])
        .filter((r) => r.dagId === dag.dagId && r.endDate)
        .sort((a, b) => new Date(a.startDate).getTime() - new Date(b.startDate).getTime())
        .slice(-ON_BELT);

    return (
        <li className={`lane-row ${state}`}>
            <div>
                <h3>{dag.dagId.replace('searchflow_', '').replace(/_/g, ' ')} <span className={`state ${state}`}>{state}</span></h3>
                <p>{dag.description}</p>
                <p className="tags">{dag.tags.map((tag) => <span key={tag}>{tag}</span>)}</p>
            </div>
            <div className="lane-belt">
                <span className="label">Run durations</span>
                {finished.length >= 2
                    ? <RunBelt runs={finished} running={state === 'running'} />
                    : <p className="lane-empty">{!runs ? '—' : dag.isPaused ? 'No runs' : 'Not enough runs'}</p>}
            </div>
            <p className="lane-when">
                <span className="font-mono">{dag.schedule}</span>
                <span>{dag.lastRun ? ago(dag.lastRun.startDate) : dag.isPaused ? 'Waiting to be started' : 'Never'}</span>
            </p>
        </li>
    );
};

export const PipelinesPage: React.FC = () => {
    const { data: dags } = usePipelineStatus();
    const { data: runs } = usePipelineRuns();
    const { data: metrics } = usePipelineMetrics();

    // A rate needs at least one run; 0 runs is "no data", not 0% success
    const successRate = metrics && metrics.totalRuns > 0
        ? (metrics.successfulRuns / metrics.totalRuns) * 100
        : undefined;
    const latest = (state: DAGRun['state']) => (dags ? dags.filter((d) => d.lastRun?.state === state).length : '—');

    return (
        <MainLayout
            title="Pipelines"
            subtitle="Airflow DAGs and their last 7 days of runs"
            picture="belt"
            figures={
                <div className="figures">
                    <p>
                        <span className="label">Pipeline Health</span>
                        <strong><MetricNumber value={successRate} format={(n) => formatShare(n, 100, 0)} /></strong>
                        <small>{metrics?.totalRuns === 0 ? 'no runs recorded' : 'success rate'}</small>
                    </p>
                    <p><span className="label">Finished Runs</span><strong><MetricNumber value={metrics?.totalRuns} /></strong></p>
                    <p><span className="label">Successful</span><strong><MetricNumber value={metrics?.successfulRuns} /></strong></p>
                    <p><span className="label">Failed</span><strong><MetricNumber value={metrics?.failedRuns} /></strong></p>
                    <p>
                        <span className="label">Avg Duration</span>
                        <strong><MetricNumber value={metrics && metrics.totalRuns > 0 ? metrics.averageDuration : undefined} format={(n) => `${Math.round(n)}s`} /></strong>
                    </p>
                </div>
            }
        >
            <h2>The belts behind the wall</h2>
            <p className="lead">
                One case for each finished run, newest on the right. A taller case took longer, and a failed run lies below its belt.
            </p>
            <div className="latest">
                <span>Latest run of each pipeline</span>
                <b className="running">{latest('running')} running</b>
                <b className="success">{latest('success')} success</b>
                <b className="failed">{latest('failed')} failed</b>
            </div>
            {dags
                ? <ul className="lanes">{dags.map((dag) => <Lane key={dag.dagId} dag={dag} runs={runs} />)}</ul>
                : <LoadingRows label="Loading pipelines" rows={5} />}
        </MainLayout>
    );
};
