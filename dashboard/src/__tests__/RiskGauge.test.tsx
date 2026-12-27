import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { RiskGauge } from '../components/charts/RiskGauge';

describe('RiskGauge', () => {
  it('renders "Low demo score" for probability < 0.3', () => {
    render(<RiskGauge probability={0.15} />);
    expect(screen.getByText('Low demo score')).toBeInTheDocument();
  });

  it('renders "Medium demo score" for probability between 0.3 and 0.7', () => {
    render(<RiskGauge probability={0.5} />);
    expect(screen.getByText('Medium demo score')).toBeInTheDocument();
  });

  it('renders "High demo score" for probability > 0.7', () => {
    render(<RiskGauge probability={0.85} />);
    expect(screen.getByText('High demo score')).toBeInTheDocument();
  });

  it('shows the score in points', () => {
    render(<RiskGauge probability={0.85} />);
    expect(screen.getByText('85 pts')).toBeInTheDocument();
  });
});
