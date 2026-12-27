import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { Scanner } from '../components/xray/Scanner';
import { applyEdit, changedFacts, weekendNights } from '../components/xray/edits';
import { trackRecord } from '../components/xray/Outcome';
import { INSIDE, packBag } from '../components/xray/pack';
import { logit, pushes, showChance, toReading } from '../components/xray/reading';
import { bookings, explain, facts, features, type BookingValues } from '../model';
import { createEngine } from '../model/engine';

// jsdom has no workers, so the real trees run on this thread
const { file } = vi.hoisted(() => ({ file: { broken: false, silent: false } }));
vi.mock('../model', async (importOriginal) => {
    const real = await importOriginal<typeof import('../model')>();
    const answer = async (values: BookingValues) => {
        if (file.broken) throw new Error('offline');
        if (file.silent) return new Promise<never>(() => {});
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
    file.silent = false;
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

describe('changing a booking and back', () => {
    it('gives back the very numbers of all 40 bookings', () => {
        for (const { values, id } of bookings) {
            const nights = values.total_stay_nights;
            const weekend = weekendNights(values);
            expect(weekend, id).toBeCloseTo(nights * values.weekend_stay_ratio, 9);
            for (const edit of [{}, { weekendNights: weekend }, { total_stay_nights: nights }, { lead_time: values.lead_time, weekendNights: weekend }]) {
                expect(applyEdit(values, edit), id).toEqual(values);
                expect(changedFacts(values, applyEdit(values, edit)), id).toEqual([]);
            }
            const longer = applyEdit(values, { total_stay_nights: nights + 3 });
            expect(longer.weekend_stay_ratio * (nights + 3)).toBeCloseTo(weekendNights(longer), 9); // still whole nights
            expect(applyEdit(values, { total_stay_nights: 0 }).weekend_stay_ratio).toBe(0);
        }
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
        // With motion the bag has to travel first, which takes a busy machine a while
        await screen.findByRole('group', { name: 'Everything in this bag' }, { timeout: 8000 });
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
        expect(document.querySelector('.sum')).toHaveAttribute('aria-label', expect.stringContaining('Result 67%'));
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
        await waitFor(() => expect(said()).toContain('Booking 1,'));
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
        const written = [...document.querySelectorAll('.labels, .trays button, .editor, .sum-col.up, .sum-col.down')]
            .map((el) => `${el.getAttribute('aria-label') ?? ''} ${el.textContent}`);
        expect(written.length).toBeGreaterThan(16);
        // Neither a percentage nor points: a log-odds contribution is not a share of anything
        for (const text of written) expect(text).not.toMatch(/%|percent|point|[+−-]\s?\d/i);
        expect(document.querySelector('[data-tray="lead_time"]')).toHaveAttribute('aria-label', 'Booked ahead: 315 days ahead, Raises it a lot');
    });

    it('shows what happened only after a guess, and keeps the score', async () => {
        await scan();
        expect(screen.queryByText('Canceled')).not.toBeInTheDocument();
        expect(screen.queryByText('Stayed')).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'They stayed' }));
        expect(byLine(69723).canceled).toBe(true);
        expect(screen.getByText('Canceled')).toHaveClass('stamp');
        expect(screen.getByText('The model got it. You did not.')).toBeInTheDocument();
        expect(screen.getByText(/On these bags/)).toHaveTextContent('you 0 of 1, model 1 of 1. Over all 24,141 test bookings the model was right 82% of the time');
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

    it('puts a slider back when the finger turns out to be scrolling the page', async () => {
        await scan();
        pick('lead_time');
        const lead = screen.getByRole('slider', { name: 'Booked ahead' });
        fireEvent.pointerDown(lead, { pointerId: 1 });
        fireEvent.change(lead, { target: { value: '71' } });
        fireEvent.pointerCancel(lead, { pointerId: 1 });
        expect(lead).toHaveValue('315');

        // Some browsers end the same swipe with a normal pointerup
        const finger = (type: string, y: number) => {
            const event = new MouseEvent(type, { bubbles: true, clientX: 100, clientY: y });
            Object.defineProperty(event, 'pointerType', { value: 'touch' });
            fireEvent(lead, event);
        };
        finger('pointerdown', 300);
        fireEvent.change(lead, { target: { value: '200' } });
        finger('pointermove', 240);
        finger('pointerup', 200);
        expect(lead).toHaveValue('315');
        expect(screen.queryByText('Changed by you')).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'They canceled' })).toBeInTheDocument();

        finger('pointerdown', 300); // a tap is meant for the slider
        fireEvent.change(lead, { target: { value: '200' } });
        finger('pointerup', 301);
        expect(lead).toHaveValue('200');
    });

    it('counts every quick press on Next, also while the belt is still moving', async () => {
        window.matchMedia = originalMatchMedia; // with motion
        await scan();
        for (let i = 0; i < 6; i++) {
            fireEvent.click(screen.getByRole('button', { name: 'Next bag' }));
            await new Promise((done) => setTimeout(done, 60));
        }
        await waitFor(() => expect(said()).toMatch(/^Booking 7, \S+ chance of canceling/), { timeout: 8000 });
    }, 20_000);

    it('keeps Next at the thumb on a phone while the bags pass, so quick presses count there too', async () => {
        const phone = (query: string) => ({ ...originalMatchMedia(query), matches: query === '(max-width: 1023px)' });
        window.matchMedia = phone as typeof window.matchMedia; // a phone, with motion
        await scan();
        const next = screen.getByRole('button', { name: 'Next' });
        next.focus();
        for (let i = 0; i < 6; i++) {
            expect(next).toBeInTheDocument();
            fireEvent.click(next);
            await new Promise((done) => setTimeout(done, 60));
            // Nothing about the outcome shows while a bag is on its way
            expect(screen.queryByRole('button', { name: 'They canceled' })).toBeNull();
        }
        await waitFor(() => expect(said()).toMatch(/^Booking 7, \S+ chance of canceling/), { timeout: 8000 });
        expect(screen.getByRole('button', { name: 'They canceled' })).toBeInTheDocument();
        expect(next).toHaveFocus();
    }, 20_000);

    it('judges a guess by the booking as it was made, not by an answer for a changed one', async () => {
        await scan();
        fireEvent.keyDown(slider(), { key: 'ArrowRight' });
        const second = byLine(25334); // 26%, and the guest stayed
        await waitFor(() => expect(said()).toContain(chanceOf(second.values)));
        pick('deposit_type_encoded');
        fireEvent.click(screen.getByRole('button', { name: 'Non-refundable' }));
        await waitFor(() => expect(said()).toContain(chanceOf({ ...second.values, deposit_type_encoded: 'Non Refund' })));

        file.silent = true; // the answer for the original is still on its way
        fireEvent.click(screen.getByRole('button', { name: 'Put it back' }));
        fireEvent.click(screen.getByRole('button', { name: 'They canceled' }));
        expect(screen.getByText('The model got it. You did not.')).toBeInTheDocument();
        expect(said()).toContain(chanceOf(second.values));
    });

    it.each([1149, 37556])('brings every fact of line %i back exactly, one step there and one back', async (line) => {
        await scan();
        const target = Number(byLine(line).id.replace(/\D/g, ''));
        for (let i = 1; i < target; i++) fireEvent.keyDown(slider(), { key: 'ArrowRight' });
        await waitFor(() => expect(said()).toContain(`Booking ${target},`));
        await screen.findByRole('group', { name: 'Everything in this bag' });
        for (const { id } of features) {
            pick(id);
            const more = screen.queryByRole('button', { name: /^More:/ });
            if (!more) continue;
            const less = screen.getByRole('button', { name: /^Less:/ });
            const [there, back] = more.getAttribute('aria-disabled') === 'true' ? [less, more] : [more, less];
            fireEvent.click(there);
            expect(screen.getAllByText('Changed by you').length, id).toBeGreaterThan(0);
            fireEvent.click(back);
            expect(screen.queryByText('Changed by you'), id).not.toBeInTheDocument();
        }
    }, 15_000);

    it('offers whole weekend nights, and none for a stay without nights', async () => {
        await scan();
        pick('weekend_stay_ratio');
        expect(document.querySelector('.editor')).toHaveTextContent('2 of 5 nights');
        fireEvent.click(screen.getByRole('button', { name: 'More: Weekend share' }));
        expect(document.querySelector('.editor')).toHaveTextContent('3 of 5 nights');

        const target = Number(byLine(96697).id.replace(/\D/g, ''));
        fireEvent.click(screen.getByRole('button', { name: 'Start over' }));
        for (let i = 0; i < target; i++) fireEvent.keyDown(slider(), { key: 'ArrowRight' });
        await screen.findByRole('group', { name: 'Everything in this bag' });
        pick('weekend_stay_ratio');
        expect(document.querySelector('.editor')).toHaveTextContent('No nights');
        expect(screen.queryByRole('slider', { name: 'Weekend share' })).not.toBeInTheDocument();
    });

    it('offers a refundable deposit only where one was booked, with how that went', async () => {
        await scan();
        pick('deposit_type_encoded');
        expect(screen.queryByRole('button', { name: 'Refundable' })).not.toBeInTheDocument();
        const target = Number(byLine(4784).id.replace(/\D/g, ''));
        for (let i = 1; i < target; i++) fireEvent.keyDown(slider(), { key: 'ArrowRight' });
        await waitFor(() => expect(said()).toContain(`Booking ${target},`));
        await screen.findByRole('group', { name: 'Everything in this bag' });
        pick('deposit_type_encoded');
        expect(screen.getByText(/Only 162 of all 119,390 bookings were refundable, and 36 of those were canceled/)).toBeInTheDocument();
    });

    it('drops a hint that a change has made untrue or that would give the outcome away', async () => {
        await scan();
        const head = () => document.querySelector('.monitor-head')!;
        expect(head()).toHaveTextContent('the next bag differs in one');
        pick('lead_time');
        fireEvent.click(screen.getByRole('button', { name: 'More: Booked ahead' }));
        expect(head()).not.toHaveTextContent('differs in one');
        fireEvent.keyDown(slider(), { key: 'ArrowRight' });
        expect(head()).toHaveTextContent('Booking 2');
        expect(head()).not.toHaveTextContent('differs');

        const miss = Number(byLine(27468).id.replace(/\D/g, ''));
        for (let i = 2; i < miss; i++) fireEvent.keyDown(slider(), { key: 'ArrowRight' });
        fireEvent.click(await screen.findByRole('button', { name: 'They canceled' }));
        expect(head()).toHaveTextContent('where the guest stayed');
        pick('lead_time');
        fireEvent.click(screen.getByRole('button', { name: 'More: Booked ahead' }));
        expect(head()).not.toHaveTextContent('stayed');
    });

    it('never drops the keyboard when a button disappears', async () => {
        render(<Scanner />);
        const pull = screen.getByRole('button', { name: /Pull the bag through/ });
        pull.focus();
        fireEvent.click(pull);
        expect(slider()).toHaveFocus();
        const guess = await screen.findByRole('button', { name: 'They canceled' });
        guess.focus();
        fireEvent.click(guess);
        const verdict = () => screen.getByRole('group', { name: 'What really happened' });
        await waitFor(() => expect(verdict()).toHaveFocus());
        pick('deposit_type_encoded');
        fireEvent.click(screen.getByRole('button', { name: 'Non-refundable' }));
        const undo = screen.getByRole('button', { name: 'Put it back' });
        undo.focus();
        fireEvent.click(undo);
        await waitFor(() => expect(verdict()).toHaveFocus());
        screen.getByRole('button', { name: 'Start over' }).focus();
        fireEvent.click(screen.getByRole('button', { name: 'Start over' }));
        expect(slider()).toHaveFocus();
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
        fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
        expect(await screen.findByRole('button', { name: 'Reload the page' })).toBeInTheDocument();
        cleanup();

        render(<Scanner />);
        await screen.findByRole('alert');
        file.broken = false;
        fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
        await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
        fireEvent.click(screen.getByRole('button', { name: /Pull the bag through/ }));
        await waitFor(() => expect(said()).toContain('% chance of canceling'));
        expect(vi.mocked(explain)).toHaveBeenCalled();
    });
});

describe('booking names', () => {
    it('say nothing about what happened', () => {
        /** The most outcomes anyone can get right by splitting each hotel's bookings at one number */
        const guessable = (numberOf: (b: (typeof bookings)[number]) => number) =>
            ['Resort', 'City'].reduce((sum, hotel) => {
                const own = bookings.filter((b) => b.hotel.startsWith(hotel)).sort((a, b) => numberOf(a) - numberOf(b)).map((b) => b.canceled);
                const right = own.map((_, cut) => own.filter((c, i) => c === i < cut).length);
                return sum + Math.max(...right, ...right.map((n) => own.length - n));
            }, 0);
        expect(guessable((b) => b.line)).toBeGreaterThan(36); // the source is sorted by outcome
        expect(guessable((b) => Number(b.id.replace(/\D/g, '')))).toBeLessThan(32);
        for (const { id, line } of bookings) expect(id).not.toContain(String(line));
        expect(new Set(bookings.map((b) => b.id)).size).toBe(bookings.length);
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
