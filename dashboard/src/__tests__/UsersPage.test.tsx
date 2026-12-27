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
                churnPrediction: {
                    probability: 0.15,
                    riskLevel: 'low',
                    topFactors: [{ feature: 'lifetime_value', featureLabel: 'Lifetime value ($)', value: -0.12, direction: 'decreases' }],
                    baseValue: 0.35,
                },
            },
            {
                userId: 'user_1008',
                segment: 'at_risk',
                lastActive: new Date(Date.now() - 86400000 * 14).toISOString(),
                churnPrediction: {
                    probability: 0.87,
                    riskLevel: 'high',
                    topFactors: [{ feature: 'lead_time', featureLabel: 'Lead time (days)', value: 0.23, direction: 'increases' }],
                    baseValue: 0.35,
                },
            },
            {
                userId: 'user_1020',
                segment: 'new_user',
                lastActive: new Date(Date.now() - 86400000 * 3).toISOString(),
                churnPrediction: {
                    probability: 0.45,
                    riskLevel: 'medium',
                    topFactors: [{ feature: 'deposit_type_encoded', featureLabel: 'Deposit type', value: 0.08, direction: 'increases' }],
                    baseValue: 0.35,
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
        expect(screen.getByText('High Risk Users')).toBeInTheDocument();
        expect(screen.getByText('Avg Cancellation Risk')).toBeInTheDocument();
    });

    it('renders user rows in the table', async () => {
        renderWithProviders(<UsersPage />);
        expect(await screen.findByText('user_1001')).toBeInTheDocument();
        expect(screen.getByText('user_1008')).toBeInTheDocument();
        expect(screen.getByText('user_1020')).toBeInTheDocument();
    });

    it('shows churn badges', async () => {
        renderWithProviders(<UsersPage />);
        await screen.findByText('user_1001');
        expect(screen.getByText('15%')).toBeInTheDocument();
        expect(screen.getByText('87%')).toBeInTheDocument();
        expect(screen.getByText('45%')).toBeInTheDocument();
    });

    it('shows segment filter tabs', async () => {
        renderWithProviders(<UsersPage />);
        await screen.findByText('user_1001');
        expect(screen.getByText('All')).toBeInTheDocument();
        expect(screen.getAllByText('At Risk').length).toBeGreaterThanOrEqual(1);
    });

    it('shows the top SHAP factor for each user', async () => {
        renderWithProviders(<UsersPage />);
        await screen.findByText('user_1001');
        expect(screen.getByText('Lifetime value ($): decreases risk')).toBeInTheDocument();
        expect(screen.getByText('Lead time (days): increases risk')).toBeInTheDocument();
        expect(screen.getByText('Deposit type: increases risk')).toBeInTheDocument();
    });
});
