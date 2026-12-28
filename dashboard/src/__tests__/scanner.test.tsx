import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { Scanner } from '../components/xray/Scanner';
import { placesOn } from '../components/xray/Answers';
import { ScannerPage } from '../pages/ScannerPage';
import { applyEdit, changedFacts, weekendNights } from '../components/xray/edits';
import { HowGood, bandOf, trackRecord } from '../components/xray/HowGood';
import { LYING, STANDING, packBag, swell } from '../components/xray/pack';
import { chanceSoFar, measure } from '../components/xray/useBelt';
import { START, logit, pushes, showChance, toReading } from '../components/xray/reading';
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

    it('starts where the model does', () => {
        expect(START).toBeCloseTo(read(bookings[0].values).base, 3);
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

describe('the tags on the rim', () => {
    it.each([[1440, 720], [1280, 620], [768, 829], [390, 597], [320, 400], [844, 400]])('stay clear of everything in the case at %i wide', (width, height) => {
        const { shape, unit } = measure(width, height);
        const { top, height: tall, width: wide, left } = placesOn(shape, unit);
        expect(top + tall).toBeLessThanOrEqual(shape.inside.top * unit);
        expect(tall).toBeGreaterThanOrEqual(40);
        expect(left.canceled + wide).toBeLessThan(left.stayed);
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
    // Queries look at one part of the page each. The drawings hold hundreds of shapes, and jsdom needs seconds to
    // work out for all of them that they are hidden. Within its part, a query still skips whatever is hidden.
    const part = (selector: string) => within(document.querySelector<HTMLElement>(selector)!);
    const belt = () => {
        const el = document.querySelector<HTMLElement>('.handle')!;
        expect(el).toHaveAttribute('role', 'slider');
        expect(el).toHaveAccessibleName('Suitcases on the belt');
        return el;
    };
    const said = () => document.querySelector('.handle')!.getAttribute('aria-valuetext')!;
    const heard = () => document.querySelector('[data-heard]')!;
    const byLine = (line: number) => bookings.find((b) => b.line === line)!;
    const placeOf = (line: number) => Number(byLine(line).id.replace(/\D/g, ''));
    const chanceOf = (values: BookingValues) => `${showChance(engine.explain(values).chance)}% chance of canceling`;
    const desk = (name: string | RegExp) => part('.desk').getByRole('button', { name });
    const next = () => desk('Next bag');
    const tag = (name: 'Canceled' | 'Stayed') => part('.answers').getByRole('button', { name });
    const noTags = () => expect(document.querySelector('.answers')).toBeNull();
    const pick = (feature: string) => fireEvent.change(part('.desk').getByRole('combobox', { name: 'Thing in the bag' }), { target: { value: feature } });
    const days = () => part('.desk').getByRole('slider', { name: 'Booked ahead' });
    const truth = () => document.querySelector('.window .truth');
    const note = () => document.querySelector('.ask')!;
    const loaded = () => waitFor(() => expect(document.querySelectorAll('.window .item').length).toBeGreaterThan(0));
    async function pull(page: React.ReactElement = <Scanner />) {
        render(page);
        await loaded();
        fireEvent.click(next());
        await waitFor(() => expect(document.querySelector('.answers')).not.toBeNull(), { timeout: 8000 });
    }
    async function goTo(line: number) {
        for (let i = Number(belt().getAttribute('aria-valuenow')); i < placeOf(line); i++) fireEvent.click(next());
        await waitFor(() => expect(said()).toContain(chanceOf(byLine(line).values)));
    }
    /** A mouse with a time for every move, since a throw is about speed */
    const mouse = (type: string, x: number, at: number, y = 400, el = document.querySelector('.stage')!) => {
        const event = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, button: 0, buttons: type === 'pointerup' ? 0 : 1 });
        Object.defineProperties(event, { pointerId: { value: 1 }, pointerType: { value: 'mouse' }, timeStamp: { value: at } });
        fireEvent(el, event);
    };
    const row = () => document.querySelector<HTMLElement>('[data-row]')!.style.transform;
    const { pitch } = measure(1440, 720);

    beforeEach(() => { Element.prototype.setPointerCapture = vi.fn(); });

    it('starts with the first case part way through and says how far the number is', async () => {
        render(<Scanner />);
        await loaded();
        await waitFor(() => expect(said()).toMatch(/^Booking 1, part way through, \d+% so far$/));
        expect(document.querySelector('.number-name')).toHaveTextContent('chance so far');
        expect(note()).toHaveTextContent('Pull the suitcase through.');
        noTags();
        expect(heard()).toBeEmptyDOMElement();
    });

    it('can be reached as a slider among everything on the page', async () => {
        render(<Scanner />);
        expect(screen.getByRole('slider', { name: 'Suitcases on the belt' })).toBe(document.querySelector('.handle'));
    }, 20_000);

    it('follows the hand one to one, stays where it is let go, and goes back', async () => {
        window.matchMedia = originalMatchMedia; // with motion
        await pull();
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
        await waitFor(() => expect(parseFloat(row().split('(')[1])).toBeCloseTo(0, 6));
        mouse('pointerup', 900, 2900);
    }, 20_000);

    it.each([[300, 'a short throw'], [1400, 'one across the whole page']])('brings the next bag and never skips one: %i px, %s', async (way) => {
        window.matchMedia = originalMatchMedia;
        await pull();
        mouse('pointerdown', 1420, 1000);
        for (let i = 1; i <= 6; i++) mouse('pointermove', 1420 - (i * way) / 6, 1000 + i * 9);
        mouse('pointerup', 1420 - way, 1056);
        await waitFor(() => expect(said()).toContain('Booking 2, 26%'), { timeout: 8000 });
    }, 20_000);

    it('rolls a bag that is nearly through the rest of the way, and leaves one that is half way', async () => {
        await pull();
        const letGoAt = (share: number) => {
            mouse('pointerdown', 100, 1000);
            mouse('pointermove', 100 + share * pitch, 2000);
            mouse('pointerup', 100 + share * pitch, 3000);
        };
        letGoAt(0.28);
        await waitFor(() => expect(row()).toMatch(/translate3d\(-?0px/));
        letGoAt(0.5);
        await waitFor(() => expect(row()).toBe(`translate3d(${pitch / 2}px,0,0)`));
        noTags();
    });

    it('is there at once after a throw for people who ask for less motion', async () => {
        await pull();
        mouse('pointerdown', 900, 1000);
        for (let i = 1; i <= 6; i++) mouse('pointermove', 900 - i * 50, 1000 + i * 9);
        mouse('pointerup', 600, 1056);
        await waitFor(() => expect(row()).toBe(`translate3d(${-pitch}px,0,0)`));
    });

    it('moves with the keyboard, a little or a whole bag, and stops at both ends', async () => {
        render(<Scanner />);
        await loaded();
        const at = () => belt().getAttribute('aria-valuenow');
        // Small steps catch where the bag is fully read, so nobody has to hit it exactly
        for (let i = 0; i < 9 && !said().includes('chance of'); i++) {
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

    /** What one honest press of its control makes of each of the 14 things in the first bag */
    const PRESSED: Record<string, Partial<BookingValues> | string> = {
        lead_time: { lead_time: 316 }, adr: { adr: 145 }, previous_cancellations: { previous_cancellations: 1 },
        previous_bookings_not_canceled: { previous_bookings_not_canceled: 1 }, booking_changes: { booking_changes: 1 },
        total_of_special_requests: { total_of_special_requests: 2 }, days_in_waiting_list: { days_in_waiting_list: 1 },
        guests_total: { guests_total: 3 }, total_stay_nights: { total_stay_nights: 6, weekend_stay_ratio: 2 / 6 },
        weekend_stay_ratio: { weekend_stay_ratio: 3 / 5 },
        is_repeated_guest: 'Returning guest', deposit_type_encoded: 'Non-refundable', market_segment_encoded: 'Groups', customer_type_encoded: 'On a contract',
    };
    const CHOSEN: Partial<Record<string, Partial<BookingValues>>> = {
        is_repeated_guest: { is_repeated_guest: 1 }, deposit_type_encoded: { deposit_type_encoded: 'Non Refund' },
        market_segment_encoded: { market_segment_encoded: 'Groups' }, customer_type_encoded: { customer_type_encoded: 'Contract' },
    };
    it.each(features.map(({ id, label }) => [label, id] as const))('changes %s with its own control, asks the model exactly that, and puts it back', async (label, id) => {
        await pull();
        const { values } = byLine(69723);
        pick(id);
        const how = PRESSED[id];
        if (typeof how === 'string') {
            const control = part('.tape').getByLabelText(label);
            if (control instanceof HTMLSelectElement) fireEvent.change(control, { target: { value: [...control.options].find((o) => o.text === how)!.value } });
            else fireEvent.click(within(control).getByRole('button', { name: how }));
        } else fireEvent.click(desk(`More: ${label}`));

        const wanted = { ...values, ...(CHOSEN[id] ?? how as Partial<BookingValues>) };
        await waitFor(() => expect(vi.mocked(explain)).toHaveBeenCalledWith(wanted));
        await waitFor(() => expect(said()).toContain(chanceOf(wanted)));
        expect(document.querySelector('.status')).toHaveTextContent('Your what-if. It was 67%.');
        noTags();
        fireEvent.click(desk('Put it back'));
        await waitFor(() => expect(said()).toContain(chanceOf(values)));
        expect(tag('Canceled')).toBeInTheDocument();
    });

    it('says size and direction of a reason, never a share of the chance', async () => {
        await pull();
        const written = [...part('.desk').getByRole('combobox', { name: 'Thing in the bag' }).querySelectorAll('option')].map((o) => o.textContent!);
        expect(written).toHaveLength(14);
        // Neither a percentage nor points: a log-odds contribution is not a share of anything
        for (const text of written) expect(text).not.toMatch(/%|percent|point|[+−-]\s?\d/i);
        expect(written[0]).toBe('Booked ahead: 315 days ahead. Raises it a lot');
    });

    it('shows what happened only after a tag is on, and keeps the score', async () => {
        await pull();
        expect(truth()).toBeNull();
        fireEvent.click(tag('Stayed'));
        expect(byLine(69723).canceled).toBe(true);
        expect(truth()).toHaveTextContent('Canceled');
        expect(document.querySelector('.window .answered')).toHaveClass('now');
        expect(document.querySelector('.window .mine')).toHaveTextContent('Stayed');
        expect(document.querySelector('.status')).toHaveTextContent('The model got it, you didn’t. You 0, model 1 of 1.');
        noTags();
    });

    it('takes a tag that is pulled down onto the case, and lets one that is hardly moved swing back', async () => {
        await pull();
        const el = tag('Canceled');
        const drag = (dx: number, dy: number) => {
            mouse('pointerdown', 300, 1000, 200, el);
            mouse('pointermove', 300 + dx, 1100, 200 + dy, el);
            expect(el.style.transform).toContain(`translate(${dx}px, ${dy}px)`); // one to one
            mouse('pointerup', 300 + dx, 1200, 200 + dy, el);
            const click = new MouseEvent('click', { bubbles: true, detail: 1 });
            if (el.isConnected) fireEvent(el, click);
        };
        drag(14, 9);
        expect(truth()).toBeNull();
        expect(el.style.transform).toBe('');
        const before = row();
        drag(30, 120);
        expect(truth()).toHaveTextContent('Canceled');
        expect(row()).toBe(before); // the belt has nothing to do with it
    });

    it('is heard with the name of its booking, and only while that one is there', async () => {
        await pull();
        await goTo(25334);
        fireEvent.click(tag('Canceled'));
        expect(heard()).toHaveTextContent('Booking 2: stayed. The model got it, you didn’t. You 0, model 1 of 1.');
        await goTo(1149);
        expect(heard()).toHaveTextContent('Booking 3: 43% chance of canceling');
        for (const drawn of document.querySelectorAll('.answered')) expect(drawn).toHaveAttribute('aria-hidden', 'true');
    });

    it('marks a what-if and takes its real outcome away', async () => {
        await pull();
        fireEvent.click(tag('Canceled'));
        pick('deposit_type_encoded');
        fireEvent.click(desk('Non-refundable'));
        const changed = { ...byLine(69723).values, deposit_type_encoded: 'Non Refund' };
        await waitFor(() => expect(said()).toContain(chanceOf(changed)));
        expect(document.querySelector('.number-name')).toHaveTextContent('chance in your what-if');
        expect(truth()).toBeNull();
        noTags();
        expect(document.querySelector('.tape-note')).toHaveTextContent('14,494 of all 14,587 bookings marked non-refundable were canceled. The records cannot say why.');

        fireEvent.click(desk('Put it back'));
        await waitFor(() => expect(said()).toContain(chanceOf(byLine(69723).values)));
        expect(truth()).toHaveTextContent('Canceled');
        expect(document.querySelector('.answered.now')).toBeNull(); // it was stamped before, not again
    });

    it('turns the first bag into the second by its calendar alone, and the tag outside says so', async () => {
        await pull();
        fireEvent.change(days(), { target: { value: '15' } });
        await waitFor(() => expect(said()).toContain(chanceOf(byLine(25334).values)));
        const [first, second] = document.querySelectorAll('.hall .tag');
        expect(first).toHaveTextContent('what if15days ahead');
        expect(second).toHaveTextContent('booked15days ahead');
        fireEvent.click(desk('Put it back'));
        expect(document.querySelector('.hall .tag')).toHaveTextContent('booked315days ahead');
    });

    it('comes back whole after a reload with a changed booking', async () => {
        await pull();
        fireEvent.change(days(), { target: { value: '15' } });
        await waitFor(() => expect(said()).toContain('26%'));
        await waitFor(() => expect(sessionStorage.getItem('searchflow-belt')).toContain('"lead_time":15'));
        cleanup();
        vi.mocked(explain).mockClear();

        render(<Scanner />);
        // Never a comparison with nothing behind it
        expect(document.querySelector('.status')).not.toHaveTextContent('It was');
        await waitFor(() => expect(said()).toContain('Booking 1, 26%'));
        expect(document.querySelector('.status')).toHaveTextContent('Your what-if. It was 67%.');
        expect(document.querySelectorAll('.window .on-belt')[0].querySelectorAll('.item')).toHaveLength(14);
        expect(vi.mocked(explain).mock.calls[0][0]).toEqual(byLine(69723).values); // the real one first
        fireEvent.click(desk('Put it back'));
        await waitFor(() => expect(said()).toContain('67%'));
        expect(tag('Stayed')).toBeInTheDocument();
    });

    it('never calls a changed booking a real one below, and forgets it when starting over', async () => {
        await pull(<MemoryRouter><ScannerPage /></MemoryRouter>);
        const below = () => document.querySelector('.good figcaption')!;
        await waitFor(() => expect(below()).toHaveTextContent('Of 1,496 that scored 60 to 70%, 1,029 canceled. Your last suitcase is one of these.'));
        fireEvent.change(days(), { target: { value: '0' } });
        await waitFor(() => expect(below()).toHaveTextContent('Of 5,670 that scored 0 to 10%, 337 canceled. Your what-if lands here.'));
        fireEvent.click(desk('Start over'));
        await waitFor(() => expect(below()).not.toHaveTextContent('Your'));
    });

    it('is not a change when a fact is set back by hand', async () => {
        await pull();
        fireEvent.change(days(), { target: { value: '20' } });
        await waitFor(() => expect(document.querySelector('.status')).toHaveTextContent('Your what-if'));
        fireEvent.change(days(), { target: { value: '315' } });
        expect(document.querySelector('.status')).toBeEmptyDOMElement();
    });

    it('pulls the bag in when something is changed half way', async () => {
        render(<Scanner />);
        await loaded();
        fireEvent.change(days(), { target: { value: '15' } });
        await waitFor(() => expect(said()).toContain(chanceOf({ ...byLine(69723).values, lead_time: 15 })));
    });

    it('puts the calendar back when the finger turns out to be scrolling the page', async () => {
        await pull();
        const lead = days();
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
        expect(tag('Canceled')).toBeInTheDocument();

        finger('pointerdown', 300); // a tap is meant for the slider
        fireEvent.change(lead, { target: { value: '200' } });
        finger('pointerup', 301);
        expect(lead).toHaveValue('200');
    });

    /** A stage as wide as this, since jsdom has no layout */
    const wide = (width: number, height: number) => {
        vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(width);
        vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(height);
    };

    it.each([['desktop', 1440, 720], ['phone', 390, 597]])('counts every quick press on Next while the bags pass, and keeps the focus there: %s', async (_, width, height) => {
        wide(width, height);
        window.matchMedia = originalMatchMedia; // with motion
        await pull();
        expect(document.querySelector('.stage')!.classList.contains('phone')).toBe(width < 760);
        const button = next();
        button.focus();
        for (let i = 0; i < 6; i++) {
            expect(button).toBeInTheDocument();
            fireEvent.click(button);
            await new Promise((done) => setTimeout(done, 60));
            // Nothing about the outcome shows while a bag is on its way
            expect(truth()).toBeNull();
            expect(heard()).not.toHaveTextContent(/stayed|canceled\./i);
        }
        await waitFor(() => expect(said()).toMatch(/^Booking 7, \S+ chance of canceling/), { timeout: 8000 });
        expect(tag('Canceled')).toBeInTheDocument();
        expect(button).toHaveFocus();
        vi.restoreAllMocks();
    }, 20_000);

    it('never puts more than two choices beside each other on a phone, and keeps the guess away from them', async () => {
        wide(390, 597);
        await pull();
        pick('customer_type_encoded');
        const choice = part('.desk').getByRole('combobox', { name: 'Customer type' });
        fireEvent.change(choice, { target: { value: 'Transient-Party' } });
        await waitFor(() => expect(said()).toContain(chanceOf({ ...byLine(69723).values, customer_type_encoded: 'Transient-Party' })));
        expect(truth()).toBeNull();
        expect(document.querySelector('.desk')!.contains(document.querySelector('.answers'))).toBe(false);
        for (const name of ['Start over', 'Put it back']) expect(desk(name)).toBeInTheDocument();
        expect(document.querySelector('.turn')).toHaveTextContent('picked example');
        vi.restoreAllMocks();
    });

    it('judges a guess by the booking as it was made, not by an answer for a changed one', async () => {
        await pull();
        await goTo(25334); // 26%, and the guest stayed
        const second = byLine(25334);
        pick('deposit_type_encoded');
        fireEvent.click(desk('Non-refundable'));
        await waitFor(() => expect(said()).toContain(chanceOf({ ...second.values, deposit_type_encoded: 'Non Refund' })));

        file.silent = true; // the answer for the original is still on its way
        fireEvent.click(desk('Put it back'));
        fireEvent.click(tag('Canceled'));
        expect(document.querySelector('.status')).toHaveTextContent('The model got it, you didn’t.');
        expect(said()).toContain(chanceOf(second.values));
    });

    it.each([1149, 37556])('brings every fact of line %i back exactly, one step there and one back', async (line) => {
        await pull();
        await goTo(line);
        for (const { id } of features) {
            pick(id);
            const more = part('.desk').queryByRole('button', { name: /^More:/ });
            if (!more) continue;
            const [there, back] = more.getAttribute('aria-disabled') === 'true' ? [desk(/^Less:/), more] : [more, desk(/^Less:/)];
            fireEvent.click(there);
            await waitFor(() => expect(document.querySelector('.status'), id).toHaveTextContent('Your what-if'));
            fireEvent.click(back);
            expect(document.querySelector('.status'), id).toBeEmptyDOMElement();
        }
    }, 15_000);

    it('offers whole weekend nights, and none for a stay without nights', async () => {
        await pull();
        pick('weekend_stay_ratio');
        expect(document.querySelector('.tape-fact')).toHaveTextContent('2 of 5 nights');
        fireEvent.click(desk('More: Weekend share'));
        await waitFor(() => expect(document.querySelector('.tape-fact')).toHaveTextContent('3 of 5 nights'));

        await goTo(96697);
        pick('weekend_stay_ratio');
        expect(document.querySelector('.tape-fact')).toHaveTextContent('No nights');
        expect(part('.desk').queryByRole('slider', { name: 'Weekend share' })).not.toBeInTheDocument();
    }, 15_000);

    it('offers a refundable deposit only where one was booked, with how that went', async () => {
        await pull();
        pick('deposit_type_encoded');
        expect(part('.desk').queryByRole('button', { name: 'Refundable' })).not.toBeInTheDocument();
        await goTo(4784);
        pick('deposit_type_encoded');
        expect(document.querySelector('.tape-note')).toHaveTextContent('Only 162 of all 119,390 bookings had a refundable deposit, and 36 of those were canceled.');
    });

    it('compares a bag with the next only once it is done, and drops what a change made untrue or would give away', async () => {
        render(<Scanner />);
        await loaded();
        expect(note()).not.toHaveTextContent('calendar');
        fireEvent.click(next());
        await waitFor(() => expect(note()).toHaveTextContent('What happened? Pull a tag.'));
        fireEvent.click(tag('Stayed'));
        expect(note()).toHaveTextContent('Up next: to the model, only the calendar differs.');
        fireEvent.click(desk('More: Booked ahead'));
        expect(note()).not.toHaveTextContent('calendar');
        await goTo(25334);
        expect(note()).not.toHaveTextContent('calendar');

        await goTo(27468);
        expect(note()).not.toHaveTextContent('miss');
        fireEvent.click(tag('Canceled'));
        expect(note()).toHaveTextContent('guests who stayed');
        fireEvent.click(desk('More: Booked ahead'));
        expect(note()).not.toHaveTextContent('stayed');
    }, 15_000);

    it('never drops the keyboard when a button disappears', async () => {
        await pull();
        const status = () => part('.desk').getByRole('group', { name: 'Result' });
        tag('Canceled').focus();
        fireEvent.click(tag('Canceled'));
        expect(status()).toHaveFocus();
        pick('deposit_type_encoded');
        fireEvent.click(desk('Non-refundable'));
        await waitFor(() => desk('Put it back').focus());
        fireEvent.click(desk('Put it back'));
        expect(status()).toHaveFocus();
        desk('Start over').focus();
        fireEvent.click(desk('Start over'));
        expect(belt()).toHaveFocus();
    });

    it('remembers the belt over a reload, and starts over clean', async () => {
        await pull();
        fireEvent.click(tag('Canceled'));
        await goTo(25334);
        await waitFor(() => expect(sessionStorage.getItem('searchflow-belt')).toContain('"pos":1'));
        cleanup();
        render(<Scanner />);
        await waitFor(() => expect(said()).toContain(chanceOf(byLine(25334).values)));
        fireEvent.click(desk('Previous bag'));
        await waitFor(() => expect(document.querySelector('.status')).toHaveTextContent('You 1, model 1 of 1.'));

        fireEvent.click(desk('Start over'));
        await waitFor(() => expect(said()).toMatch(/^Booking 1, part way through/));
        expect(truth()).toBeNull();
        fireEvent.click(next());
        await waitFor(() => expect(tag('Canceled')).toBeInTheDocument());
    });

    it('says so when the model cannot be loaded, and works after trying again', async () => {
        file.broken = true;
        render(<Scanner />);
        await waitFor(() => expect(part('.stage').getByRole('alert')).toHaveTextContent('The scanner could not start'));
        fireEvent.click(part('.stuck').getByRole('button', { name: 'Try again' }));
        await waitFor(() => expect(part('.stuck').getByRole('button', { name: 'Reload the page' })).toBeInTheDocument());
        cleanup();

        render(<Scanner />);
        await waitFor(() => expect(document.querySelector('.stuck')).not.toBeNull());
        file.broken = false;
        fireEvent.click(part('.stuck').getByRole('button', { name: 'Try again' }));
        await waitFor(() => expect(document.querySelector('.stuck')).toBeNull());
        fireEvent.click(next());
        await waitFor(() => expect(said()).toContain('% chance of canceling'));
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
        render(<HowGood read={{ chance: 0.67, real: true }} aboutRef={null} />);
        expect(screen.getByText(/24,141 bookings it had never seen/)).toHaveTextContent('right about 82% of them. Always answering “stayed” gets 62%.');
        expect(screen.getByText(/Your last suitcase/)).toHaveTextContent('Of 1,496 that scored 60 to 70%, 1,029 canceled.');
        const about = document.querySelector('#about')!;
        for (const truth of ['never saw them in training', 'Six are picked examples', 'The other 34 are a random draw', 'CC BY 4.0', 'Nuno Antonio, Ana de Almeida and Luis Nunes', 'not what the guest would have done', 'simulated traffic', 'worked out afterwards from the payments', 'only be known later']) {
            expect(about).toHaveTextContent(truth);
        }
    });
});
