import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ScoreBreakdown } from '../components/users/ScoreBreakdown';

const mockFactors = [
    { feature: 'inactivity', featureLabel: '17 days idle', value: 0.17, direction: 'increases' as const },
    { feature: 'unclicked', featureLabel: '0 of 3 without a click', value: -0.15, direction: 'decreases' as const },
];

describe('ScoreBreakdown', () => {
    it('renders the chart title', () => {
        render(
            <ScoreBreakdown
                factors={mockFactors}
                baseValue={0.4}
                finalScore={0.42}
            />
        );
        expect(screen.getByText('How the demo score works')).toBeInTheDocument();
    });

    it('shows base value and final score', () => {
        render(
            <ScoreBreakdown
                factors={mockFactors}
                baseValue={0.4}
                finalScore={0.42}
            />
        );
        expect(screen.getByText(/Base: 40 pts/)).toBeInTheDocument();
        expect(screen.getByText(/Final: 42 pts/)).toBeInTheDocument();
    });

    it('shows the legend', () => {
        render(
            <ScoreBreakdown
                factors={mockFactors}
                baseValue={0.4}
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
                baseValue={0.4}
                finalScore={0.42}
            />
        );
        expect(screen.getByText('17 days idle')).toBeInTheDocument();
        expect(screen.getByText('0 of 3 without a click')).toBeInTheDocument();
    });
});
