import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ScoreBreakdown } from '../components/users/ScoreBreakdown';

const mockFactors = [
    { feature: 'lead_time', featureLabel: 'Lead time (days)', value: 0.23, direction: 'increases' as const },
    { feature: 'adr', featureLabel: 'Avg daily rate ($)', value: -0.15, direction: 'decreases' as const },
    { feature: 'deposit_type_encoded', featureLabel: 'Deposit type', value: -0.08, direction: 'decreases' as const },
    { feature: 'previous_cancellations', featureLabel: 'Previous cancellations', value: 0.12, direction: 'increases' as const },
    { feature: 'weekend_stay_ratio', featureLabel: 'Weekend ratio', value: -0.05, direction: 'decreases' as const },
];

describe('ScoreBreakdown', () => {
    it('renders the chart title', () => {
        render(
            <ScoreBreakdown
                factors={mockFactors}
                baseValue={0.35}
                finalScore={0.42}
            />
        );
        expect(screen.getByText('How the demo score works')).toBeInTheDocument();
    });

    it('shows base value and final prediction', () => {
        render(
            <ScoreBreakdown
                factors={mockFactors}
                baseValue={0.35}
                finalScore={0.42}
            />
        );
        expect(screen.getByText(/Base: 35 pts/)).toBeInTheDocument();
        expect(screen.getByText(/Final: 42 pts/)).toBeInTheDocument();
    });

    it('shows the legend', () => {
        render(
            <ScoreBreakdown
                factors={mockFactors}
                baseValue={0.35}
                finalScore={0.42}
            />
        );
        expect(screen.getByText('Decreases score')).toBeInTheDocument();
        expect(screen.getByText('Increases score')).toBeInTheDocument();
    });

    it('renders feature labels', () => {
        render(
            <ScoreBreakdown
                factors={mockFactors}
                baseValue={0.35}
                finalScore={0.42}
            />
        );
        expect(screen.getByText('Lead time (days)')).toBeInTheDocument();
        expect(screen.getByText('Avg daily rate ($)')).toBeInTheDocument();
    });
});
