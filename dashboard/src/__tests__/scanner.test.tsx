import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { Scanner } from '../components/xray/Scanner';
import { trackRecord } from '../components/xray/Outcome';
import { INSIDE, packBag } from '../components/xray/pack';
import { logit, pushes, showChance, toReading } from '../components/xray/reading';
import { bookings, explain, facts, features, type BookingValues } from '../model';
import { createEngine } from '../model/engine';

// jsdom has no workers, so the real trees run on this thread
const { file } = vi.hoisted(() => ({ file: { broken: false } }));
vi.mock('../model', async (importOriginal) => {
    const real = await importOriginal<typeof import('../model')>();
    const answer = async (values: BookingValues) => {
        if (file.broken) throw new Error('offline');
        return engine.explain(values);
    };
    return { ...real, explain: vi.fn(answer), load: async () => { if (file.broken) throw new Error('offline'); } };
});
const raw = gunzipSync(readFileSync('src/model/data/trees.bin'));
const engine = createEngine(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer);
const read = (values: BookingValues) => toReading(engine.explain(values));

const originalMatchMedia = window.matchMedia;
beforeEach(() => {
    file.broken = false;
    window.matchMedia = ((query: string) => ({ ...originalMatchMedia(query), matches: query.includes('reduced-motion') })) as typeof window.matchMedia;
});
afterEach(() => { window.matchMedia = originalMatchMedia; });

/** Every booking on the belt, and each of them with a few facts changed a lot */
const cases = bookings.flatMap(({ values }) => [
    values,
    { ...values, lead_time: 400, deposit_type_encoded: 'Non Refund', previous_cancellations: 3 },
    { ...values, lead_time: 0, total_of_special_requests: 5, booking_changes: 6 },
]);

describe('the sum', () => {
    it('adds up from the start to the chance for every booking', () => {
        for (const values of cases) {
            const { base, chance, factors } = read(values);
            const { up, down } = pushes(factors);
            expect(factors).toHaveLength(14);
            expect(1 / (1 + Math.exp(-(logit(base) + up - down)))).toBeCloseTo(chance, 5);
        }
    });

    it('never calls a chance certain', () => {
        expect([0.0004, 0.004, 0.006, 0.5, 0.994, 0.9978].map(showChance)).toEqual(['<1', '<1', '1', '50', '99', '>99']);
    });
});

describe('packing', () => {
    it('keeps all 14 things apart, inside the case, orange left of blue', () => {
        for (const values of cases) {
            const packed = packBag(read(values).factors);
            expect(packed).toHaveLength(14);
            packed.forEach((a, i) => {
                expect(a.x - a.w / 2).toBeGreaterThanOrEqual(INSIDE.left - 0.1);
                expect(a.x + a.w / 2).toBeLessThanOrEqual(INSIDE.right + 0.1);
                expect(a.y - a.h / 2).toBeGreaterThanOrEqual(INSIDE.top - 0.1);
                expect(a.y + a.h / 2).toBeLessThanOrEqual(INSIDE.bottom + 0.1);
                for (const b of packed.slice(i + 1)) {
                    const apart = Math.abs(a.x - b.x) >= (a.w + b.w) / 2 || Math.abs(a.y - b.y) >= (a.h + b.h) / 2;
                    expect(apart, `${a.factor.feature} and ${b.factor.feature}`).toBe(true);
                    if (a.factor.value >= 0 && b.factor.value < 0) expect(a.x + a.w / 2).toBeLessThanOrEqual(b.x - b.w / 2);
                }
            });
        }
    });

    it('draws a stronger reason at least as large', () => {
        const packed = packBag(read(bookings[1].values).factors);
        const areas = packed.map((p) => Math.round(p.w * p.h));
        expect(areas).toEqual([...areas].sort((a, b) => b - a));
    });
});

describe('Scanner', () => {
    const slider = () => screen.getByRole('slider', { name: 'Booking in the scanner' });
    const said = () => slider().getAttribute('aria-valuetext')!;
    const byLine = (line: number) => bookings.find((b) => b.line === line)!;
    const chanceOf = (values: BookingValues) => `${showChance(engine.explain(values).chance)}% chance of canceling`;
    async function scan() {
        render(<Scanner />);
        fireEvent.click(screen.getByRole('button', { name: /Pull the bag through/ }));
        await screen.findByRole('group', { name: 'Everything in this bag' });
    }
    const pick = (feature: string) => fireEvent.click(document.querySelector(`[data-tray="${feature}"]`)!);

    it('keeps the chance and the sum back until the bag has gone through', async () => {
        render(<Scanner />);
        await waitFor(() => expect(document.querySelectorAll('.item').length).toBeGreaterThan(0));
        expect(said()).toContain('not scanned yet');
        expect(document.querySelector('.sum')).toBeNull();
        expect(document.querySelector('.monitor-head')).not.toHaveTextContent('%');

        fireEvent.click(screen.getByRole('button', { name: /Pull the bag through/ }));
        await waitFor(() => expect(said()).toContain(chanceOf(byLine(69723).values)));
        expect(document.querySelector('.sum')).toHaveAttribute('aria-label', expect.stringContaining('This booking 67%'));
    });

    it('moves with the keyboard and stops at both ends', async () => {
        render(<Scanner />);
        const at = () => slider().getAttribute('aria-valuenow');
        fireEvent.keyDown(slider(), { key: 'ArrowRight' });
        expect(at()).toBe('1');
        fireEvent.keyDown(slider(), { key: 'ArrowRight' });
        expect(at()).toBe('2');
        fireEvent.keyDown(slider(), { key: 'End' });
        fireEvent.keyDown(slider(), { key: 'ArrowRight' });
        expect(at()).toBe(String(bookings.length));
        fireEvent.keyDown(slider(), { key: 'Home' });
        await waitFor(() => expect(said()).toContain('Booking 69723'));
    });

    it('can change every one of the 14 things from the trays', async () => {
        await scan();
        for (const { id, label } of features) {
            pick(id);
            expect(document.querySelector('.editor')).toContainElement(screen.getByLabelText(label));
        }
    });

    it('says size and direction of a reason, never a share of the chance', async () => {
        await scan();
        for (const button of document.querySelectorAll('.labels button, .trays button')) {
            expect(button.getAttribute('aria-label') ?? button.textContent).not.toMatch(/[+−]\d|points/);
        }
        expect(document.querySelector('[data-tray="lead_time"]')).toHaveAttribute('aria-label', 'Booked ahead: 315 days ahead, Raises it a lot');
    });

    it('shows what happened only after a guess, and keeps the score', async () => {
        await scan();
        expect(screen.queryByText('Canceled')).not.toBeInTheDocument();
        expect(screen.queryByText('Stayed')).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'They stayed' }));
        expect(byLine(69723).canceled).toBe(true);
        expect(screen.getByText('Canceled')).toHaveClass('stamp');
        expect(screen.getByText(/The model got it. You did not/)).toHaveTextContent('you 0 of 1, model 1 of 1');
        expect(screen.getByText(/The model got it. You did not/)).toHaveTextContent('Over all 24,141 test bookings the model was right 82% of the time');
    });

    it('marks a changed booking and takes its real outcome away', async () => {
        await scan();
        fireEvent.click(screen.getByRole('button', { name: 'They canceled' }));
        pick('deposit_type_encoded');
        fireEvent.click(within(screen.getByRole('group', { name: 'Deposit type' })).getByRole('button', { name: 'Non-refundable' }));

        const changed = { ...byLine(69723).values, deposit_type_encoded: 'Non Refund' };
        await waitFor(() => expect(said()).toContain(chanceOf(changed)));
        expect(screen.getAllByText('Changed by you').length).toBeGreaterThan(0);
        expect(screen.getByText(/there is no real outcome/)).toBeInTheDocument();
        expect(document.querySelector('.stamp')).toBeNull();
        expect(screen.queryByRole('button', { name: 'They canceled' })).not.toBeInTheDocument();
        expect(screen.getByText(/14,494 of all 14,587/)).toHaveTextContent('cannot say why');

        fireEvent.click(screen.getByRole('button', { name: 'Put it back' }));
        await waitFor(() => expect(said()).toContain(chanceOf(byLine(69723).values)));
        expect(document.querySelector('.stamp')).toHaveTextContent('Canceled');
    });

    it('is not a change when a fact is set back by hand', async () => {
        await scan();
        pick('lead_time');
        const lead = () => screen.getByRole('slider', { name: 'Booked ahead' });
        fireEvent.change(lead(), { target: { value: '20' } });
        expect(screen.getAllByText('Changed by you').length).toBeGreaterThan(0);
        fireEvent.change(lead(), { target: { value: '315' } });
        expect(screen.queryByText('Changed by you')).not.toBeInTheDocument();
    });

    it('starts over clean', async () => {
        await scan();
        fireEvent.click(screen.getByRole('button', { name: 'They canceled' }));
        fireEvent.click(screen.getByRole('button', { name: 'Start over' }));
        expect(document.querySelector('.sum')).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: /Pull the bag through/ }));
        await screen.findByRole('button', { name: 'They canceled' });
        expect(document.querySelector('.stamp')).toBeNull();
    });

    it('says so when the model cannot be loaded, and works after trying again', async () => {
        file.broken = true;
        render(<Scanner />);
        expect(await screen.findByRole('alert')).toHaveTextContent('The scanner could not start');
        file.broken = false;
        fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
        await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
        fireEvent.click(screen.getByRole('button', { name: /Pull the bag through/ }));
        await waitFor(() => expect(said()).toContain('% chance of canceling'));
        expect(vi.mocked(explain)).toHaveBeenCalled();
    });
});

describe('track record', () => {
    it('comes from all test bookings, not from the 40 on the belt', () => {
        const total = facts.calibration.reduce((sum, band) => sum + band.count, 0);
        expect(total).toBe(facts.heldOut.count);
        expect(trackRecord(0.9978).text).toBe('Of 3,778 test bookings that scored 90 to 100%, 3,777 were canceled.');
        expect(trackRecord(1).count).toBe(3778);
        expect(trackRecord(0.05).from).toBe(0);
    });
});
