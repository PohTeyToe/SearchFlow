import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, renderHook, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MetricsPage } from '../pages/MetricsPage';
import { PipelinesPage } from '../pages/PipelinesPage';
import { SettingsPage } from '../pages/SettingsPage';
import { LiveEventsFeed } from '../components/dashboard/LiveEventsFeed';
import { useRefreshInterval } from '../hooks/useRefreshInterval';
import { usePreferencesStore, useThemeStore } from '../stores';
import { mockApi } from '../services';
import type { DAG, DataQualityMetric, PipelineMetrics } from '../types';

vi.mock('../hooks/useReducedMotion', () => ({ useReducedMotion: () => true }));
vi.mock('../services', () => ({
    mockApi: {
        getQualityMetrics: vi.fn(),
        getRecordCounts: vi.fn().mockResolvedValue([]),
        getDags: vi.fn(),
        getDagRuns: vi.fn().mockResolvedValue([]),
        getPipelineMetrics: vi.fn(),
        getRealtimeEvents: vi.fn(),
    },
}));
const api = vi.mocked(mockApi);

function renderPage(page: React.ReactElement) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
        <QueryClientProvider client={client}>
            <MemoryRouter>{page}</MemoryRouter>
        </QueryClientProvider>
    );
    return client;
}

const passing = (n: number): DataQualityMetric[] =>
    Array.from({ length: n }, (_, i) => ({ testName: `ok_${i}`, model: 'm', status: 'pass', executionTime: 0.1 }));
const FAILING: DataQualityMetric = {
    testName: 'unique_combination_mart_recommendations_user_id_recommended_destination',
    model: 'mart_recommendations', status: 'fail', executionTime: 0.1, message: '2 duplicate rows found',
};

const dag: DAG = { dagId: 'searchflow_ingestion', description: 'd', isPaused: false, schedule: '0 * * * *', tags: [] };
const metrics = (totalRuns: number, successfulRuns: number): PipelineMetrics => ({
    totalRuns, successfulRuns, failedRuns: totalRuns - successfulRuns, averageDuration: 0, lastRunTime: '',
});

beforeEach(() => {
    localStorage.clear();
    usePreferencesStore.setState({ refreshInterval: null });
    api.getDags.mockResolvedValue([dag]);
});

describe('Metrics page', () => {
    it('distinguishes simulated rows from the saved dbt test run', async () => {
        api.getQualityMetrics.mockResolvedValue(passing(1));
        renderPage(<MetricsPage />);
        expect(await screen.findByText('Simulated record count')).toBeInTheDocument();
        expect(screen.getByText(/Saved dbt run.*Record Counts table/)).toBeInTheDocument();
    });

    it('puts the failing test first, in full, with its reason', async () => {
        api.getQualityMetrics.mockResolvedValue([...passing(299), FAILING]);
        renderPage(<MetricsPage />);
        expect(await screen.findByText('1 failing')).toBeInTheDocument();
        expect(screen.getByText('299 passing, 1 failing')).toBeInTheDocument();
        expect(screen.getByText('99.7%')).toBeInTheDocument();
        const firstRow = screen.getAllByRole('row')[1];
        expect(firstRow).toHaveTextContent(FAILING.testName);
        expect(firstRow).toHaveTextContent('2 duplicate rows found');
    });

    it('does not call an empty run a 0% pass rate', async () => {
        api.getQualityMetrics.mockResolvedValue([]);
        renderPage(<MetricsPage />);
        expect((await screen.findAllByText('No test results')).length).toBeGreaterThan(0);
        expect(document.body.textContent).not.toContain('0.0%');
    });
});

describe('Pipelines page', () => {
    it('shows no rate and no invented trend without runs', async () => {
        api.getPipelineMetrics.mockResolvedValue(metrics(0, 0));
        renderPage(<PipelinesPage />);
        expect(await screen.findByText('no runs recorded')).toBeInTheDocument();
        expect(await screen.findByText('Not enough runs')).toBeInTheDocument();
        expect(screen.getByText('Latest run of each pipeline')).toBeInTheDocument();
        expect(document.body.textContent).not.toMatch(/NaN|0%/);
    });

    it('does not report 0 failed before the pipelines have loaded', () => {
        api.getDags.mockReturnValue(new Promise(() => {}));
        api.getPipelineMetrics.mockReturnValue(new Promise(() => {}));
        renderPage(<PipelinesPage />);
        expect(screen.getByText('— failed')).toBeInTheDocument();
        expect(screen.getByText('— success')).toBeInTheDocument();
    });

    it('never rounds a failure away', async () => {
        api.getPipelineMetrics.mockResolvedValue(metrics(1000, 999));
        renderPage(<PipelinesPage />);
        expect(await screen.findByText('>99%')).toBeInTheDocument();
    });
});

describe('Live events', () => {
    it('merges overlapping polls newest first', async () => {
        const at = (seconds: number) => new Date(Date.now() - seconds * 1000).toISOString();
        const older = { type: 'search', message: 'event A', timestamp: at(50) };
        const newer = { type: 'click', message: 'event B', timestamp: at(20) };
        api.getRealtimeEvents
            .mockResolvedValueOnce([older])
            .mockResolvedValueOnce([older, newer]);
        const client = renderPage(<LiveEventsFeed />);
        await screen.findByText('event A');
        await act(() => client.refetchQueries({ queryKey: ['realtimeEvents'] }));
        await screen.findByText('event B');
        expect(screen.getAllByText(/^event /).map((el) => el.textContent)).toEqual(['event B', 'event A']);
    });
});

describe('Settings', () => {
    it('applies the chosen refresh interval to polling hooks and remembers it', async () => {
        renderPage(<SettingsPage />);
        const { result } = renderHook(() => useRefreshInterval(5000));
        expect(result.current).toBe(5000);
        const select = screen.getByLabelText('Auto-refresh interval');

        fireEvent.change(select, { target: { value: '60000' } });
        await waitFor(() => expect(result.current).toBe(60000));
        fireEvent.change(select, { target: { value: '0' } });
        await waitFor(() => expect(result.current).toBe(false));
        expect(JSON.parse(localStorage.getItem('searchflow-preferences')!).state.refreshInterval).toBe(0);
        expect(screen.queryByText('Notifications')).not.toBeInTheDocument();
    });

    it('restores a saved light theme after a reload', async () => {
        useThemeStore.setState({ theme: 'dark', resolvedTheme: 'dark' });
        localStorage.setItem('searchflow-theme', JSON.stringify({ state: { theme: 'light', sidebarCollapsed: false }, version: 0 }));
        await act(async () => { await useThemeStore.persist.rehydrate(); });
        expect(useThemeStore.getState()).toMatchObject({ theme: 'light', resolvedTheme: 'light' });
    });
});
