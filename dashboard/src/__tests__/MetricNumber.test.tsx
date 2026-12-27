import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MetricNumber } from '../components/motion/MetricNumber';

describe('MetricNumber', () => {
  it('renders the formatted number value', () => {
    render(<MetricNumber value={1234} />);
    expect(screen.getByText('1,234')).toBeInTheDocument();
  });

  it('applies the className prop', () => {
    render(<MetricNumber value={42} className="metric-value" />);
    const el = screen.getByText('42');
    expect(el).toHaveClass('metric-value');
  });

  it('shows a dash, not zero, when there is no value', () => {
    render(<MetricNumber value={undefined} format={(n) => `$${n}`} />);
    expect(screen.getByText('—')).toBeInTheDocument();
  });

  it('uses a custom format function', () => {
    render(
      <MetricNumber value={75} format={(n) => `${Math.round(n)}%`} />,
    );
    expect(screen.getByText('75%')).toBeInTheDocument();
  });
});
