import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, renderHook, screen, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { UsersPage } from '../pages/UsersPage';
import { DashboardPage } from '../pages/DashboardPage';
import { usePipelineMetrics, usePipelineRuns, usePipelineStatus, useRecordCounts, useSearchFunnel } from '../hooks';
import { usePreferencesStore } from '../stores';
import { mockApi } from '../services';
import type { ShapFactor, User } from '../types';

vi.mock('../hooks/useReducedMotion', () => ({ useReducedMotion: () => true }));
vi.mock('../components/effects/ParticleField', () => ({ ParticleField: () => null }));
vi.mock('../components/globe/CityGlobe', () => ({ default: () => null }));
vi.mock('../services', () => ({
    mockApi: {
        getUsers: vi.fn(),
        getDags: vi.fn().mockResolvedValue([]),
        getDagRuns: vi.fn().mockResolvedValue([]),
        getPipelineMetrics: vi.fn().mockResolvedValue({ totalRuns: 0, successfulRuns: 0, failedRuns: 0, averageDuration: 0, lastRunTime: '' }),
        getRecordCounts: vi.fn().mockResolvedValue([]),
        getSearchFunnelData: vi.fn().mockResolvedValue([]),
        getRealtimeEvents: vi.fn().mockResolvedValue([]),
    },
}));

const factor = (featureLabel: string, value: number): ShapFactor => ({
    feature: featureLabel, featureLabel, value, direction: value >= 0 ? 'increases' : 'decreases',
});
const USER: User = {
    userId: 'user_1', segment: 'at_risk', lastActive: '2026-11-01T00:00:00Z',
    churnPrediction: { probability: 0.8, riskLevel: 'high', baseValue: 0.35, topFactors: [factor('Total stay nights', -0.129)] },
};

function makeClient() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: React.ReactNode }) => (
        <QueryClientProvider client={client}><MemoryRouter>{children}</MemoryRouter></QueryClientProvider>
    );
    return { client, wrapper };
}

beforeEach(() => {
    usePreferencesStore.setState({ refreshInterval: null });
    vi.mocked(mockApi.getUsers).mockResolvedValue([USER]);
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
