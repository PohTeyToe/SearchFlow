import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { WeekFunnel } from '../components/dashboard/WeekFunnel';
import { summarizeFunnel } from '../utils/funnel';

const day = (searches: number, clicks: number, conversions: number) => ({
    date: '2026-12-24', searches, clicks, conversions, clickThroughRate: 0, conversionRate: 0,
});
const cases = (container: HTMLElement, kind: string) =>
    (container.querySelector(`.crowd .${kind}`)?.getAttribute('d')?.match(/M/g) ?? []).length;

describe('the week as a crowd', () => {
    it('draws one case per search and outlines exactly the missing bookings', () => {
        const days = [day(500, 160, 20), day(250, 65, 8)];
        const funnel = summarizeFunnel(days); // 8% of 750 is 60, so 32 are missing
        const { container } = render(<WeekFunnel days={days} funnel={funnel} gap="gap" />);
        expect(cases(container, 'k-booked')).toBe(28);
        expect(cases(container, 'k-missing')).toBe(32);
        expect(cases(container, 'k-clicked')).toBe(225 - 28 - 32);
        expect(cases(container, 'k-left')).toBe(750 - 225);
    });

    it('falls back to bars when clicks are not a part of the searches', () => {
        const days = [day(100, 140, 5)];
        const { container } = render(<WeekFunnel days={days} funnel={summarizeFunnel(days)} gap="gap" />);
        expect(container.querySelector('.crowd')).toBeNull();
        expect(container).toHaveTextContent('40% more than all searches');
    });
});
