import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { StrictMode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { placesOn } from '../components/xray/Answers';
import { REST, SUITCASES, calendarSize, chanceSoFar, comparedWith, effectOf, factsOf } from '../components/xray/contents';
import { STOPS, stopsFor } from '../components/xray/Bar';
import { HowGood, bandOf, trackRecord } from '../components/xray/HowGood';
import { START, showChance, shortFact, toReading } from '../components/xray/reading';
import { Scanner } from '../components/xray/Scanner';
import { LETTER, LINE, RIM, drawnAt, inLines, reachOf, shapeFor } from '../components/xray/shape';
import { measure, placeOf } from '../components/xray/usePull';
import { ScannerPage } from '../pages/ScannerPage';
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
    sessionStorage.clear();
    window.matchMedia = ((query: string) => ({ ...originalMatchMedia(query), matches: query.includes('reduced-motion') })) as typeof window.matchMedia;
});
afterEach(() => { window.matchMedia = originalMatchMedia; });

const byLine = (line: number) => bookings.find((b) => b.line === line)!;
const factsIn = (values: BookingValues) => factsOf(read(values), values);
/** Windows with a scene this large */
const SCENES = [[1440, 707], [1280, 607], [1280, 527], [1200, 407], [1024, 407], [768, 831], [390, 653], [390, 521], [360, 497], [844, 350], [1920, 887]];

describe('what is in a case', () => {
    it('is the days booked ahead, the three others that count most and everything else, and ends exactly at the answer', () => {
        for (const { values } of bookings) {
            const reading = read(values);
            const { factors } = reading;
            const facts = factsIn(values);
            expect(factors).toHaveLength(14);
            expect(facts).toHaveLength(5);
            expect(facts[0].id).toBe('lead_time');
            expect(facts[4]).toMatchObject({ id: REST, label: 'Everything else' });
            const push = (id: string) => Math.abs(factors.find((f) => f.feature === id)!.value);
            const least = Math.min(...facts.slice(1, 4).map((f) => push(f.id)));
            for (const f of factors) if (!facts.some(({ id }) => id === f.feature)) expect(push(f.feature)).toBeLessThanOrEqual(least);
            // Not only by definition: the five add up to it
            const nearly = chanceSoFar({ ...reading, chance: NaN }, [...facts, { id: 'none', label: '', value: 0 }], 5);
            expect(nearly).toBeCloseTo(reading.chance, 5);
            expect(chanceSoFar(reading, facts, 5)).toBe(reading.chance);
        }
    });

    it('says in words what each does, and the number steps that way, once for each', () => {
        for (const { values } of bookings) {
            const reading = read(values);
            const facts = factsIn(values);
            expect(chanceSoFar(reading, facts, 0)).toBeCloseTo(reading.base, 6);
            facts.forEach(({ value }, i) => {
                const [before, now] = [chanceSoFar(reading, facts, i), chanceSoFar(reading, facts, i + 1)];
                if (effectOf(value).startsWith('raises')) expect(now).toBeGreaterThan(before);
                else if (effectOf(value).startsWith('lowers')) expect(now).toBeLessThan(before);
                else expect(Math.abs(now - before)).toBeLessThan(0.006);
            });
        }
        expect([1.3, 0.5, 0.1, 0.01, -0.01, -0.1, -0.5, -1.3].map(effectOf)).toEqual([
            'raises it a lot', 'raises it', 'raises it a little', 'hardly changes it', 'hardly changes it', 'lowers it a little', 'lowers it', 'lowers it a lot',
        ]);
    });

    it('is the same in the two that are compared, but for the days, and quite the same in the other two', () => {
        const [first, second, third, fourth] = SUITCASES.map((b) => factsIn(b.values));
        const words = (facts: typeof first) => facts.map((f) => `${f.label} ${effectOf(f.value)}`);
        expect(words(first)).toEqual(['315 days ahead raises it a lot', '1 special request lowers it', 'No deposit lowers it', 'Travel website raises it', 'Everything else raises it']);
        expect(second.slice(1).map((f) => f.label)).toEqual(first.slice(1).map((f) => f.label));
        expect(words(second)[0]).toBe('15 days ahead lowers it a little');
        expect(fourth).toEqual(third);
        // What the page says about them: 14 facts, one different, and none
        const other = Object.entries(SUITCASES[1].values).filter(([k, v]) => SUITCASES[0].values[k as keyof BookingValues] !== v);
        expect(other).toEqual([['lead_time', 15]]);
        expect(SUITCASES[3].values).toEqual(SUITCASES[2].values);
        // So the date alone takes the model's answer from the one to the other, in one step. The rest of the booking is another one.
        expect(comparedWith(1)).toBe(SUITCASES[0]);
        expect(SUITCASES.filter((_, n) => comparedWith(n))).toHaveLength(1);
        expect(read({ ...SUITCASES[0].values, lead_time: 15 }).chance).toBe(read(SUITCASES[1].values).chance);
        expect(SUITCASES[1].hotel).not.toBe(SUITCASES[0].hotel);
    });

    it.each(SCENES)('has room for every word, a calendar that shows the time, and one thing after the other at %i by %i', (width, height) => {
        const { shape, unit, phone } = measure(width, height);
        const { slots, body, text } = shape;
        expect(text * unit).toBeGreaterThanOrEqual(12.99);
        for (const { values } of bookings) {
            const facts = factsIn(values);
            const reach = reachOf(facts, shape, values.lead_time);
            reach.forEach((right, i) => {
                expect(right, facts[i].label).toBeGreaterThan(shape.w * 0.1); // nothing counts while the case waits
                expect(right).toBeLessThan(shape.w); // and all of it once it is in
                if (i) expect(right).toBeGreaterThan(reach[i - 1] + 10);
            });
            for (const days of [values.lead_time, 20]) {
                const boxes = facts.map((f, i) => {
                    const lines = [...inLines(f.label, slots[i].letters), ...inLines(effectOf(f.value), slots[i].letters)];
                    return { ...slots[i], name: f.label, half: (Math.max(...lines.map((l) => l.length)) * text * LETTER) / 2, top: slots[i].foot - drawnAt(f, slots[i], days).h, bottom: slots[i].foot + 5 + lines.length * text * LINE };
                });
                for (const [i, a] of boxes.entries()) {
                    expect(a.top, a.name).toBeGreaterThan(body.y + RIM);
                    expect(a.bottom, a.name).toBeLessThanOrEqual(body.y + body.height + 1);
                    expect(a.x - a.half, a.name).toBeGreaterThan(body.x - 3);
                    expect(a.x + a.half, a.name).toBeLessThan(body.x + body.width + 3);
                    for (const b of boxes.slice(i + 1)) {
                        const apart = Math.abs(a.x - b.x) >= a.half + b.half - 2 || Math.min(a.bottom, b.bottom) <= Math.max(a.top, b.top) + 1;
                        expect(apart, `${a.name} and ${b.name}`).toBe(true);
                    }
                }
            }
        }
        const heights = (days: number) => factsIn(byLine(69723).values).map((f, i) => drawnAt(f, slots[i], days).h);
        const [large, ...others] = heights(315);
        expect(large).toBeGreaterThan(Math.max(...others) * (phone ? 1.25 : 1.5));
        expect(heights(12)[0]).toBeLessThan(large * 0.45);
        expect([1, 15, 100, 315, 365].map(calendarSize)).toEqual([1, 15, 100, 315, 365].map(calendarSize).sort((a, b) => a - b));
        expect(shapeFor({ w: 250, h: 340 }, true).shape.w).toBe(340);
    });

    it('is named in short, plain words', () => {
        for (const { values } of bookings) for (const { id } of features) expect(shortFact(id, values).length).toBeLessThan(id === 'booking_changes' ? 24 : 19);
        expect(shortFact('market_segment_encoded', byLine(69723).values)).toBe('Travel website');
    });

    it('never calls a chance certain, and knows where the model starts before it is there', () => {
        expect([0.0004, 0.004, 0.006, 0.5, 0.994, 0.9978].map(showChance)).toEqual(['<1', '<1', '1', '50', '99', '>99']);
        expect(START).toBeCloseTo(read(bookings[0].values).base, 3);
    });
});

describe('the belt', () => {
    it.each(SCENES)('holds a whole case in the scanner, shows its tag and handle before, and then only an edge of the next at %i by %i', (width, height) => {
        const size = measure(width, height);
        const { line, bag, unit, shape, phone } = size;
        const at = (which: Parameters<typeof placeOf>[0], pos: number) => placeOf(which, pos, size);
        expect(line / width).toBeCloseTo(0.64, 1);
        expect((width - at('current', 0)) / unit).toBeGreaterThan(shape.w / 2 + 50); // past the whole handle
        if (phone) expect((width - at('current', 0)) / unit).toBeGreaterThan(shape.w * 0.115 + 150); // and the whole tag
        expect(at('current', 1)).toBeGreaterThanOrEqual(0);
        expect(at('current', 1) + bag).toBeLessThanOrEqual(line);
        expect(shape.h * unit + size.belt).toBeLessThan(height);
        // The next one is out of sight at first. Then its edge peeks in, too little for its tag, and from there it comes to wait.
        expect(at('following', 0)).toBeGreaterThanOrEqual(width);
        expect(width - at('following', 1)).toBeGreaterThan(20);
        expect(width - at('following', 1)).toBeLessThan(shape.w * unit * 0.24);
        expect(at('current', -1)).toBeCloseTo(at('following', 1), 6);
        for (let pos = -1; pos <= 1; pos += 0.1) expect(at('following', pos) - at('current', pos)).toBeGreaterThanOrEqual(bag);
        expect(at('leaving', -1)).toBeCloseTo(at('current', 1), 6);
        expect(at('leaving', 0) + bag).toBeLessThan(0);
        for (let pos = -1; pos <= 0; pos += 0.1) expect(at('current', pos) - at('leaving', pos)).toBeGreaterThanOrEqual(bag);
    });

    it.each(SCENES)('keeps the tags clear of what is in the case and of the number at %i by %i', (width, height) => {
        const size = measure(width, height);
        const { shape, unit } = size;
        const places = placesOn(shape, size);
        expect(places.height).toBeGreaterThanOrEqual(44);
        expect(places.top + places.height).toBeLessThanOrEqual((shape.body.y + RIM) * unit + 0.01);
        expect(places.left.canceled + places.width).toBeLessThan(places.left.stayed);
        // All text stands above the tags: the number, the line for the question and, where it is stacked, what the page is about
        const head = height - size.asked;
        expect(head).toBeLessThan(height - size.belt - shape.h * unit + places.top);
        expect(size.digits).toBeGreaterThanOrEqual(58);
        expect(head - size.digits * 0.82 - (size.phone ? 36 : 28)).toBeGreaterThan(size.stacked ? 112 : 10);
    });
});

describe('Scanner', () => {
    // Queries look at one part of the page each. Within its part, a query skips whatever is hidden.
    const part = (selector: string) => within(document.querySelector<HTMLElement>(selector)!);
    const handle = () => document.querySelector<HTMLElement>('.handle')!;
    const said = () => handle().getAttribute('aria-valuetext')!;
    const place = () => Number(/\d+/.exec(said())![0]);
    const number = () => document.querySelector('.number')!.textContent;
    const about = () => document.querySelector('.about')!;
    const line = () => document.querySelector('.say')!;
    const heard = () => document.querySelector('[data-heard]')!;
    const asked = () => document.querySelector('.asked');
    const SAYS = 'Another real booking. To the computer, only the date is different: 15 days ahead, not 315.';
    const ASK = 'What do you think? Pull a tag.';
    const verdict = () => (truth() ? asked()!.textContent : '');
    const truth = () => document.querySelector('.scanner .truth');
    const glow = () => document.querySelector('.glow')!.className.replace('glow', '').trim();
    const button = (name: string) => part('.desk').getByRole('button', { name });
    const noButton = (name: string) => expect(part('.desk').queryByRole('button', { name })).toBeNull();
    const tag = (name: 'Canceled' | 'Stayed') => part('.answers').getByRole('button', { name });
    const noTags = () => expect(document.querySelector('.answers')).toBeNull();
    const days = () => part('.desk').getByRole('slider', { name: 'Days booked ahead' });
    const grab = () => document.querySelector('.grab');
    /** Moves the bar to this many days, which has to be one of its stops */
    const setDays = (booked: number, to: number) => {
        expect(stopsFor(booked)).toContain(to);
        fireEvent.change(days(), { target: { value: String(stopsFor(booked).indexOf(to)) } });
    };
    const chanceOf = (values: BookingValues) => `${showChance(engine.explain(values).chance)}%`;
    const items = () => [...([...document.querySelectorAll('.scanner .case')].at(-1)?.querySelectorAll('.item') ?? [])];
    const shown = () => items().filter((el) => !el.classList.contains('coming')).length;
    /** Left edge of a case, the current one unless another is asked for */
    const x = (i = place() - 1) => parseFloat(document.querySelector<HTMLElement>(`[data-case="${i}"]`)!.style.transform.split('(')[1]);
    const frames = (ms = 300) => new Promise((done) => setTimeout(done, ms));
    const loaded = () => waitFor(() => expect(items()).toHaveLength(5));
    const inside = () => waitFor(() => expect(document.querySelector('.answers')).not.toBeNull(), { timeout: 15_000 });
    /** At rest, with the date and the way on */
    const told = () => waitFor(() => expect(document.querySelector('.date')).not.toBeNull(), { timeout: 4000 });
    const size = measure(1440, 700);
    const whole = size.waiting - size.inside;
    /** With motion, on a page that a visitor has already taken over */
    const byHand = async (n = 0, more = {}) => {
        window.matchMedia = originalMatchMedia;
        sessionStorage.setItem('searchflow-cases', JSON.stringify({ n, done: false, guesses: {}, mine: true, ...more }));
        const page = render(<Scanner />);
        await loaded();
        return page;
    };
    async function pull() {
        fireEvent.keyDown(handle(), { key: 'Enter' });
        await inside();
    }
    async function guessed(name: 'Canceled' | 'Stayed' = 'Canceled') {
        await byHand();
        await pull();
        fireEvent.click(tag(name));
        await told();
    }
    /** A pointer with a time for every move, since a throw is about speed */
    const touch = (type: string, at: number, time: number, y = 200, pointerType = 'mouse', el = document.querySelector('.scene')!) => {
        const event = new MouseEvent(type, { bubbles: true, clientX: at, clientY: y, button: 0, buttons: type === 'pointerup' ? 0 : 1 });
        Object.defineProperties(event, { pointerId: { value: 1 }, pointerType: { value: pointerType }, timeStamp: { value: time } });
        fireEvent(el, event);
    };
    const drag = (way: number, ms: number) => {
        touch('pointerdown', 1000, 1000);
        for (let i = 1; i <= 6; i++) touch('pointermove', 1000 - (i * way) / 6, 1000 + i * ms);
        touch('pointerup', 1000 - way, 1000 + 6 * ms + (ms > 50 ? 500 : 2)); // a slow hand rests before it lets go
    };
    const finger = (type: string, at: number, y: number, time: number) => touch(type, at, time, y, 'touch');

    beforeEach(() => { Element.prototype.setPointerCapture = vi.fn(); });
    afterEach(() => { vi.restoreAllMocks(); });

    describe('by itself', () => {
        beforeEach(() => { window.matchMedia = originalMatchMedia; }); // with motion

        it('shows the first two from start to end without a hand, and then rests', async () => {
            render(<StrictMode><Scanner /></StrictMode>);
            const seen: string[] = [];
            const lights = new Set<string>();
            const began = performance.now();
            while (!document.querySelector('.next') && performance.now() - began < 50_000) {
                const now = `${place()}: ${number()} ${line().textContent}${truth() ? ` [${truth()!.textContent}]` : ''}${asked()!.textContent ? ` ${asked()!.textContent}` : ''}`;
                if (seen.at(-1) !== now) seen.push(now);
                if (glow()) lights.add(`${place()}: ${shown()} ${glow()}`);
                // The bar never shows up in between
                expect(document.querySelector('.date') === null || !!document.querySelector('.next')).toBe(true);
                await frames(10);
            }
            const steps = (n: number) => { const { values } = SUITCASES[n]; return [0, 1, 2, 3, 4, 5].map((i) => `${n + 1}: ${showChance(chanceSoFar(read(values), factsIn(values), i))}%`); };
            const first = steps(0);
            expect(seen).toEqual([
                ...first.map((s) => `${s} `), `${first[5]}  ${ASK}`, `${first[5]}  [They canceled]`, `${first[5]}  [They canceled] The computer was right.`,
                // The second one starts at the first one's number. Only the date goes through the beam, and nobody is asked again.
                `2: 67% ${SAYS} [They canceled]`, `2: 67% ${SAYS}`, `2: 26% ${SAYS}`, `2: 26% ${SAYS} [They stayed]`,
            ]);
            // The beam has the colour of what has just counted, never of what is still to come
            expect([...lights]).toEqual(['1: 1 up', '1: 2 down', '1: 3 down', '1: 4 up', '1: 5 up', '2: 5 down']);
            expect(performance.now() - began).toBeGreaterThan(20_000);
            expect(verdict()).toBe('The computer was right.');
            expect(button('Next suitcase')).toBeInTheDocument();
            noButton('Pause');
            expect(line().textContent).toBe(''); // nobody guessed, so nobody is judged
            expect(items().map((el) => el.textContent)).toEqual(['15 days aheadnot 315', '1 special request', 'No deposit', 'Travel website', 'Everything else']);
            expect(grab()).toHaveTextContent('Drag the suitcase into the scanner.');
            const rest = x();
            await frames(400);
            expect(x()).toBe(rest);
        }, 65_000);

        it('stops at once under a finger and stays there for whoever taps, but goes on for whoever scrolls the page', async () => {
            render(<Scanner />);
            await loaded();
            await waitFor(() => expect(shown()).toBeGreaterThan(0), { timeout: 5000 });
            finger('pointerdown', 700, 300, 1000);
            const there = x();
            await frames(150);
            expect(x()).toBe(there);
            for (let i = 1; i < 6; i++) finger('pointermove', 700 - i, 300 - i * 12, 1000 + i * 10);
            await waitFor(() => expect(x()).toBeLessThan(there - 5), { timeout: 3000 });
            finger('pointercancel', 695, 230, 1100);
            expect(button('Pause')).toBeInTheDocument();

            finger('pointerdown', 700, 300, 3000);
            finger('pointerup', 700, 300, 3050);
            const stopped = x();
            await frames(400);
            expect(x()).toBe(stopped);
            expect(line()).toHaveTextContent('Drag the suitcase into the scanner.');
            fireEvent.click(button('Play')); // and nobody has to
            await waitFor(() => expect(x()).toBeLessThan(stopped - 5), { timeout: 3000 });
        }, 20_000);

        it('is taken over by a pull, right where it is, and then waits for the hand with every case', async () => {
            render(<Scanner />);
            await loaded();
            await waitFor(() => expect(shown()).toBeGreaterThan(0), { timeout: 5000 });
            touch('pointerdown', 1000, 1000);
            const there = x();
            touch('pointermove', 900, 1500);
            expect(x()).toBeCloseTo(there - 100, 3);
            // Nothing tells a hand to do what it is doing
            noButton('Pause');
            noButton('Play');
            expect(line().textContent).toBe('');
            touch('pointermove', 1100, 2500);
            expect(x()).toBeCloseTo(Math.min(there + 100, size.waiting), 3);
            touch('pointerup', 1100, 3500);
            noButton('Pause');
            noButton('Play');
            await pull();
            fireEvent.click(tag('Stayed'));
            await told();
            fireEvent.click(button('Next suitcase'));
            await waitFor(() => expect(x()).toBe(size.waiting), { timeout: 3000 });
            await frames(1200);
            expect(x()).toBe(size.waiting);
            expect(document.querySelector('.hint')).toHaveTextContent('Drag the suitcase into the scanner.');
        }, 25_000);

        it('says beside the next one that it can be grabbed, until somebody has done it', async () => {
            sessionStorage.setItem('searchflow-cases', JSON.stringify({ n: 1, done: true, guesses: { [SUITCASES[1].id]: { computer: true } } }));
            render(<Scanner />);
            await told();
            expect(grab()).not.toBeNull();
            touch('pointerdown', 1400, 1000);
            touch('pointermove', 1300, 2000);
            expect(grab()).toBeNull();
            touch('pointermove', 1400 - (size.edge - size.inside), 9000);
            touch('pointerup', 1400 - (size.edge - size.inside), 10_000);
            await inside();
            expect(place()).toBe(3);
            fireEvent.click(tag('Stayed'));
            await told();
            expect(grab()).toBeNull();
        }, 20_000);

        it('takes a tag that is pulled while it waits as a guess, and does not stamp over a tag in a hand', async () => {
            sessionStorage.setItem('searchflow-cases', JSON.stringify({ n: 0, done: true, guesses: {} }));
            render(<Scanner />);
            await inside();
            const el = tag('Stayed');
            touch('pointerdown', 300, 1000, 200, 'mouse', el);
            await frames(5200); // longer than it would have waited
            expect(truth()).toBeNull();
            touch('pointermove', 300, 1100, 300, 'mouse', el);
            touch('pointerup', 300, 1200, 300, 'mouse', el);
            expect(truth()).toHaveTextContent('They canceled');
            await told();
            expect(line().textContent).toBe(''); // one guess is no score yet
            expect(asked()).toHaveTextContent('You were wrong. The computer was right.');
        }, 20_000);

        it('gives all the time to whoever moves the mouse toward a tag or reaches one with a key, and not to one that rests', async () => {
            const kept = JSON.stringify({ n: 0, done: true, guesses: {} });
            const box = { left: 200, right: 420, top: 200, bottom: 260 } as DOMRect;
            for (const how of ['mouse', 'focus'] as const) {
                sessionStorage.setItem('searchflow-cases', kept);
                render(<Scanner />);
                await inside();
                vi.spyOn(HTMLButtonElement.prototype, 'getBoundingClientRect').mockReturnValue(box);
                const hover = (x: number, y: number) => touch('pointermove', x, 1000, y);
                hover(800, 600);
                hover(700, 500); // nearer, but still far away
                expect(button('Pause')).toBeInTheDocument();
                if (how === 'mouse') hover(500, 300);
                else act(() => tag('Stayed').focus());
                expect(button('Play')).toBeInTheDocument();
                await frames(5000);
                expect(truth()).toBeNull();
                expect(tag('Stayed')).toBeInTheDocument();
                cleanup();
                vi.restoreAllMocks();
            }
        }, 25_000);

        it('stops when the menu opens over it', async () => {
            render(<MemoryRouter><ScannerPage /></MemoryRouter>);
            await loaded();
            await waitFor(() => expect(shown()).toBeGreaterThan(0), { timeout: 5000 });
            fireEvent.click(screen.getByRole('button', { name: 'Menu' }));
            await waitFor(() => expect(button('Play')).toBeInTheDocument());
        }, 20_000);

        it('stops for a key, but not for finding the way around', async () => {
            render(<Scanner />);
            await loaded();
            fireEvent.keyDown(document.body, { key: 'Tab' });
            expect(button('Pause')).toBeInTheDocument();
            fireEvent.keyDown(document.body, { key: 'Escape' });
            await frames(900);
            expect(x()).toBe(size.waiting);
            fireEvent.click(button('Play'));
            await waitFor(() => expect(x()).toBeLessThan(size.waiting - 20), { timeout: 3000 });
            fireEvent.click(button('Pause'));
            const there = x();
            await frames(200);
            expect(x()).toBe(there);
        }, 15_000);

        it('goes on with the next one when asked, also for whoever has only watched', async () => {
            sessionStorage.setItem('searchflow-cases', JSON.stringify({ n: 1, done: true, guesses: { [SUITCASES[1].id]: { computer: true } } }));
            render(<Scanner />);
            await told();
            fireEvent.click(button('Next suitcase'));
            await inside();
            expect(place()).toBe(3);
            expect(line().textContent).toBe('');
            expect(button('Pause')).toBeInTheDocument();
        }, 20_000);

        it('shows the finished first case at once to people who ask for less motion', async () => {
            window.matchMedia = ((query: string) => ({ ...originalMatchMedia(query), matches: query.includes('reduced-motion') })) as typeof window.matchMedia;
            render(<Scanner />);
            await told();
            expect(said()).toContain('Suitcase 1 of 40');
            expect(number()).toBe('67%');
            expect(truth()).toHaveTextContent('They canceled');
            expect(asked()).toHaveTextContent('The computer was right.');
            noButton('Pause');
            // The next one is there at once too, and waits for an answer as long as it takes
            fireEvent.click(button('Next suitcase'));
            await inside();
            expect(place()).toBe(2);
            await waitFor(() => noButton('Pause'));
            await frames(1500);
            expect(truth()).toBeNull();
        }, 15_000);
    });

    it('says in plain words what this is, and can be reached as a slider among everything on the page', async () => {
        await byHand();
        expect(document.querySelector('.what')).toHaveTextContent('Will they cancel?Real hotel bookings. A computer guesses who will cancel.');
        expect(screen.getByRole('slider')).toBe(handle());
        expect(handle()).toHaveAccessibleName('Suitcase into the scanner');
        expect(said()).toBe('Suitcase 1 of 40, booked 315 days ahead, waiting');
        expect(number()).toBe('37%');
        expect(about()).toHaveTextContent('starting chance of canceling');
    });

    it('follows the hand one to one, both ways. The beam glows with what is in it, and the number steps once for each', async () => {
        await byHand();
        const { values } = byLine(69723);
        const steps: string[] = [];
        const lights: string[] = [];
        touch('pointerdown', 1000, 1000);
        for (let way = 4; way < whole; way += 4) {
            const before = number();
            touch('pointermove', 1000 - way, 1100 + way * 10);
            expect(x()).toBeCloseTo(size.waiting - way, 3);
            // Never a step without something that has just come through
            if (number() !== before) expect(shown()).toBeGreaterThan(Number(steps.at(-1)![0]));
            const now = `${shown()} ${number()}`;
            if (steps.at(-1) !== now) steps.push(now);
            if (glow() && lights.at(-1) !== `${shown()} ${glow()}`) lights.push(`${shown()} ${glow()}`);
        }
        expect(steps).toEqual([0, 1, 2, 3, 4, 5].map((n) => `${n} ${showChance(chanceSoFar(read(values), factsIn(values), n))}%`));
        expect(lights).toEqual(['1 up', '2 down', '3 down', '4 up', '5 up']);
        expect(glow()).toBe('');
        expect(number()).toBe('67%');
        touch('pointermove', 1000 - 100, 9000);
        expect(x()).toBeCloseTo(size.waiting - 100, 3);
        expect(shown()).toBeLessThan(2);
        touch('pointermove', 1000 - whole, 12_000);
        touch('pointerup', 1000 - whole, 13_000);
        await inside();
        expect(number()).toBe('67%');
        expect(about()).toHaveTextContent('The computer says: they’ll cancel.');
        expect(x(1)).toBeCloseTo(size.edge, 3);
        expect(document.querySelectorAll('.hall .tag')).toHaveLength(1); // the edge of the next one says nothing yet
    });

    describe('a finger', () => {
        it.each(['pointerup', 'pointercancel'])('that scrolls the page moves no case, however it ends: %s', async (end) => {
            await byHand();
            finger('pointerdown', 300, 400, 1000);
            for (let i = 1; i <= 8; i++) finger('pointermove', 300 - i / 2, 400 - i * 20, 1000 + i * 8);
            finger(end, 296, 240, 1070);
            await frames(400);
            expect(x()).toBe(size.waiting);
        });

        it('that is taken away in the middle of a pull lets the case go back', async () => {
            await byHand();
            finger('pointerdown', 300, 400, 1000);
            for (let i = 1; i <= 8; i++) finger('pointermove', 300 - i * 20, 400, 1000 + i * 8);
            expect(x()).toBeCloseTo(size.waiting - 160, 3);
            finger('pointercancel', 140, 400, 1070);
            await waitFor(() => expect(x()).toBe(size.waiting));
        });

        /** Where each of the five has just counted, as a way in pixels from where the case waits */
        const counted = [0, 1, 2, 3, 4, 5].map((n) => {
            if (!n) return 30;
            const reach = reachOf(factsIn(byLine(69723).values), size.shape, 315);
            return size.waiting - (size.line - (reach[n - 1] + 2) * size.unit);
        });
        const ends = {
            'a tap': () => { finger('pointerdown', 700, 300, 7000); finger('pointerup', 700, 300, 7040); },
            'the start of scrolling': () => { finger('pointerdown', 700, 300, 7000); finger('pointermove', 698, 270, 7030); finger('pointercancel', 698, 260, 7040); },
            'a pull that the browser takes away': () => { finger('pointerdown', 700, 300, 7000); finger('pointermove', 691, 300, 7020); finger('pointermove', 690, 280, 7030); finger('pointercancel', 688, 240, 7040); },
            'a pull the other way that the browser takes away': () => { finger('pointerdown', 700, 300, 7000); finger('pointermove', 713, 300, 7020); finger('pointermove', 714, 280, 7030); finger('pointercancel', 714, 240, 7040); },
            'a pull whose capture is lost': () => { finger('pointerdown', 700, 300, 7000); finger('pointermove', 691, 300, 7020); finger('lostpointercapture', 690, 300, 7040); },
            'a pull that is let go': () => { finger('pointerdown', 700, 300, 7000); finger('pointermove', 691, 300, 7020); finger('pointerup', 691, 300, 7400); },
        };

        it.each(Object.keys(ends) as (keyof typeof ends)[])('leaves no case without a way on, at every fact and however it ends, by hand: %s', async (how) => {
            for (const [n, way] of counted.entries()) {
                await byHand();
                touch('pointerdown', 1000, 1000);
                touch('pointermove', 1000 - way, 5000);
                const there = x();
                expect(shown()).toBe(n);
                touch('pointerup', 1000 - way, 6000);
                await frames(30);
                ends[how]();
                if (n === 5) {
                    await inside();
                    expect(number()).toBe('67%');
                } else {
                    // It rests where the hand left it, and can be pulled on
                    await frames(280);
                    expect(Math.abs(x() - there)).toBeLessThan(12);
                    noTags();
                    fireEvent.keyDown(handle(), { key: 'Enter' });
                    await waitFor(() => expect(x()).toBeLessThan(there - 20));
                }
                cleanup();
            }
        }, 40_000);

        it.each(Object.keys(ends) as (keyof typeof ends)[])('leaves no case without a way on, at every fact and however it ends, while it runs by itself: %s', async (how) => {
            window.matchMedia = originalMatchMedia;
            for (const n of [0, 1, 3, 5]) {
                sessionStorage.clear();
                render(<Scanner />);
                await loaded();
                // At 0 it has only just begun to move
                await waitFor(() => { expect(shown()).toBe(n); expect(x()).toBeLessThan(size.waiting - 1); }, { timeout: 12_000, interval: 5 });
                ends[how]();
                const forThePage = !['a tap', 'a pull that is let go'].includes(how);
                if (forThePage) expect(button('Pause')).toBeInTheDocument();
                if (n === 5) await inside();
                else if (forThePage) await waitFor(() => expect(shown()).toBe(n + 1), { timeout: 4000 });
                else {
                    await frames(400);
                    const there = x();
                    await frames(1200);
                    expect(x()).toBe(there);
                    if (how === 'a tap') expect(button('Play')).toBeInTheDocument();
                }
                cleanup();
            }
        }, 80_000);

        it('holds the time for the question while it rests on the belt', async () => {
            window.matchMedia = originalMatchMedia;
            sessionStorage.setItem('searchflow-cases', JSON.stringify({ n: 0, done: true, guesses: {} }));
            render(<Scanner />);
            await inside();
            finger('pointerdown', 700, 500, 1000);
            await frames(5200);
            expect(truth()).toBeNull();
            finger('pointercancel', 700, 500, 6300);
            await waitFor(() => expect(truth()).not.toBeNull(), { timeout: 7000 });
        }, 20_000);

        it('that swipes down quickly over a tag has not answered, and one that lays it down has', async () => {
            await byHand();
            await pull();
            const el = tag('Canceled');
            const at = (type: string, y: number, time: number) => touch(type, 300, time, y, 'touch', el);
            at('pointerdown', 200, 1000);
            for (let i = 1; i <= 8; i++) at('pointermove', 200 + i * 22, 1000 + i * 12);
            at('pointerup', 376, 1100);
            expect(truth()).toBeNull();
            at('pointerdown', 200, 2000);
            for (let i = 1; i <= 8; i++) at('pointermove', 200 + i * 12, 2000 + i * 40);
            at('pointerup', 296, 2340);
            expect(truth()).not.toBeNull();
        }, 15_000);

        it('does not stop a case that was thrown when it turns out to scroll the page', async () => {
            await byHand();
            drag(200, 9);
            await frames(60);
            ends['a pull that the browser takes away']();
            await inside();
        }, 15_000);

        it('that pulls the next one a little and then scrolls gives the last one back, with its date', async () => {
            await guessed();
            setDays(315, 30);
            await waitFor(() => expect(number()).toBe('31%'));
            finger('pointerdown', 1400, 300, 1000);
            finger('pointermove', 1391, 300, 1020);
            expect(place()).toBe(2);
            finger('pointermove', 1388, 280, 1040);
            finger('pointercancel', 1386, 240, 1060);
            await waitFor(() => expect(place()).toBe(1));
            await told();
            expect(x()).toBeCloseTo(size.inside, 6);
            expect(number()).toBe('31%');
            expect(line()).toHaveTextContent('It was 67%.');
        });
    });

    it('stays where a slow hand leaves it, goes on once everything is through, and then stays in', async () => {
        await byHand();
        drag(whole * 0.5, 400);
        await frames();
        expect(x()).toBeCloseTo(size.waiting - whole * 0.5, 3);
        drag(-60, 9); // a short pull out is no pull in
        await frames(500);
        expect(x()).toBe(size.waiting);
        drag(whole * 0.98, 400);
        await inside();
        expect(x()).toBeCloseTo(size.inside, 3);
        drag(-400, 400); // nothing pulls it out again
        await frames();
        expect(x()).toBeCloseTo(size.inside, 3);
    });

    it('lets go of a mouse that was released outside the window, and finishes a throw', async () => {
        const released = vi.fn();
        Object.assign(Element.prototype, { hasPointerCapture: () => true, releasePointerCapture: released });
        await byHand();
        touch('pointerdown', 1000, 1000);
        touch('pointermove', 900, 1200);
        const moved = new MouseEvent('pointermove', { bubbles: true, clientX: 500, buttons: 0 });
        Object.defineProperties(moved, { pointerId: { value: 1 }, pointerType: { value: 'mouse' }, timeStamp: { value: 3000 } });
        fireEvent(document.querySelector('.scene')!, moved);
        expect(released).toHaveBeenCalledWith(1);
        expect(x()).toBeCloseTo(size.waiting - 100, 3);
        Object.assign(Element.prototype, { hasPointerCapture: undefined, releasePointerCapture: undefined });
        drag(200, 9);
        await inside();
    });

    it('moves with the keyboard, a little or all the way', async () => {
        await byHand();
        window.matchMedia = ((query: string) => ({ ...originalMatchMedia(query), matches: query.includes('reduced-motion') })) as typeof window.matchMedia;
        fireEvent.keyDown(handle(), { key: 'ArrowRight' });
        expect(x()).toBeCloseTo(size.waiting - whole * 0.1, 3);
        fireEvent.keyDown(handle(), { key: 'PageUp' });
        fireEvent.keyDown(handle(), { key: 'PageUp' });
        expect(said()).toMatch(/part way in, [1-4] of 5 things seen, \d+% so far/);
        fireEvent.keyDown(handle(), { key: 'Home' });
        expect(x()).toBe(size.waiting);
        // Once everything has been seen, no key more is needed
        for (let i = 0; i < 10 && !said().includes('5 of 5'); i++) fireEvent.keyDown(handle(), { key: 'ArrowRight' });
        await inside();
        expect(number()).toBe('67%');
    });

    it('is pull, guess, see, and then the same for the next one', async () => {
        await byHand();
        await pull();
        expect(about()).toHaveTextContent('The computer says: they’ll cancel.');
        expect(asked()).toHaveTextContent(ASK);
        expect(heard()).toHaveTextContent('Suitcase 1 of 40: 315 days ahead raises it a lot. 1 special request lowers it. No deposit lowers it. Travel website raises it. Everything else raises it. 67%. The computer says: they’ll cancel. What do you think? Pull a tag.');
        expect(truth()).toBeNull();
        expect(document.querySelector('.date')).toBeNull();
        noButton('Next suitcase');
        const facts = part('.stage').getByRole('list', { name: 'What the scanner shows of suitcase 1 of 40' });
        expect(within(facts).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
            '315 days ahead: raises it a lot', '1 special request: lowers it', 'No deposit: lowers it', 'Travel website: raises it', 'Everything else: raises it',
        ]);

        tag('Stayed').focus();
        fireEvent.click(tag('Stayed'));
        // The stamp first. The sentence, the score and the bar follow after a rest.
        expect(truth()).toHaveTextContent('They canceled');
        noTags();
        expect(line().textContent).toBe('');
        expect(asked()).toHaveFocus();
        expect(document.querySelector('.date')).toBeNull();
        expect(line().textContent).toBe('');
        await told();
        expect(asked()).toHaveTextContent('You were wrong. The computer was right.');
        expect(line().textContent).toBe('');
        expect(heard()).toHaveTextContent('Suitcase 1 of 40: they canceled. You were wrong. The computer was right.');
        expect(part('.desk').getByText('What if they had booked later?')).toBeInTheDocument();

        const up = vi.spyOn(Element.prototype, 'scrollIntoView');
        vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ top: -260 } as DOMRect);
        fireEvent.click(button('Next suitcase'));
        expect(up).toHaveBeenCalled(); // whoever scrolled down to the button sees it from the start
        vi.restoreAllMocks();
        expect(handle()).toHaveFocus();
        expect(said()).toBe('Suitcase 2 of 40, booked 15 days ahead, waiting');
        // One belt: the old one goes with its stamp on while the next one comes
        expect(truth()).toHaveTextContent('They canceled');
        expect(document.querySelector('.hall .tag')).toHaveTextContent('booked15days ahead');
        // It starts at what the last one was, because only the date is different
        expect(number()).toBe('67%');
        expect(about()).toHaveTextContent('the last suitcase');
        expect(shown()).toBe(4);
        await waitFor(() => expect(x()).toBe(size.waiting), { timeout: 3000 });
        expect(truth()).toBeNull();
        await pull();
        expect(number()).toBe('26%');
        expect(about()).toHaveTextContent('The computer says: they’ll stay.');
        expect(line()).toHaveTextContent(SAYS);
        expect(asked()).toHaveTextContent(ASK);
        expect(heard()).toHaveTextContent(`Suitcase 2 of 40: ${SAYS} 26%. The computer says: they’ll stay. ${ASK}`);
        const same = part('.stage').getByRole('list', { name: 'What the scanner shows of suitcase 2 of 40' });
        expect(within(same).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['15 days ahead: not 315', '1 special request', 'No deposit', 'Travel website', 'Everything else']);
        fireEvent.click(tag('Stayed'));
        await told();
        expect(truth()).toHaveTextContent('They stayed');
        expect(asked()).toHaveTextContent('You and the computer were right.');
        expect(line()).toHaveTextContent('You 1 of 2, computer 2 of 2');
        expect(heard()).toHaveTextContent('You and the computer were right. You 1 of 2, computer 2 of 2.');
    }, 25_000);

    it('can also be gone on with by pulling the edge of the next one, but not before a guess', async () => {
        await byHand();
        await pull();
        drag(300, 400);
        expect(place()).toBe(1);
        expect(x()).toBeCloseTo(size.inside, 6);
        fireEvent.click(tag('Canceled'));
        await told();
        touch('pointerdown', 1400, 1000);
        touch('pointermove', 1398, 1200);
        expect(place()).toBe(1);
        touch('pointermove', 1200, 2000);
        expect(place()).toBe(2);
        expect(x(1)).toBeCloseTo(size.edge - 200, 3);
        expect(x(0)).toBeLessThan(size.inside - 200);
        touch('pointermove', 1400 - (size.edge - size.inside), 9000);
        touch('pointerup', 1400 - (size.edge - size.inside), 10_000);
        await inside();
        expect(place()).toBe(2);
        expect(number()).toBe('26%');
    }, 15_000);

    describe('a tag', () => {
        const move = (el: HTMLElement, type: string, dx: number, dy: number) => touch(type, 300 + dx, 1000, 200 + dy, 'mouse', el);
        const click = (el: HTMLElement, detail: number) => { if (el.isConnected) fireEvent(el, new MouseEvent('click', { bubbles: true, detail })); };

        it('counts when it is let go on the case, and leaves the belt alone', async () => {
            await byHand();
            await pull();
            const el = tag('Canceled');
            const before = x();
            move(el, 'pointerdown', 0, 0);
            move(el, 'pointermove', 30, 120);
            expect(el.style.transform).toBe('translate(30px, 120px)'); // one to one
            move(el, 'pointerup', 30, 120);
            expect(truth()).toHaveTextContent('They canceled');
            expect(document.querySelector('.stamped .mine')).toHaveTextContent('Canceled');
            expect(document.querySelector('.stamped .other')).toHaveTextContent('Stayed');
            expect(x()).toBe(before);
        });

        it.each([['hardly moved', [[14, 9]]], ['brought back to where it was', [[10, 140], [1, 1]]]])('is no guess when it is %s', async (_, ways) => {
            await byHand();
            await pull();
            const el = tag('Canceled');
            move(el, 'pointerdown', 0, 0);
            for (const [dx, dy] of ways) move(el, 'pointermove', dx, dy);
            const [dx, dy] = ways.at(-1)!;
            move(el, 'pointerup', dx, dy);
            click(el, 1);
            expect(truth()).toBeNull();
            expect(el.style.transform).toBe('');
            move(el, 'pointerdown', 0, 0); // but the next press is
            move(el, 'pointerup', 0, 0);
            click(el, 1);
            expect(truth()).not.toBeNull();
        });

        it('keeps the other one from answering while it is in a hand', async () => {
            await byHand();
            await pull();
            const el = tag('Canceled');
            move(el, 'pointerdown', 0, 0);
            move(el, 'pointermove', 5, 60);
            click(tag('Stayed'), 0); // Enter
            expect(truth()).toBeNull();
            move(el, 'pointerup', 5, 60);
            expect(truth()).not.toBeNull();
        });
    });

    describe('fast keys', () => {
        const again = (more = {}) => fireEvent.keyDown(handle(), { key: 'Enter', ...more });

        it('never bring the old case back after "Next suitcase", and a reload in the middle keeps what was asked for', async () => {
            await guessed();
            fireEvent.click(button('Next suitcase'));
            again({ repeat: true }); // still down from the button
            await frames(60);
            expect(said()).toContain('waiting');
            again();
            again();
            await inside();
            expect(place()).toBe(2);
            expect(document.querySelectorAll('.scanner .truth')).toHaveLength(0);
            fireEvent.click(tag('Stayed'));
            await told();
            fireEvent.click(button('Next suitcase'));
            cleanup(); // the old one is still on its way out
            render(<Scanner />);
            await loaded();
            expect(said()).toBe('Suitcase 3 of 40, booked 65 days ahead, waiting');
        }, 20_000);

        it('open the first one after "Start over"', async () => {
            await guessed();
            fireEvent.click(button('Next suitcase'));
            fireEvent.click(part('.small-print').getByRole('button', { name: 'Start over' }));
            again();
            await inside();
            expect(place()).toBe(1);
            expect(number()).toBe('67%');
            fireEvent.click(part('.small-print').getByRole('button', { name: 'Start over' }));
            again();
            await inside();
            expect(place()).toBe(1);
        }, 20_000);
    });

    it.each([[27468, 'You were right. The computer was wrong.'], [4784, 'You and the computer were wrong.']])('says who was right about line %i', async (which, verdict) => {
        await byHand(SUITCASES.indexOf(byLine(which)));
        await pull();
        fireEvent.click(tag('Stayed'));
        await told();
        expect(asked()).toHaveTextContent(verdict);
    }, 15_000);

    describe('another date', () => {
        const words = () => items().map((el) => [...el.querySelectorAll('.name')].map((t) => t.textContent).join(' ') + (el.classList.contains('quiet') ? '' : `: ${[...el.querySelectorAll('.effect')].map((t) => t.textContent).join(' ')}`));

        it('speaks through the calendar and the number alone, and everything is as it was on the real date', async () => {
            await guessed();
            expect(document.querySelector('.stamped')).toHaveClass('now');
            const facts = () => document.querySelector('.scanner .case .bag')!.innerHTML;
            const before = facts();
            const drawing = () => Number(/scale\((.+)\)/.exec(document.querySelector<HTMLElement>('[data-fact=lead_time] .drawing')!.style.transform)![1]);
            const large = drawing();
            const other = { ...byLine(69723).values, lead_time: 7 };
            setDays(315, 7);
            await waitFor(() => expect(number()).toBe(chanceOf(other)));
            expect(vi.mocked(explain)).toHaveBeenCalledWith(other);
            expect(about()).toHaveTextContent('Its guess for 7 days ahead');
            expect(document.querySelector('label')).toHaveTextContent('What if they had booked 1 week ahead?');
            const does = effectOf(factsIn(other)[0].value);
            expect(does).toMatch(/^lowers/);
            const list = part('.stage').getByRole('list', { name: 'What the scanner shows of suitcase 1 of 40' });
            expect(within(list).getAllByRole('listitem').map((li) => li.textContent)).toEqual([`7 days ahead: ${does}`, '1 special request', 'No deposit', 'Travel website', 'Everything else']);
            expect(words()).toEqual([`7 days ahead: ${does}`, '1 special request', 'No deposit', 'Travel website', 'Everything else']);
            expect(document.querySelector('[data-fact=lead_time]')).toHaveClass('down');
            expect(drawing()).toBeLessThan(large * 0.5);
            // The stamp and the verdict are about the real booking
            expect(truth()).toBeNull();
            expect(line()).toHaveTextContent(/^It was 67%\.\s*Put it back$/);
            expect(document.querySelector('.stop.real')).not.toBeNull();
            expect(document.querySelector('.ends b')).toHaveTextContent('315 days');
            expect(heard()).toHaveTextContent(`${chanceOf(other)}. Its guess for 7 days ahead. 7 days ahead ${does}. It was 67%.`);

            fireEvent.click(button('Put it back'));
            expect(number()).toBe('67%');
            expect(truth()).toHaveTextContent('They canceled');
            expect(document.querySelector('.stamped')).not.toHaveClass('now'); // it stands there, it does not come down again
            setDays(315, 7);
            setDays(315, 315);
            expect(document.querySelector('.stamped')).not.toHaveClass('now');
            expect(asked()).toHaveTextContent('You and the computer were right.');
            expect(asked()).toHaveFocus();
            expect(facts()).toBe(before);
        });

        it.each([21, 4, 6, 31])('says exactly what the model makes of it, on real dates of suitcase %i', async (n) => {
            const { id, values } = SUITCASES[n];
            window.matchMedia = originalMatchMedia;
            sessionStorage.setItem('searchflow-cases', JSON.stringify({ n, done: true, guesses: { [id]: { said: 'stayed', computer: true } }, mine: true }));
            render(<Scanner />);
            await told();
            const plain = factsIn(values);
            expect(words()).toEqual(plain.map((f) => `${f.label}: ${effectOf(f.value)}`));
            expect(stopsFor(values.lead_time)).toEqual([...new Set([...STOPS.map(([d]) => d), values.lead_time])].sort((a, b) => a - b));
            for (const lead_time of STOPS.map(([d]) => d).filter((d) => d !== values.lead_time)) {
                const other = { ...values, lead_time };
                setDays(values.lead_time, lead_time);
                await waitFor(() => expect(number()).toBe(chanceOf(other)));
                const [calendar] = factsOf(read(other), other);
                await waitFor(() => expect(words()).toEqual([`${calendar.label}: ${effectOf(calendar.value)}`, ...plain.slice(1).map((f) => f.label)]));
            }
        });

        it('has ends that fit the booking, and is forgotten by a reload and with the next case', async () => {
            await guessed();
            expect(document.querySelector('.ends')).toHaveTextContent('1 day315 days1 year');
            expect(days()).toHaveAttribute('aria-valuetext', '315 days ahead, as it was booked');
            setDays(315, 30);
            await waitFor(() => expect(number()).toBe('31%'));
            expect(days()).toHaveAttribute('aria-valuetext', '1 month ahead');
            cleanup();
            render(<Scanner />);
            await waitFor(() => expect(number()).toBe('67%'));
            expect(truth()).toHaveTextContent('They canceled');
            expect(shown()).toBe(5);
            expect(days()).toHaveAttribute('aria-valuetext', '315 days ahead, as it was booked');
            setDays(315, 30);
            fireEvent.click(button('Next suitcase'));
            expect(number()).toBe('67%'); // the real one, not the other date
        });

        it('never reaches the staircase, which starting over clears', async () => {
            window.matchMedia = originalMatchMedia;
            sessionStorage.setItem('searchflow-cases', JSON.stringify({ n: 0, done: true, guesses: { [SUITCASES[0].id]: { said: 'stayed', computer: true } }, mine: true }));
            render(<MemoryRouter><ScannerPage /></MemoryRouter>);
            await told();
            const below = () => document.querySelector('.good figcaption')!;
            await waitFor(() => expect(below()).toHaveTextContent('Of 1,496 that scored 60 to 70%, 1,029 canceled. Your last suitcase is one of these.'));
            setDays(315, 1);
            await waitFor(() => expect(number()).toBe(chanceOf({ ...byLine(69723).values, lead_time: 1 })));
            expect(below()).toHaveTextContent('Of 1,496 that scored 60 to 70%');
            fireEvent.click(document.querySelectorAll('.stairs button')[2]); // looking at another column
            expect(below()).toHaveTextContent('scored 20 to 30%');
            fireEvent.click(part('.small-print').getByRole('button', { name: 'Start over' }));
            await waitFor(() => expect(below()).not.toHaveTextContent('Your last'));
            expect(handle()).toHaveFocus();
            expect(truth()).toBeNull();
        });

        it('goes back when the finger turns out to be scrolling the page', async () => {
            await guessed();
            const bar = days();
            fireEvent.pointerDown(bar, { pointerId: 1 });
            fireEvent.change(bar, { target: { value: '2' } });
            fireEvent.pointerCancel(bar, { pointerId: 1 });
            expect(bar).toHaveValue('5');

            // Some browsers end the same swipe with a normal pointerup
            const swipe = (type: string, y: number) => {
                const event = new MouseEvent(type, { bubbles: true, clientX: 100, clientY: y });
                Object.defineProperty(event, 'pointerType', { value: 'touch' });
                fireEvent(bar, event);
            };
            swipe('pointerdown', 300);
            fireEvent.change(bar, { target: { value: '3' } });
            swipe('pointermove', 240);
            swipe('pointerup', 200);
            expect(bar).toHaveValue('5');

            swipe('pointerdown', 300); // a tap is meant for the bar
            fireEvent.change(bar, { target: { value: '3' } });
            swipe('pointerup', 301);
            expect(bar).toHaveValue('3');
        });
    });

    it('ends with a way back to the start', async () => {
        sessionStorage.setItem('searchflow-cases', JSON.stringify({ n: 39, done: true, guesses: { [SUITCASES[39].id]: { said: 'stayed', computer: true } } }));
        render(<Scanner />);
        await told();
        noButton('Next suitcase');
        fireEvent.click(button('Start over'));
        await loaded();
        expect(place()).toBe(1);
    });

    it('says so when the model cannot be loaded, and works after trying again', async () => {
        window.matchMedia = originalMatchMedia;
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
        fireEvent.keyDown(handle(), { key: 'Enter' });
        await inside();
        expect(number()).toBe('67%');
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
    it('shows the column of a new suitcase, also when it scored the same as the last one', () => {
        const caption = () => document.querySelector('.good figcaption')!;
        const { rerender } = render(<HowGood read={{ chance: 0.43 }} aboutRef={null} />);
        fireEvent.click(document.querySelectorAll('.stairs button')[1]);
        expect(caption()).toHaveTextContent('scored 10 to 20%');
        rerender(<HowGood read={{ chance: 0.43 }} aboutRef={null} />);
        expect(caption()).toHaveTextContent('scored 40 to 50%');
    });

    it('comes from all test bookings, not from the 40 on the belt', () => {
        const total = facts.calibration.reduce((sum, band) => sum + band.count, 0);
        expect(total).toBe(facts.heldOut.count);
        expect(trackRecord(bandOf(0.9978))).toBe('Of 3,778 that scored 90 to 100%, 3,777 canceled.');
        expect(bandOf(1)).toBe(9);
        expect(bandOf(0.05)).toBe(0);
    });

    it('says how good the model is and is not, where the bookings come from and how they were chosen', () => {
        render(<HowGood read={{ chance: 0.67 }} aboutRef={null} />);
        expect(screen.getByText(/24,141 bookings it had never seen/)).toHaveTextContent('right about 82% of them. Always answering “stayed” gets 62%.');
        expect(screen.getByText(/Your last suitcase/)).toHaveTextContent('Of 1,496 that scored 60 to 70%, 1,029 canceled.');
        const about = document.querySelector('#about')!;
        for (const truth of ['never saw them in training', 'first six are picked examples', 'The other 34 are a random draw', 'CC BY 4.0', 'Nuno Antonio, Ana de Almeida and Luis Nunes', 'not what the guest would have done', 'simulated traffic', 'worked out afterwards from the payments', 'only be known later', 'where the model starts, 37%', '38% really canceled', 'three other facts that count most', 'what the other ten add together', 'Before you move a suitcase', 'different hotels, which the model is not told']) {
            expect(about).toHaveTextContent(truth);
        }
    });
});
