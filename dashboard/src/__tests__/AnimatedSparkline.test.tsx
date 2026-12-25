import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import { AnimatedSparkline } from '../components/charts/AnimatedSparkline';

// Reports every element as visible as soon as it is observed
beforeEach(() => {
    vi.stubGlobal('IntersectionObserver', class {
        constructor(private callback: (entries: { target: Element; isIntersecting: boolean }[]) => void) {}
        observe(target: Element) { this.callback([{ target, isIntersecting: true }]); }
        unobserve() {}
        disconnect() {}
    });
});
afterEach(() => vi.unstubAllGlobals());

describe('AnimatedSparkline', () => {
    it('draws the line when the data arrives after the first render', async () => {
        const { container, rerender } = render(<AnimatedSparkline data={[]} />);
        expect(container.querySelector('path')).toBeNull();
        rerender(<AnimatedSparkline data={[3, 5, 4]} />);
        await waitFor(() => expect(container.querySelector('path')).toHaveAttribute('opacity', '1'), { timeout: 3000 });
    });
});
