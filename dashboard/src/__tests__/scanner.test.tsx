import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { Scanner } from '../components/xray/Scanner';
import { packBag, resize, BAG } from '../components/xray/pack';
import { BOOKINGS, FEATURES, explain, toPoints } from '../services/placeholderBookings';

const originalMatchMedia = window.matchMedia;
beforeEach(() => { window.matchMedia = ((query: string) => ({ ...originalMatchMedia(query), matches: query.includes('reduced-motion') })) as typeof window.matchMedia; });
afterEach(() => { window.matchMedia = originalMatchMedia; vi.restoreAllMocks(); });

const scale = (chance: number) => `${Math.round(chance * 100)}% chance of canceling`;

describe('points', () => {
    it('add up to the chance and keep the sign of every contribution', () => {
        for (const { values } of BOOKINGS) {
            const { base, chance, factors } = explain(values);
            expect(factors).toHaveLength(14);
            expect(base + factors.reduce((sum, f) => sum + f.value, 0)).toBeCloseTo(chance, 9);
        }
        const { chance, points } = toPoints(0.35, [1, -1]);
        expect(chance).toBeCloseTo(0.35, 9); // nothing moved, so nothing may divide by zero
        expect(points[0]).toBeCloseTo(-points[1], 9);
        expect(points[0]).toBeGreaterThan(0);
    });
});

describe('packing', () => {
    it('draws area in proportion, inside the case, and the same way every time', () => {
        const { factors } = explain(BOOKINGS[0].values);
        const packed = packBag('Booking 1', factors);
        expect(packBag('Booking 1', factors)).toEqual(packed);
        const [a, b] = packed;
        expect((a.w * a.h) / (b.w * b.h)).toBeCloseTo(Math.abs(a.factor.value / b.factor.value), 6);
        for (const { x, y } of packed) {
            expect(x > 0 && x < BAG.w && y > 0 && y < BAG.h).toBe(true);
        }
    });

    it('leaves everything in place when a booking changes', () => {
        const packed = packBag('Booking 1', explain(BOOKINGS[0].values).factors);
        const changed = resize(packed, explain({ ...BOOKINGS[0].values, deposit_type_encoded: 0 }).factors);
        for (const before of packed) {
            const after = changed.find((p) => p.factor.feature === before.factor.feature)!;
            expect([after.x, after.y, after.angle]).toEqual([before.x, before.y, before.angle]);
        }
    });
});

describe('Scanner', () => {
    const slider = () => screen.getByRole('slider', { name: 'Booking in the scanner' });

    it('says its numbers are placeholders before and after the first bag', () => {
        render(<Scanner />);
        expect(screen.getByText('Placeholder numbers')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: /Pull the bag through/ }));
        expect(screen.getByText('Placeholder numbers')).toBeInTheDocument();
        expect(screen.getByText(/placeholders until the trained model/)).toBeInTheDocument();
    });

    it('moves with the keyboard and stops at both ends', () => {
        render(<Scanner />);
        fireEvent.keyDown(slider(), { key: 'ArrowRight' });
        expect(slider()).toHaveAttribute('aria-valuenow', '1');
        fireEvent.keyDown(slider(), { key: 'ArrowRight' });
        expect(slider()).toHaveAttribute('aria-valuenow', '2');
        fireEvent.keyDown(slider(), { key: 'End' });
        fireEvent.keyDown(slider(), { key: 'ArrowRight' });
        expect(slider()).toHaveAttribute('aria-valuenow', String(BOOKINGS.length));
        expect(screen.getByRole('button', { name: /Next bag/ })).toBeDisabled();
    });

    it('answers a change, says what it was, and starts over clean', () => {
        const first = BOOKINGS[0].values;
        render(<Scanner />);
        fireEvent.click(screen.getByRole('button', { name: /Pull the bag through/ }));
        expect(slider().getAttribute('aria-valuetext')).toContain(scale(explain(first).chance));

        fireEvent.click(screen.getByRole('button', { name: 'No deposit' }));
        const changed = explain({ ...first, deposit_type_encoded: 0 }).chance;
        expect(changed).toBeLessThan(explain(first).chance);
        expect(slider().getAttribute('aria-valuetext')).toContain(scale(changed));
        expect(screen.getByText(`was ${Math.round(explain(first).chance * 100)}% before your change`)).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: 'Start over' }));
        fireEvent.click(screen.getByRole('button', { name: /Pull the bag through/ }));
        expect(slider().getAttribute('aria-valuetext')).toContain(scale(explain(first).chance));
    });

    it('can change every one of the 14 features', () => {
        const { container } = render(<Scanner />);
        fireEvent.click(screen.getByRole('button', { name: /Pull the bag through/ }));
        for (const { feature, label } of FEATURES) {
            fireEvent.click(container.querySelector(`.screen [data-feature="${feature}"]`)!);
            expect(container.querySelector('.console')).toContainElement(screen.getByLabelText(label));
        }
    });
});
