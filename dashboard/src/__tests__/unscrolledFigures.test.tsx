import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DashboardPage } from '../pages/DashboardPage';
import { AnimatedFunnel } from '../components/charts/AnimatedFunnel';
import { funnelByDay } from '../services/sampleData';
import { summarizeFunnel } from '../utils/funnel';

vi.mock('../components/effects/ParticleField', () => ({ ParticleField: () => null }));
vi.mock('../components/globe/CityGlobe', () => ({ default: () => null }));

// The IntersectionObserver in setup.ts never reports anything: nothing here has been scrolled into view

const originalMatchMedia = window.matchMedia;
const setReducedMotion = (matches: boolean) => {
    window.matchMedia = (query) => ({ ...originalMatchMedia(query), matches });
};

beforeEach(() => { vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-27T12:00:00Z')); });
afterEach(() => {
    vi.restoreAllMocks();
    window.matchMedia = originalMatchMedia;
});

describe('figures below the fold', () => {
    it.each([['on', false], ['reduced', true]])('shows the counted funnel, motion %s', async (_, reduced) => {
        setReducedMotion(reduced);
        render(
            <QueryClientProvider client={new QueryClient()}>
                <MemoryRouter><DashboardPage /></MemoryRouter>
            </QueryClientProvider>
        );
        const { searches, clicks, conversions } = summarizeFunnel(funnelByDay());
        expect(conversions).toBeGreaterThan(0);
        for (const [label, value] of [['Searches', searches], ['Clicks', clicks], ['Bookings', conversions]] as const) {
            const row = (await screen.findByText(label)).parentElement!;
            expect(within(row).getByText(value.toLocaleString())).toBeInTheDocument();
        }
        expect(screen.getByText('users at high cancellation risk')).toBeInTheDocument();
    });

    it('draws the funnel bars without scrolling when motion is reduced', async () => {
        setReducedMotion(true);
        const { container } = render(<AnimatedFunnel steps={[
            { label: 'Searches', value: 100, color: 'red' },
            { label: 'Bookings', value: 25, color: 'red' },
        ]} />);
        const widths = () => [...container.querySelectorAll<HTMLElement>('[style*="background-color"]')].map((bar) => bar.style.width);
        await waitFor(() => expect(widths()).toEqual(['100%', '25%']));
    });
});
