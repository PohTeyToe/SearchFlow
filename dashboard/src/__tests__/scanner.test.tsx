import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, configure, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { Scanner } from '../components/xray/Scanner';
import { applyEdit, changedFacts, weekendNights } from '../components/xray/edits';
import { HowGood, bandOf, trackRecord } from '../components/xray/HowGood';
import { LYING, STANDING, packBag, swell } from '../components/xray/pack';
import { chanceSoFar } from '../components/xray/useBelt';
import { logit, pushes, showChance, toReading } from '../components/xray/reading';
import { bookings, explain, facts, features, type BookingValues } from '../model';
import { createEngine } from '../model/engine';

// The page holds hundreds of drawn shapes. Working out for each whether it is hidden takes jsdom seconds per question.
configure({ defaultHidden: true });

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
    sessionStorage.clear();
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

describe('the sum so far', () => {
    it('starts at the base, ends at the chance and moves with every thing that passes', () => {
        for (const values of cases) {
            const { base, chance, factors } = read(values);
            const load = { base, chance, packed: packBag(factors).things };
            expect(chanceSoFar(load, 0)).toBeCloseTo(base, 6);
            expect(chanceSoFar(load, LYING.w)).toBe(chance);
            // Through once in small steps: never a jump, so a slow hand sees every push build up
            let old = base;
            for (let passed = 0; passed <= LYING.w; passed += 2) {
                const now = chanceSoFar(load, passed);
                expect(Math.abs(now - old)).toBeLessThan(0.06);
                old = now;
            }
        }
    });
});

describe('packing', () => {
    it.each([['lying', LYING], ['standing', STANDING]])('keeps all 14 things apart in a %s case', (_, shape) => {
        const { inside } = shape;
        for (const values of cases) {
            const { things } = packBag(read(values).factors, { shape, label: () => 'fourteen chars' });
            expect(things).toHaveLength(14);
            things.forEach((a, i) => {
                expect(a.x - a.w / 2).toBeGreaterThanOrEqual(inside.left - 0.1);
                expect(a.x + a.w / 2).toBeLessThanOrEqual(inside.right + 0.1);
                expect(a.y - a.h / 2).toBeGreaterThanOrEqual(inside.top - 0.1);
                expect(a.y + a.h / 2).toBeLessThanOrEqual(inside.bottom + 0.1);
                for (const b of things.slice(i + 1)) {
                    const apart = Math.abs(a.x - b.x) >= (a.w + b.w) / 2 || Math.abs(a.y - b.y) >= (a.h + b.h) / 2;
                    expect(apart, `${a.factor.feature} and ${b.factor.feature}`).toBe(true);
                }
            });
        }
    });

    it('draws a stronger reason at least as large, and lets it through first', () => {
        for (const { values } of bookings) {
            const { things } = packBag(read(values).factors);
            const areas = things.map((p) => Math.round(p.w * p.h));
            expect(areas).toEqual([...areas].sort((a, b) => b - a));
            expect(things[0].x).toBeLessThanOrEqual((LYING.inside.left + LYING.inside.right) / 2 + 0.1);
        }
    });

    it('leaves every thing where it lies when one of them is changed', () => {
        const values = bookings.find((b) => b.line === 69723)!.values;
        const before = packBag(read(values).factors);
        const after = swell(before, read({ ...values, lead_time: 15 }).factors, ['lead_time']);
        for (const thing of before.things) {
            const now = after.find((t) => t.factor.feature === thing.factor.feature)!;
            expect(Math.abs(now.x - thing.x)).toBeLessThan(30);
        }
        const size = (list: typeof after) => list.find((t) => t.factor.feature === 'lead_time')!.w;
        expect(size(after)).toBeLessThan(size(before.things) / 2);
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
    const belt = () => screen.getByRole('slider', { name: 'Suitcases on the belt' });
    const said = () => belt().getAttribute('aria-valuetext')!;
    const byLine = (line: number) => bookings.find((b) => b.line === line)!;
    const placeOf = (line: number) => Number(byLine(line).id.replace(/\D/g, ''));
    const chanceOf = (values: BookingValues) => `${showChance(engine.explain(values).chance)}% chance of canceling`;
    const next = () => screen.getByRole('button', { name: 'Next bag' });
    const button = (name: string) => screen.getByRole('button', { name });
    const pick = (feature: string) => fireEvent.change(screen.getByRole('combobox', { name: 'Thing in the bag' }), { target: { value: feature } });
    const note = () => document.querySelector('.ask')!;
    async function pull() {
        render(<Scanner />);
        await waitFor(() => expect(document.querySelectorAll('.item').length).toBeGreaterThan(0));
        fireEvent.click(next());
        await screen.findByRole('button', { name: 'Stayed' }, { timeout: 8000 });
    }
    async function goTo(line: number) {
        for (let i = Number(belt().getAttribute('aria-valuenow')); i < placeOf(line); i++) fireEvent.click(next());
        await waitFor(() => expect(said()).toContain(chanceOf(byLine(line).values)));
    }
    /** A mouse with a time for every move, since a throw is about speed */
    const mouse = (type: string, x: number, at: number) => {
        const event = new MouseEvent(type, { bubbles: true, clientX: x, clientY: 400, button: 0, buttons: type === 'pointerup' ? 0 : 1 });
        Object.defineProperties(event, { pointerId: { value: 1 }, pointerType: { value: 'mouse' }, timeStamp: { value: at } });
        fireEvent(document.querySelector('.stage')!, event);
    };

    it('starts with the first case part way through and gives no result yet', async () => {
        render(<Scanner />);
        await waitFor(() => expect(document.querySelectorAll('.item').length).toBeGreaterThan(0));
        expect(said()).toBe('Booking 1, part way through');
        expect(screen.queryByRole('button', { name: 'Stayed' })).toBeNull();
        expect(note()).toHaveTextContent('Pull the suitcase through.');
    });

    it('follows the hand one to one, stays where it is let go, and goes back', async () => {
        window.matchMedia = originalMatchMedia; // with motion
        Element.prototype.setPointerCapture = vi.fn();
        await pull();
        const row = () => document.querySelector<HTMLElement>('[data-row]')!.style.transform;
        await waitFor(() => expect(row()).toBe('translate3d(0px,0,0)'), { timeout: 8000 });
        mouse('pointerdown', 900, 1000);
        mouse('pointermove', 898, 1100); // too little to tell a drag from a click
        mouse('pointermove', 600, 1400);
        await waitFor(() => expect(row()).toBe('translate3d(-300px,0,0)'));
        mouse('pointerup', 600, 1900); // held still before letting go
        await new Promise((done) => setTimeout(done, 200));
        expect(row()).toBe('translate3d(-300px,0,0)');
        mouse('pointerdown', 600, 2000);
        mouse('pointermove', 700, 2100);
        mouse('pointermove', 900, 2400);
        await waitFor(() => expect(row()).toMatch(/translate3d\(-?0(\.0+)?px/));
        mouse('pointerup', 900, 2900);
    }, 20_000);

    it('rolls on to the next bag when it is thrown', async () => {
        window.matchMedia = originalMatchMedia;
        Element.prototype.setPointerCapture = vi.fn();
        await pull();
        mouse('pointerdown', 900, 1000);
        for (let i = 1; i <= 6; i++) mouse('pointermove', 900 - i * 50, 1000 + i * 16);
        mouse('pointerup', 600, 1100);
        await waitFor(() => expect(said()).toContain('Booking 2, 26%'), { timeout: 8000 });
    }, 20_000);

    it('moves with the keyboard, a little or a whole bag, and stops at both ends', async () => {
        render(<Scanner />);
        const at = () => belt().getAttribute('aria-valuenow');
        // Small steps catch where the bag is fully read, so nobody has to hit it exactly
        for (let i = 0; i < 9 && !said().includes('%'); i++) {
            fireEvent.keyDown(belt(), { key: 'ArrowRight' });
            await new Promise((done) => setTimeout(done, 50));
        }
        expect(said()).toContain(chanceOf(byLine(69723).values));
        fireEvent.keyDown(belt(), { key: 'PageUp' });
        await waitFor(() => expect(at()).toBe('2'));
        fireEvent.keyDown(belt(), { key: 'End' });
        fireEvent.keyDown(belt(), { key: 'ArrowRight' });
        await waitFor(() => expect(at()).toBe(String(bookings.length)));
        fireEvent.keyDown(belt(), { key: 'Home' });
        await waitFor(() => expect(said()).toContain('Booking 1,'));
    });

    it('can change every one of the 14 things', async () => {
        await pull();
        for (const { id, label } of features) {
            pick(id);
            expect(document.querySelector('.tape')).toContainElement(screen.getByLabelText(label));
        }
    });

    it('says size and direction of a reason, never a share of the chance', async () => {
        await pull();
        const written = [...screen.getByRole('combobox', { name: 'Thing in the bag' }).querySelectorAll('option')].map((o) => o.textContent!);
        expect(written).toHaveLength(14);
        // Neither a percentage nor points: a log-odds contribution is not a share of anything
        for (const text of written) expect(text).not.toMatch(/%|percent|point|[+−-]\s?\d/i);
        expect(written[0]).toBe('Booked ahead: 315 days ahead. Raises it a lot');
    });

    it('shows what happened only after a guess, and keeps the score', async () => {
        await pull();
        expect(document.querySelector('.stamp')).toBeNull();
        fireEvent.click(button('Stayed'));
        expect(byLine(69723).canceled).toBe(true);
        expect(document.querySelector('.stamp')).toHaveTextContent('Canceled');
        expect(screen.getByRole('status')).toHaveTextContent('The model got it, you didn’t. You 0, model 1 of 1.');
    });

    it('marks a what-if and takes its real outcome away', async () => {
        await pull();
        fireEvent.click(button('Canceled'));
        pick('deposit_type_encoded');
        fireEvent.click(within(screen.getByRole('group', { name: 'Deposit type' })).getByRole('button', { name: 'Non-refundable' }));

        const changed = { ...byLine(69723).values, deposit_type_encoded: 'Non Refund' };
        await waitFor(() => expect(said()).toContain(chanceOf(changed)));
        expect(screen.getByText('chance in your what-if')).toBeInTheDocument();
        expect(screen.getByText(/Your what-if/)).toHaveTextContent('It was 67%.');
        expect(document.querySelector('.stamp')).toBeNull();
        expect(screen.queryByRole('button', { name: 'Canceled' })).not.toBeInTheDocument();
        expect(screen.getByText(/14,494 of all 14,587/)).toHaveTextContent('cannot say why');

        fireEvent.click(button('Put it back'));
        await waitFor(() => expect(said()).toContain(chanceOf(byLine(69723).values)));
        expect(document.querySelector('.stamp')).toHaveTextContent('Canceled');
    });

    it('turns the first bag into the second by its calendar alone', async () => {
        await pull();
        fireEvent.change(screen.getByRole('slider', { name: 'Booked ahead' }), { target: { value: '15' } });
        await waitFor(() => expect(said()).toContain(chanceOf(byLine(25334).values)));
    });

    it('is not a change when a fact is set back by hand', async () => {
        await pull();
        const lead = () => screen.getByRole('slider', { name: 'Booked ahead' });
        fireEvent.change(lead(), { target: { value: '20' } });
        expect(screen.getByText(/Your what-if/)).toBeInTheDocument();
        fireEvent.change(lead(), { target: { value: '315' } });
        expect(screen.queryByText(/Your what-if/)).not.toBeInTheDocument();
    });

    it('pulls the bag in when something is changed half way', async () => {
        render(<Scanner />);
        fireEvent.change(await screen.findByRole('slider', { name: 'Booked ahead' }), { target: { value: '15' } });
        await waitFor(() => expect(said()).toContain(chanceOf({ ...byLine(69723).values, lead_time: 15 })));
    });

    it('puts the calendar back when the finger turns out to be scrolling the page', async () => {
        await pull();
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
        expect(button('Canceled')).toBeInTheDocument();

        finger('pointerdown', 300); // a tap is meant for the slider
        fireEvent.change(lead, { target: { value: '200' } });
        finger('pointerup', 301);
        expect(lead).toHaveValue('200');
    });

    it('counts every quick press on Next, also while the belt is still moving', async () => {
        window.matchMedia = originalMatchMedia; // with motion
        await pull();
        for (let i = 0; i < 6; i++) {
            fireEvent.click(next());
            await new Promise((done) => setTimeout(done, 60));
        }
        await waitFor(() => expect(said()).toMatch(/^Booking 7, \S+ chance of canceling/), { timeout: 8000 });
    }, 20_000);

    it('judges a guess by the booking as it was made, not by an answer for a changed one', async () => {
        await pull();
        await goTo(25334); // 26%, and the guest stayed
        const second = byLine(25334);
        pick('deposit_type_encoded');
        fireEvent.click(button('Non-refundable'));
        await waitFor(() => expect(said()).toContain(chanceOf({ ...second.values, deposit_type_encoded: 'Non Refund' })));

        file.silent = true; // the answer for the original is still on its way
        fireEvent.click(button('Put it back'));
        fireEvent.click(button('Canceled'));
        expect(screen.getByRole('status')).toHaveTextContent('The model got it, you didn’t.');
        expect(said()).toContain(chanceOf(second.values));
    });

    it.each([1149, 37556])('brings every fact of line %i back exactly, one step there and one back', async (line) => {
        await pull();
        await goTo(line);
        for (const { id } of features) {
            pick(id);
            const more = screen.queryByRole('button', { name: /^More:/ });
            if (!more) continue;
            const less = screen.getByRole('button', { name: /^Less:/ });
            const [there, back] = more.getAttribute('aria-disabled') === 'true' ? [less, more] : [more, less];
            fireEvent.click(there);
            expect(screen.getByText(/Your what-if/), id).toBeInTheDocument();
            fireEvent.click(back);
            expect(screen.queryByText(/Your what-if/), id).not.toBeInTheDocument();
        }
    }, 15_000);

    it('offers whole weekend nights, and none for a stay without nights', async () => {
        await pull();
        pick('weekend_stay_ratio');
        expect(document.querySelector('.tape-fact')).toHaveTextContent('2 of 5 nights');
        fireEvent.click(button('More: Weekend share'));
        expect(document.querySelector('.tape-fact')).toHaveTextContent('3 of 5 nights');

        await goTo(96697);
        pick('weekend_stay_ratio');
        expect(document.querySelector('.tape-fact')).toHaveTextContent('No nights');
        expect(screen.queryByRole('slider', { name: 'Weekend share' })).not.toBeInTheDocument();
    });

    it('offers a refundable deposit only where one was booked, with how that went', async () => {
        await pull();
        pick('deposit_type_encoded');
        expect(screen.queryByRole('button', { name: 'Refundable' })).not.toBeInTheDocument();
        await goTo(4784);
        pick('deposit_type_encoded');
        expect(screen.getByText(/Only 162 of all 119,390 bookings were refundable, and 36 of those were canceled/)).toBeInTheDocument();
    });

    it('drops a note that a change has made untrue or that would give the outcome away', async () => {
        await pull();
        expect(note()).toHaveTextContent('differs only in its calendar');
        fireEvent.click(button('More: Booked ahead'));
        expect(note()).not.toHaveTextContent('calendar');
        await goTo(25334);
        expect(note()).not.toHaveTextContent('calendar');

        await goTo(27468);
        expect(note()).not.toHaveTextContent('miss');
        fireEvent.click(button('Canceled'));
        expect(note()).toHaveTextContent('guests who stayed');
        fireEvent.click(button('More: Booked ahead'));
        expect(note()).not.toHaveTextContent('stayed');
    });

    it('never drops the keyboard when a button disappears', async () => {
        await pull();
        const answer = () => screen.getByRole('group', { name: 'What really happened' });
        button('Canceled').focus();
        fireEvent.click(button('Canceled'));
        expect(answer()).toHaveFocus();
        pick('deposit_type_encoded');
        fireEvent.click(button('Non-refundable'));
        button('Put it back').focus();
        fireEvent.click(button('Put it back'));
        expect(answer()).toHaveFocus();
        button('Start over').focus();
        fireEvent.click(button('Start over'));
        expect(belt()).toHaveFocus();
    });

    it('remembers the belt over a reload, and starts over clean', async () => {
        await pull();
        fireEvent.click(button('Canceled'));
        await goTo(25334);
        await waitFor(() => expect(sessionStorage.getItem('searchflow-belt')).toContain('"pos":1'));
        cleanup();
        render(<Scanner />);
        await waitFor(() => expect(said()).toContain(chanceOf(byLine(25334).values)));
        fireEvent.click(screen.getByRole('button', { name: 'Previous bag' }));
        await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('You 1, model 1 of 1.'));

        fireEvent.click(button('Start over'));
        await waitFor(() => expect(said()).toBe('Booking 1, part way through'));
        expect(document.querySelector('.stamp')).toBeNull();
        fireEvent.click(next());
        expect(await screen.findByRole('button', { name: 'Canceled' })).toBeInTheDocument();
    });

    it('says so when the model cannot be loaded, and works after trying again', async () => {
        file.broken = true;
        render(<Scanner />);
        expect(await screen.findByRole('alert')).toHaveTextContent('The scanner could not start');
        fireEvent.click(button('Try again'));
        expect(await screen.findByRole('button', { name: 'Reload the page' })).toBeInTheDocument();
        cleanup();

        render(<Scanner />);
        await screen.findByRole('alert');
        file.broken = false;
        fireEvent.click(button('Try again'));
        await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
        fireEvent.click(next());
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
        expect(trackRecord(bandOf(0.9978))).toBe('Of 3,778 that scored 90 to 100%, 3,777 canceled.');
        expect(bandOf(1)).toBe(9);
        expect(bandOf(0.05)).toBe(0);
    });

    it('says how good the model is and is not, where the bookings come from and how they were chosen', () => {
        render(<HowGood chance={0.67} aboutRef={null} />);
        expect(screen.getByText(/24,141 bookings it had never seen/)).toHaveTextContent('right about 82% of them. Always answering “stayed” gets 62%.');
        expect(screen.getByText(/Your last suitcase/)).toHaveTextContent('Of 1,496 that scored 60 to 70%, 1,029 canceled.');
        const about = document.querySelector('#about')!;
        for (const truth of ['never saw them in training', 'Six are picked examples', 'The other 34 are a random draw', 'CC BY 4.0', 'Nuno Antonio, Ana de Almeida and Luis Nunes', 'not what the guest would have done', 'simulated traffic']) {
            expect(about).toHaveTextContent(truth);
        }
    });
});
