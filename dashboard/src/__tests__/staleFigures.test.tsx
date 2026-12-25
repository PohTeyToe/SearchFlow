import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, renderHook, screen, act } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query';
import { UsersPage } from '../pages/UsersPage';
import { UserProfilePage } from '../pages/UserProfilePage';
import { PipelinesPage } from '../pages/PipelinesPage';
import { DashboardPage } from '../pages/DashboardPage';
import { LiveEventsFeed } from '../components/dashboard/LiveEventsFeed';
import { usePipelineMetrics, usePipelineRuns, usePipelineStatus, useRecordCounts, useSearchFunnel } from '../hooks';
import { usePreferencesStore } from '../stores';
import { mockApi } from '../services';
import type { DAG, ShapFactor, User } from '../types';

vi.mock('../hooks/useReducedMotion', () => ({ useReducedMotion: () => true }));
vi.mock('../components/effects/ParticleField', () => ({ ParticleField: () => null }));
vi.mock('../components/globe/CityGlobe', () => ({ default: () => null }));
vi.mock('../services', () => ({
    mockApi: {
        getUsers: vi.fn(),
        getUserProfile: vi.fn(),
        getDags: vi.fn(),
        getDagRuns: vi.fn().mockResolvedValue([]),
        getPipelineMetrics: vi.fn().mockResolvedValue({ totalRuns: 0, successfulRuns: 0, failedRuns: 0, averageDuration: 0, lastRunTime: '' }),
        getRecordCounts: vi.fn().mockResolvedValue([]),
        getSearchFunnelData: vi.fn().mockResolvedValue([]),
        getRealtimeEvents: vi.fn(),
    },
}));
const api = vi.mocked(mockApi);

const factor = (featureLabel: string, value: number): ShapFactor => ({
    feature: featureLabel, featureLabel, value, direction: value >= 0 ? 'increases' : 'decreases',
});
const USER: User = {
    userId: 'user_1', segment: 'at_risk', lastActive: '2026-11-01T00:00:00Z',
    churnPrediction: { probability: 0.8, riskLevel: 'high', baseValue: 0.35, topFactors: [factor('Total stay nights', -0.129)] },
};

function makeClient(path = '/') {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: React.ReactNode }) => (
        <QueryClientProvider client={client}><MemoryRouter initialEntries={[path]}>{children}</MemoryRouter></QueryClientProvider>
    );
    return { client, wrapper };
}
const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date('2026-12-24T12:00:00Z') });
    usePreferencesStore.setState({ refreshInterval: null });
    api.getUsers.mockResolvedValue([USER]);
    api.getDags.mockResolvedValue([]);
    api.getRealtimeEvents.mockReset().mockResolvedValue([]);
});
afterEach(() => {
    onlineManager.setOnline(true);
    vi.useRealTimers();
});

describe('figures that stop updating', () => {
    it('warns offline on a page that never polls, and clears when back online', async () => {
        render(<UsersPage />, { wrapper: makeClient().wrapper });
        await screen.findByText('Showing 1 of 1 users');
        expect(screen.queryByText(/out of date/)).not.toBeInTheDocument();
        act(() => onlineManager.setOnline(false));
        expect(screen.getByText('You are offline. Figures may be missing or out of date.')).toHaveClass('text-[var(--warning-text)]');
        await act(async () => onlineManager.setOnline(true));
        await advance(100);
        expect(screen.queryByText(/out of date/)).not.toBeInTheDocument();
    });

    it('keeps counting the age of the last live events while offline', async () => {
        api.getRealtimeEvents.mockResolvedValue([{ type: 'search', message: 'event', timestamp: '2026-12-24T11:59:52Z' }]);
        render(<LiveEventsFeed />, { wrapper: makeClient().wrapper });
        await screen.findByText('8s ago');
        act(() => onlineManager.setOnline(false));
        await advance(6000); // the paused poll itself causes one last render
        await advance(10 * 60000);
        expect(screen.getByText('10m ago')).toBeInTheDocument();
        await advance(3 * 3600000);
        expect(screen.getByText('3h ago')).toBeInTheDocument();
    });

    it.each([['Users', '/users', UsersPage], ['Profile', '/users/user_1', UserProfilePage]])('keeps counting last-active ages on %s', async (_name, path, Page) => {
        const seen = { ...USER, lastActive: '2026-12-24T10:00:00Z' };
        api.getUsers.mockResolvedValue([seen]);
        api.getUserProfile.mockResolvedValue({ ...seen, shapValues: [], searchHistory: [], recommendations: [], activityEvents: [] });
        render(<Routes><Route path="/users/:userId?" element={<Page />} /></Routes>, { wrapper: makeClient(path).wrapper });
        await screen.findByText(/2h ago/);
        await advance(3 * 3600000);
        expect(screen.getByText(/5h ago/)).toBeInTheDocument();
    });

    it('keeps counting pipeline ages with auto-refresh disabled', async () => {
        usePreferencesStore.setState({ refreshInterval: 0 });
        const dag: DAG = {
            dagId: 'searchflow_ingestion', description: 'd', isPaused: false, schedule: '0 * * * *', tags: [],
            lastRun: { dagId: 'searchflow_ingestion', runId: 'r', state: 'success', startDate: '2026-12-24T11:59:50Z' },
        };
        api.getDags.mockResolvedValue([dag]);
        render(<PipelinesPage />, { wrapper: makeClient().wrapper });
        await screen.findByText('Just now');
        await advance(5 * 60000);
        expect(screen.getByText('5m ago')).toBeInTheDocument();
    });

    it('does not call a feed that never loaded live again during each retry', async () => {
        api.getRealtimeEvents.mockRejectedValue(new Error('down'));
        const { client, wrapper } = makeClient();
        render(<LiveEventsFeed />, { wrapper });
        await screen.findByText('Events could not be loaded');
        api.getRealtimeEvents.mockReturnValue(new Promise(() => {}));
        act(() => { void client.refetchQueries({ queryKey: ['realtimeEvents'] }); });
        await advance(100);
        expect(screen.getByText('Events could not be loaded')).toBeInTheDocument();
    });
});

describe('Settings refresh interval', () => {
    it('reaches every polling hook', () => {
        const { client, wrapper } = makeClient();
        const intervals = () => client.getQueryCache().getAll()
            .map((query) => (query.observers[0].options as { refetchInterval?: number | false }).refetchInterval);
        renderHook(() => { usePipelineStatus(); usePipelineRuns(); usePipelineMetrics(); useRecordCounts(); useSearchFunnel(); }, { wrapper });
        expect(intervals()).toEqual([5000, 10000, 10000, 15000, 30000]);
        act(() => usePreferencesStore.setState({ refreshInterval: 60000 }));
        expect(intervals()).toEqual(Array(5).fill(60000));
        act(() => usePreferencesStore.setState({ refreshInterval: 0 }));
        expect(intervals()).toEqual(Array(5).fill(false));
    });
});

describe('top churn factor', () => {
    it.each([['Users', UsersPage], ['Dashboard', DashboardPage]])('%s says which way it pushes the risk', async (_name, Page) => {
        render(<Page />, { wrapper: makeClient().wrapper });
        expect(await screen.findByText('Total stay nights: decreases risk')).toBeInTheDocument();
    });
});
