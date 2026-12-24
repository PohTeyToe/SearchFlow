import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query';
import { SearchAnalyticsPage } from '../pages/SearchAnalyticsPage';
import { DashboardPage } from '../pages/DashboardPage';
import { AnimatedFunnel } from '../components/charts/AnimatedFunnel';
import { mockApi } from '../services';
import { summarizeFunnel } from '../utils/funnel';
import type { SearchFunnelData } from '../types';

vi.mock('../hooks/useReducedMotion', () => ({ useReducedMotion: () => true }));
vi.mock('../components/effects/ParticleField', () => ({ ParticleField: () => null }));
vi.mock('../components/globe/CityGlobe', () => ({ default: () => null }));
vi.mock('../services', () => ({
    mockApi: {
        getSearchFunnelData: vi.fn(),
        getTopQueries: vi.fn().mockResolvedValue([]),
        getUserSegments: vi.fn().mockResolvedValue([]),
        getDags: vi.fn().mockResolvedValue([]),
        getUsers: vi.fn().mockResolvedValue([]),
        getRealtimeEvents: vi.fn().mockResolvedValue([]),
    },
}));

const getFunnel = vi.mocked(mockApi.getSearchFunnelData);

const day = (date: string, searches: number, clicks: number, conversions: number): SearchFunnelData => ({
    date, searches, clicks, conversions, clickThroughRate: 0, conversionRate: 0,
});

// Dec 18-24. 750 searches, 225 clicks, 28 bookings.
const WEEK = [
    day('2026-12-18', 100, 30, 4),
    day('2026-12-19', 120, 36, 5),
    day('2026-12-20', 90, 27, 3),
    day('2026-12-21', 110, 33, 4),
    day('2026-12-22', 130, 39, 6),
    day('2026-12-23', 150, 45, 5),
    day('2026-12-24', 50, 15, 1),
];
// One day later the 18th drops out and the 25th comes in. 850 searches, 275 clicks, 44 bookings.
const NEXT_WEEK = [...WEEK.slice(1), day('2026-12-25', 200, 80, 20)];
const EMPTY_WEEK = WEEK.map((d) => day(d.date, 0, 0, 0));

function renderPage(page: React.ReactElement) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
        <QueryClientProvider client={client}>
            <MemoryRouter>{page}</MemoryRouter>
        </QueryClientProvider>
    );
    return client;
}

const pageText = () => document.body.textContent ?? '';

beforeEach(() => { getFunnel.mockReset(); });
afterEach(() => { onlineManager.setOnline(true); });

describe('Search Analytics funnel', () => {
    it('shows no figures while the first response is pending', () => {
        getFunnel.mockReturnValue(new Promise(() => {}));
        renderPage(<SearchAnalyticsPage />);
        expect(screen.getByText('Loading search data…')).toBeInTheDocument();
        expect(screen.getAllByText('—')).toHaveLength(3);
        expect(pageText()).not.toMatch(/NaN|0\.0%|drop-off/);
    });

    it('shows the exact totals, rates and drop-offs', async () => {
        getFunnel.mockResolvedValue(WEEK);
        renderPage(<SearchAnalyticsPage />);
        expect(await screen.findByText('30.0%')).toBeInTheDocument(); // 225 / 750
        expect(screen.getByText('3.7%')).toBeInTheDocument(); // 28 / 750, not 28 / 225 = 12.4%
        expect(screen.getByText('Search-to-Booking Rate')).toBeInTheDocument();
        expect(screen.getAllByText('750')).toHaveLength(2);
        expect(screen.getByText('70% drop-off')).toBeInTheDocument(); // 525 / 750
        expect(screen.getByText('88% drop-off')).toBeInTheDocument(); // 197 / 225
    });

    it('moves every figure together when the 7-day window rolls over', async () => {
        getFunnel.mockResolvedValueOnce(WEEK).mockResolvedValueOnce(NEXT_WEEK);
        const client = renderPage(<SearchAnalyticsPage />);
        await screen.findByText('3.7%');
        await act(() => client.invalidateQueries({ queryKey: ['search-funnel'] }));
        expect(await screen.findByText('5.2%')).toBeInTheDocument(); // 44 / 850
        expect(screen.getByText('32.4%')).toBeInTheDocument(); // 275 / 850
        expect(screen.getByText('68% drop-off')).toBeInTheDocument(); // 575 / 850
        expect(screen.getByText('84% drop-off')).toBeInTheDocument(); // 231 / 275
        expect(pageText()).not.toMatch(/3\.7%|30\.0%|750/);
    });

    it('says there were no searches instead of dividing by zero', async () => {
        getFunnel.mockResolvedValue(EMPTY_WEEK);
        renderPage(<SearchAnalyticsPage />);
        expect(await screen.findByText('No searches recorded in the last 7 days')).toBeInTheDocument();
        expect(screen.getByText('0')).toBeInTheDocument();
        expect(screen.getAllByText('—')).toHaveLength(2);
        expect(pageText()).not.toMatch(/NaN|drop-off/);
    });

    it('reports a failed load, and keeps old figures with a warning when a refresh fails', async () => {
        getFunnel.mockRejectedValueOnce(new Error('down'));
        const client = renderPage(<SearchAnalyticsPage />);
        expect(await screen.findByText('Search data could not be loaded')).toBeInTheDocument();
        getFunnel.mockResolvedValueOnce(WEEK).mockRejectedValueOnce(new Error('down'));
        await act(() => client.refetchQueries({ queryKey: ['search-funnel'] }));
        await screen.findByText('3.7%');
        await waitFor(() => expect(screen.queryByText(/could not be refreshed/)).not.toBeInTheDocument());
        await act(() => client.refetchQueries({ queryKey: ['search-funnel'] }));
        expect(await screen.findByText(/could not be refreshed/)).toBeInTheDocument();
        expect(screen.getByText('3.7%')).toBeInTheDocument();
    });
});

describe('offline', () => {
    it('warns that figures on screen may be old', async () => {
        getFunnel.mockResolvedValue(WEEK);
        const client = renderPage(<SearchAnalyticsPage />);
        await screen.findByText('3.7%');
        expect(screen.queryByText(/You are offline/)).not.toBeInTheDocument();
        act(() => {
            onlineManager.setOnline(false);
            // Stays pending while offline, so it is not awaited
            void client.refetchQueries({ queryKey: ['search-funnel'] });
        });
        expect(await screen.findByText(/You are offline/)).toBeInTheDocument();
        expect(screen.getByText('3.7%')).toBeInTheDocument();
    });

    it('does not claim to be loading when nothing can load', async () => {
        onlineManager.setOnline(false);
        renderPage(<SearchAnalyticsPage />);
        expect(await screen.findByText('Search data could not be loaded')).toBeInTheDocument();
        expect(getFunnel).not.toHaveBeenCalled();
    });
});

describe('booking target', () => {
    it.each([
        [6, 0, 1], // 0.48 bookings rounds up to 1, so 0 bookings does not meet it
        [106, 8, 1], // 7.5%
        [100, 8, 0],
        [0, 0, 0],
    ])('%i searches and %i bookings is %i short', (searches, conversions, short) => {
        expect(summarizeFunnel([day('2026-12-24', searches, conversions, conversions)]).bookingShortfall).toBe(short);
    });
});

describe('Dashboard headline', () => {
    it('shows no money or fake trend while loading', () => {
        getFunnel.mockReturnValue(new Promise(() => {}));
        renderPage(<DashboardPage />);
        expect(screen.getAllByText('Loading search data…').length).toBeGreaterThan(0);
        expect(pageText()).not.toMatch(/\$0|NaN|0\.0%/);
    });

    it('explains the headline as the gap to the 8% target', async () => {
        getFunnel.mockResolvedValue(WEEK);
        renderPage(<DashboardPage />);
        // 8% of 750 = 60 bookings, 60 - 28 = 32, 32 x $450 = $14,400
        expect(await screen.findByText('$14,400')).toBeInTheDocument();
        expect(screen.getByText(/^32 bookings short of an 8% search-to-booking target/)).toBeInTheDocument();
        expect(pageText()).not.toContain('abandoned searches');
    });

    it('does not turn an empty week into $0 at risk', async () => {
        getFunnel.mockResolvedValue(EMPTY_WEEK);
        renderPage(<DashboardPage />);
        expect((await screen.findAllByText('No searches recorded in the last 7 days')).length).toBeGreaterThan(0);
        expect(pageText()).not.toMatch(/\$0|NaN/);
    });
});

describe('AnimatedFunnel', () => {
    const steps = (a: number, b: number, c: number) => [
        { label: 'Searches', value: a, color: 'red' },
        { label: 'Clicks', value: b, color: 'red' },
        { label: 'Conversions', value: c, color: 'red' },
    ];

    it('omits the change after a step with no volume', () => {
        render(<AnimatedFunnel steps={steps(750, 0, 0)} />);
        expect(screen.getByText('100% drop-off')).toBeInTheDocument();
        expect(screen.getAllByText(/drop-off/)).toHaveLength(1);
    });

    it('never rounds a surviving step up to a 100% drop-off', () => {
        render(<AnimatedFunnel steps={steps(1000, 1000, 1)} />);
        expect(screen.getByText('0% drop-off')).toBeInTheDocument();
        expect(screen.getByText('>99% drop-off')).toBeInTheDocument();
    });

    it('describes several clicks per search as an increase', () => {
        render(<AnimatedFunnel steps={steps(100, 120, 12)} />);
        expect(screen.getByText('20% more than searches')).toBeInTheDocument();
        expect(screen.getByText('90% drop-off')).toBeInTheDocument();
    });
});
