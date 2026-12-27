import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { UsersPage } from '../pages/UsersPage';

vi.mock('../services/mockApi', () => ({
    mockApi: {
        getUsers: vi.fn().mockResolvedValue([
            {
                userId: 'user_1001',
                segment: 'high_value',
                lastActive: new Date(Date.now() - 86400000).toISOString(),
                riskScore: {
                    score: 0.25,
                    riskLevel: 'low',
                    topFactors: [{ feature: 'unclicked', featureLabel: '0 of 12 without a click', value: -0.15, direction: 'decreases' }],
                    baseValue: 0.4,
                },
            },
            {
                userId: 'user_1008',
                segment: 'at_risk',
                lastActive: new Date(Date.now() - 86400000 * 45).toISOString(),
                riskScore: {
                    score: 0.85,
                    riskLevel: 'high',
                    topFactors: [{ feature: 'inactivity', featureLabel: '45 days idle', value: 0.45, direction: 'increases' }],
                    baseValue: 0.4,
                },
            },
            {
                userId: 'user_1020',
                segment: 'new_user',
                lastActive: new Date(Date.now() - 86400000 * 3).toISOString(),
                riskScore: {
                    score: 0.45,
                    riskLevel: 'medium',
                    topFactors: [{ feature: 'unclicked', featureLabel: '2 of 3 without a click', value: 0.05, direction: 'increases' }],
                    baseValue: 0.4,
                },
            },
        ]),
    },
}));

function renderWithProviders(ui: React.ReactElement) {
    const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false } },
    });
    return render(
        <QueryClientProvider client={queryClient}>
            <BrowserRouter>{ui}</BrowserRouter>
        </QueryClientProvider>
    );
}

describe('UsersPage', () => {
    it('renders stat card labels', async () => {
        renderWithProviders(<UsersPage />);
        expect(await screen.findByText('Total Users')).toBeInTheDocument();
        expect(screen.getByText('High demo score')).toBeInTheDocument();
        expect(screen.getByText('Average demo score')).toBeInTheDocument();
    });

    it('renders user rows in the table', async () => {
        renderWithProviders(<UsersPage />);
        expect(await screen.findByText('user_1001')).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'user_1008' })).toBeInTheDocument();
        expect(screen.getByText('user_1020')).toBeInTheDocument();
    });

    it('shows demo score badges', async () => {
        renderWithProviders(<UsersPage />);
        await screen.findByText('user_1001');
        expect(screen.getByText('25 pts')).toBeInTheDocument();
        expect(screen.getByText('85 pts')).toBeInTheDocument();
        expect(screen.getByText('45 pts')).toBeInTheDocument();
    });

    it('shows segment filter tabs', async () => {
        renderWithProviders(<UsersPage />);
        await screen.findByText('user_1001');
        expect(screen.getByText('All')).toBeInTheDocument();
        expect(screen.getAllByText('Inactive').length).toBeGreaterThanOrEqual(1);
    });

    it('shows the leading score adjustment for each user', async () => {
        renderWithProviders(<UsersPage />);
        await screen.findByText('user_1001');
        expect(screen.getByText('0 of 12 without a click: decreases score')).toBeInTheDocument();
        expect(screen.getByText('45 days idle: increases score')).toBeInTheDocument();
        expect(screen.getByText('2 of 3 without a click: increases score')).toBeInTheDocument();
    });
});
