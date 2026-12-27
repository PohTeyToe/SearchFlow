import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { UsersPage } from '../pages/UsersPage';
import { UserProfilePage } from '../pages/UserProfilePage';
import { ChurnBadge } from '../components/users/ChurnBadge';
import { RiskGauge } from '../components/charts/RiskGauge';
import { mockApi } from '../services';
import { churnRiskLevel } from '../utils';
import type { User, UserProfile, UserSegment2 } from '../types';

vi.mock('../hooks/useReducedMotion', () => ({ useReducedMotion: () => true }));
vi.mock('../services', () => ({ mockApi: { getUsers: vi.fn(), getUserProfile: vi.fn() } }));
const getUsers = vi.mocked(mockApi.getUsers);
const getProfile = vi.mocked(mockApi.getUserProfile);

const HOUR = 3600000;
const ago = (hours: number) => new Date(Date.now() - hours * HOUR).toISOString();

const user = (userId: string, segment: UserSegment2, probability: number, hoursIdle: number): User => ({
    userId,
    segment,
    lastActive: ago(hoursIdle),
    riskScore: { score: probability, riskLevel: churnRiskLevel(probability), topFactors: [], baseValue: 0.4 },
});

const USERS = [
    user('user_1', 'high_value', 0.1, 30),
    user('user_2', 'at_risk', 0.8, 24 * 40),
    user('user_3', 'at_risk', 0.7, 24 * 35),
];

const PROFILE: UserProfile = {
    ...user('user_2', 'at_risk', 0.8, 24 * 40 + 1),
    riskScore: { score: 0.8, riskLevel: 'high', baseValue: 0.4,
        topFactors: [{ feature: 'inactivity', featureLabel: '40 days idle', value: 0.4, direction: 'increases' }] },
    totals: { searches: 12, clicks: 2, bookings: 1, daysIdle: 40 },
    searchHistory: [
        { query: 'older search', timestamp: ago(24 * 41), resultsCount: 9, clicked: false },
        { query: 'newer search', timestamp: ago(24 * 40 + 1), resultsCount: 9, clicked: true },
        { query: 'oldest search', timestamp: ago(24 * 42), resultsCount: 9, clicked: false },
    ],
    recommendations: [],
    activityEvents: [
        { type: 'search', description: 'older event', timestamp: ago(24 * 41) },
        { type: 'booking', description: 'newer event', timestamp: ago(24 * 40 + 1) },
    ],
};

function renderAt(path: string) {
    render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
            <MemoryRouter initialEntries={[path]}>
                <Routes>
                    <Route path="/users" element={<UsersPage />} />
                    <Route path="/users/:userId" element={<UserProfilePage />} />
                </Routes>
            </MemoryRouter>
        </QueryClientProvider>
    );
}

const stat = (label: string) => screen.getByText(label).parentElement!.parentElement!;

beforeEach(() => {
    getUsers.mockReset().mockResolvedValue(USERS);
    getProfile.mockReset().mockResolvedValue(PROFILE);
});

describe('Users page', () => {
    it('counts and labels the filtered rows', async () => {
        renderAt('/users');
        expect(await screen.findByText('3 of 3 users')).toBeInTheDocument();
        expect(screen.getByText('67% of total')).toBeInTheDocument(); // user_2 and user_3 at 0.7

        fireEvent.click(screen.getByRole('button', { name: 'Inactive' }));
        expect(screen.getByText('2 of 3 users')).toBeInTheDocument();

        fireEvent.change(screen.getByPlaceholderText('Search users...'), { target: { value: ' user_1 ' } });
        expect(screen.getByText('0 of 3 users')).toBeInTheDocument();
        expect(screen.getByText('No Inactive users match "user_1". Other segments have 1.')).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
        expect(screen.getByText('3 of 3 users')).toBeInTheDocument();
    });

    it('can show only high scores, and says so when a segment has none', async () => {
        renderAt('/users');
        await screen.findByText('3 of 3 users');
        fireEvent.click(screen.getByRole('checkbox', { name: 'High score only' }));
        expect(screen.getByText('2 of 3 users')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'High Value' }));
        expect(screen.getByText('Nobody here has a high demo score')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
        expect(screen.getByText('3 of 3 users')).toBeInTheDocument();
    });

    it('opens the bag named in the address, and another one from its row', async () => {
        renderAt('/users?user=user_1');
        expect(await screen.findByText('Bag of user_1')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('link', { name: 'user_3' }));
        expect(screen.getByText('Bag of user_3')).toBeInTheDocument();
    });

    it('explains what Inactive means, and each segment once it is picked', async () => {
        renderAt('/users');
        await screen.findByText('3 of 3 users');
        expect(screen.getByText(/booked before, and away for more than 30 days/)).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'New User' }));
        expect(screen.getByText(/first time in the last 7 days/)).toBeInTheDocument();
    });

    it('does not leave an open bag above a list that matches nobody on a phone', async () => {
        const original = window.matchMedia;
        window.matchMedia = ((query: string) => ({ ...original(query), matches: query.includes('max-width') })) as typeof window.matchMedia;
        try {
            renderAt('/users?user=user_2');
            expect(await screen.findByText('Bag of user_2')).toBeInTheDocument();
            fireEvent.change(screen.getByPlaceholderText('Search users...'), { target: { value: 'zzz' } });
            expect(screen.getByText('No users match "zzz"')).toBeInTheDocument();
            expect(screen.queryByText('Bag of user_2')).not.toBeInTheDocument();
        } finally {
            window.matchMedia = original;
        }
    });

    it('shows the sort direction and sorts from the keyboard-reachable header', async () => {
        renderAt('/users');
        await screen.findByText('3 of 3 users');
        const header = () => screen.getByRole('columnheader', { name: 'Demo score' });
        const firstRow = () => screen.getAllByRole('row')[1];
        expect(header()).toHaveAttribute('aria-sort', 'descending');
        expect(within(firstRow()).getByRole('link')).toHaveTextContent('user_2');

        const button = within(header()).getByRole('button');
        button.focus();
        fireEvent.click(button);
        expect(header()).toHaveAttribute('aria-sort', 'ascending');
        expect(button).toHaveFocus();
        expect(within(firstRow()).getByRole('link')).toHaveTextContent('user_1');
    });

    it('distinguishes an empty list from a filter with no matches', async () => {
        getUsers.mockResolvedValue([]);
        renderAt('/users');
        expect(await screen.findByText('No users yet')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Clear filters' })).not.toBeInTheDocument();
    });
});

describe('User profile', () => {
    it('uses the whole activity window even when history only shows a few searches', async () => {
        renderAt('/users/user_2');
        await screen.findByText('Days Since Active');
        expect(stat('Days Since Active')).toHaveTextContent('40');
        expect(stat('Searches')).toHaveTextContent('12');
        expect(stat('Click Rate')).toHaveTextContent('17%');
        expect(stat('Bookings')).toHaveTextContent('1');
        expect(screen.getByText('Latest 3 searches')).toBeInTheDocument();
        expect(screen.queryByText('Days Active')).not.toBeInTheDocument();
        expect(screen.queryByText('Avg Session')).not.toBeInTheDocument();
    });

    it('lists history and activity newest first', async () => {
        renderAt('/users/user_2');
        await screen.findByText('newer search');
        const text = document.body.textContent!;
        const order = (...items: string[]) => items.map((item) => text.indexOf(item));
        for (const positions of [order('newer search', 'older search', 'oldest search'), order('newer event', 'older event')]) {
            expect(positions).toEqual([...positions].sort((a, b) => a - b));
            expect(positions).not.toContain(-1);
        }
    });

    it('shows demo points with reduced motion and explains them in points', async () => {
        renderAt('/users/user_2');
        await screen.findByText('+40 pts');
        expect(screen.getByText(/rules.*not a prediction/i)).toBeInTheDocument();
        await waitFor(() => expect(screen.getByText('+40 pts')).not.toHaveStyle({ opacity: '0' }));
        fireEvent.click(screen.getByRole('button', { name: /What does this mean/ }));
        expect(await screen.findByText(/adds 40 pts/)).toBeInTheDocument();
    });

    it('says when a user does not exist', async () => {
        getProfile.mockResolvedValue(null);
        renderAt('/users/user_9');
        expect(await screen.findByText('User user_9 not found')).toBeInTheDocument();
    });
});

describe('risk bands', () => {
    it.each([
        [0.299, 'Low demo score', 'blue'],
        [0.3, 'Medium demo score', 'gray'],
        [0.699, 'Medium demo score', 'gray'],
        [0.7, 'High demo score', 'orange'],
    ])('gauge and badge agree at %s', (probability, label, color) => {
        const { container } = render(<ChurnBadge probability={probability} />);
        expect(container.firstElementChild!.className).toContain(color);
        render(<RiskGauge probability={probability} />);
        expect(screen.getByText(label)).toBeInTheDocument();
    });
});
