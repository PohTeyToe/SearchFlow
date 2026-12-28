import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { StrictMode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { SUITCASES, calendarSize, chanceSoFar, effectOf, factsOf, namesOf } from '../components/xray/contents';
import { HowGood, bandOf, trackRecord } from '../components/xray/HowGood';
import { START, logit, showChance, shortFact, toReading } from '../components/xray/reading';
import { Scanner } from '../components/xray/Scanner';
import { inLines, throughAt } from '../components/xray/shape';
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
const factsIn = (values: BookingValues, booked = values) => factsOf(namesOf(read(booked).factors), read(values), values);
/** Windows with a scene this large */
const SCENES = [[1440, 585], [1280, 485], [1024, 285], [768, 709], [390, 463], [390, 348], [360, 324], [320, 320], [844, 230], [1920, 760]];

describe('what the scanner shows', () => {
    it('is the days booked ahead and the three others that count most', () => {
        for (const { values } of bookings) {
            const { factors } = read(values);
            const names = namesOf(factors);
            expect(factors).toHaveLength(14);
            expect(names).toHaveLength(4);
            expect(names[0]).toBe('lead_time');
            const push = (id: string) => Math.abs(factors.find((f) => f.feature === id)!.value);
            const least = Math.min(...names.slice(1).map(push));
            for (const f of factors) if (!names.includes(f.feature)) expect(push(f.feature)).toBeLessThanOrEqual(least);
        }
    });

    it('says in words what each does, and the number steps that way, once for each', () => {
        for (const { values } of bookings) {
            const { base, factors } = read(values);
            const facts = factsIn(values);
            expect(chanceSoFar(base, facts, 0)).toBeCloseTo(base, 6);
            facts.forEach(({ value }, i) => {
                const [before, now] = [chanceSoFar(base, facts, i), chanceSoFar(base, facts, i + 1)];
                if (effectOf(value).startsWith('raises')) expect(now).toBeGreaterThan(before);
                else if (effectOf(value).startsWith('lowers')) expect(now).toBeLessThan(before);
                else expect(Math.abs(now - before)).toBeLessThan(0.006);
            });
            // The last step is what the other ten add
            const rest = factors.filter((f) => !facts.some(({ id }) => id === f.feature)).reduce((sum, f) => sum + f.value, 0);
            expect(1 / (1 + Math.exp(-(logit(chanceSoFar(base, facts, 4)) + rest)))).toBeCloseTo(read(values).chance, 5);
        }
        expect([1.3, 0.5, 0.1, 0.01, -0.01, -0.1, -0.5, -1.3].map(effectOf)).toEqual([
            'raises it a lot', 'raises it', 'raises it a little', 'hardly changes it', 'hardly changes it', 'lowers it a little', 'lowers it', 'lowers it a lot',
        ]);
    });

    it('is weighed anew for another date, all four of them, and stays the same four', () => {
        for (const { values } of bookings) {
            for (const lead_time of [0, 20, 365]) {
                const other = { ...values, lead_time };
                const facts = factsIn(other, values);
                expect(facts.map((f) => f.id)).toEqual(namesOf(read(values).factors));
                for (const f of facts) expect(f.value).toBe(read(other).factors.find((x) => x.feature === f.id)!.value);
            }
        }
        expect([1, 15, 100, 315, 365].map(calendarSize)).toEqual([1, 15, 100, 315, 365].map(calendarSize).sort((a, b) => a - b));
    });

    it('is the same in the two that are compared, but for the days, and quite the same in the other two', () => {
        const [first, second, third, fourth] = SUITCASES.map((b) => factsIn(b.values));
        const words = (facts: typeof first) => facts.map((f) => `${f.label} ${effectOf(f.value)}`);
        expect(words(first)).toEqual(['315 days ahead raises it a lot', '1 special request lowers it', 'No deposit lowers it', 'Travel website raises it']);
        expect(second.slice(1).map((f) => f.label)).toEqual(first.slice(1).map((f) => f.label));
        expect(words(second)[0]).toBe('15 days ahead lowers it a little');
        expect(fourth).toEqual(third);
        // What the page says about them: 14 facts, one different, and none
        const other = Object.entries(SUITCASES[1].values).filter(([k, v]) => SUITCASES[0].values[k as keyof BookingValues] !== v);
        expect(other).toEqual([['lead_time', 15]]);
        expect(SUITCASES[3].values).toEqual(SUITCASES[2].values);
    });

    it.each(SCENES)('has room for every word and lets one fact through at a time at %i by %i', (width, height) => {
        const { shape, unit } = measure(width, height);
        const { slots, box, body, narrow, label, effect } = shape;
        const wide = (text: string, size: number) => Math.max(...inLines(text, narrow).map((l) => l.length)) * size * 0.55;
        expect(label * unit).toBeGreaterThanOrEqual(12.4);
        expect(box.h).toBeGreaterThan(20);
        const cases = bookings.flatMap(({ values }) => [factsIn(values), factsIn({ ...values, lead_time: 20 }, values)]);
        for (const facts of cases) {
            const boxes = facts.map((f, i) => ({
                ...slots[i], name: f.label, half: Math.max(wide(f.label, label), wide(effectOf(f.value), effect)) / 2,
                top: slots[i].y - box.h / 2, bottom: slots[i].y + box.h / 2 + 4 + (label * inLines(f.label, narrow).length + effect * inLines(effectOf(f.value), narrow).length) * 1.12,
            }));
            for (const [i, a] of boxes.entries()) {
                expect(a.top).toBeGreaterThan(body.y + 14);
                expect(a.bottom).toBeLessThanOrEqual(body.y + body.height + 1);
                expect(a.x - a.half, a.name).toBeGreaterThan(body.x - 1);
                expect(a.x + a.half, a.name).toBeLessThan(body.x + body.width + 1);
                for (const b of boxes.slice(i + 1)) {
                    expect(Math.abs(a.x - b.x)).toBeGreaterThan(15);
                    if (a.y === b.y) expect(Math.abs(a.x - b.x), `${a.name} and ${b.name}`).toBeGreaterThan(a.half + b.half);
                    else expect(Math.min(a.bottom, b.bottom)).toBeLessThanOrEqual(Math.max(a.top, b.top));
                }
            }
        }
        const steps = new Set(Array.from({ length: Math.ceil(shape.w) }, (_, i) => throughAt(shape, i)));
        expect([...steps]).toEqual([0, 1, 2, 3, 4]);
    });

    it('is named in short, plain words', () => {
        for (const { values } of bookings) for (const { id } of features) expect(shortFact(id, values).length).toBeLessThan(19);
        expect(shortFact('market_segment_encoded', byLine(69723).values)).toBe('Travel website');
    });

    it('never calls a chance certain, and knows where the model starts before it is there', () => {
        expect([0.0004, 0.004, 0.006, 0.5, 0.994, 0.9978].map(showChance)).toEqual(['<1', '<1', '1', '50', '99', '>99']);
        expect(START).toBeCloseTo(read(bookings[0].values).base, 3);
    });
});

describe('the belt', () => {
    it.each(SCENES)('holds a whole case in the scanner and shows its tag and handle before at %i by %i', (width, height) => {
        const size = measure(width, height);
        const { line, bag, unit, shape, phone } = size;
        const at = (which: Parameters<typeof placeOf>[0], pos: number, out = 1) => placeOf(which, { pos, out }, size);
        expect(at('current', 0)).toBeGreaterThanOrEqual(line);
        const seen = (width - at('current', 0)) / unit;
        if (phone) expect(seen).toBeGreaterThan(shape.w / 2 + 50); // the far foot of the handle, past the tag
        else expect(seen).toBeGreaterThanOrEqual(shape.w);
        expect(at('current', 1)).toBeGreaterThanOrEqual(0);
        expect(at('current', 1) + bag).toBeLessThanOrEqual(line);
        expect(shape.h * unit + size.belt).toBeLessThan(height);
        // The next one is out of sight at first and stands where the first one stood in the end
        expect(at('following', 0)).toBeGreaterThanOrEqual(width);
        expect(at('following', 1)).toBeCloseTo(at('current', 0), 6);
        // One belt: no two ever overlap, and what leaves is gone, pushed or let out
        for (let pos = 0; pos <= 1; pos += 0.1) {
            expect(at('following', pos) - at('current', pos)).toBeGreaterThanOrEqual(bag);
            expect(at('current', pos) - at('leaving', pos, 0)).toBeGreaterThanOrEqual(bag);
        }
        expect(at('leaving', 1, 0) + bag).toBeLessThanOrEqual(1);
        expect(at('leaving', 0, 1) + bag).toBeLessThan(0);
    });
});

describe('Scanner', () => {
    // Queries look at one part of the page each. Within its part, a query skips whatever is hidden.
    const part = (selector: string) => within(document.querySelector<HTMLElement>(selector)!);
    const handle = () => document.querySelector<HTMLElement>('.handle')!;
    const number = () => document.querySelector('.number')!.textContent;
    const about = () => document.querySelector('.about')!;
    const line = () => document.querySelector('.say')!;
    const heard = () => document.querySelector('[data-heard]')!;
    const outcome = () => document.querySelector('.outcome');
    const button = (name: string) => part('.counter').getByRole('button', { name });
    const noButton = (name: string) => expect(part('.counter').queryByRole('button', { name })).toBeNull();
    const days = () => part('.counter').getByRole('slider', { name: 'Days booked ahead' });
    const chanceOf = (values: BookingValues) => `${showChance(engine.explain(values).chance)}%`;
    const shown = () => [...document.querySelectorAll('.scanner .case:last-child .item')].filter((el) => !el.classList.contains('unseen')).length;
    const place = () => Number(/\d+/.exec(handle().getAttribute('aria-valuetext')!)![0]);
    /** Left edge of a case, the current one unless another is asked for */
    const x = (i = place() - 1) => parseFloat(document.querySelector<HTMLElement>(`[data-case="${i}"]`)!.style.transform.split('(')[1]);
    const frames = (ms = 300) => new Promise((done) => setTimeout(done, ms));
    const loaded = () => waitFor(() => expect(document.querySelectorAll('.scanner .case:last-child .item')).toHaveLength(4));
    const told = () => waitFor(() => expect(document.querySelector('.date')).not.toBeNull(), { timeout: 3000 });
    const inside = () => waitFor(() => expect(part('.counter').getByRole('group', { name: 'Your guess' })).toBeInTheDocument(), { timeout: 8000 });
    async function pull(page: React.ReactElement = <Scanner />) {
        render(page);
        await loaded();
        fireEvent.keyDown(handle(), { key: 'Enter' });
        await inside();
    }
    /** From the case in the scanner to the one at this place, also in the scanner */
    async function goTo(to: number) {
        for (let n = place(); n < to; n++) {
            fireEvent.click(button('Stayed'));
            await told();
            fireEvent.click(button('Next suitcase'));
            await loaded();
            fireEvent.keyDown(handle(), { key: 'Enter' });
            await inside();
        }
    }
    /** A mouse with a time for every move, since a throw is about speed */
    const mouse = (type: string, at: number, time: number, y = 200, pointerType = 'mouse') => {
        const event = new MouseEvent(type, { bubbles: true, clientX: at, clientY: y, button: 0, buttons: type === 'pointerup' ? 0 : 1 });
        Object.defineProperties(event, { pointerId: { value: 1 }, pointerType: { value: pointerType }, timeStamp: { value: time } });
        fireEvent(document.querySelector('.scene')!, event);
    };
    const drag = (way: number, ms: number) => {
        mouse('pointerdown', 1000, 1000);
        for (let i = 1; i <= 6; i++) mouse('pointermove', 1000 - (i * way) / 6, 1000 + i * ms);
        mouse('pointerup', 1000 - way, 1000 + 6 * ms + (ms > 50 ? 500 : 2)); // a slow hand rests before it lets go
    };
    const size = measure(1440, 600);
    const whole = size.waiting - size.inside;

    beforeEach(() => { Element.prototype.setPointerCapture = vi.fn(); });
    afterEach(() => { vi.restoreAllMocks(); });

    it('stands still when it opens: one whole case, the starting chance and what to do', async () => {
        window.matchMedia = originalMatchMedia; // with motion
        render(<StrictMode><Scanner /></StrictMode>);
        await loaded();
        expect(x()).toBe(size.waiting);
        await frames(500);
        expect(x()).toBe(size.waiting);
        expect(x(1)).toBeGreaterThanOrEqual(1440); // the next one is out of sight
        expect(number()).toBe('37%');
        expect(about()).toHaveTextContent('starting chance of canceling');
        expect(line()).toHaveTextContent('Drag the suitcase into the scanner.');
        expect(shown()).toBe(0);
        for (const name of ['Canceled', 'Stayed', 'Next suitcase']) noButton(name);
        expect(document.querySelector('.small-print button')).toBeNull();
    });

    it('can be reached as a slider among everything on the page', async () => {
        render(<Scanner />);
        await loaded();
        expect(screen.getByRole('slider')).toBe(handle());
        expect(handle()).toHaveAccessibleName('Suitcase into the scanner');
        expect(handle()).toHaveAttribute('aria-valuetext', 'Suitcase 1 of 40, booked 315 days ahead, waiting');
    });

    it('follows the hand one to one, both ways, and the number steps once with each fact', async () => {
        window.matchMedia = originalMatchMedia;
        render(<Scanner />);
        await loaded();
        const { values } = byLine(69723);
        const { base } = read(values);
        const steps: string[] = [];
        mouse('pointerdown', 1000, 1000);
        for (let way = 0; way < whole - 8; way += 8) {
            mouse('pointermove', 1000 - way, 1100 + way * 10);
            expect(x()).toBeCloseTo(size.waiting - way, 3);
            expect(x(1) - x(0)).toBeCloseTo(whole, 3); // on the same belt
            const now = `${shown()} ${number()} ${about().textContent}`;
            if (steps.at(-1) !== now) steps.push(now);
        }
        const so = (n: number) => `${n} ${showChance(chanceSoFar(base, factsIn(values), n))}% chance so far`;
        expect(steps).toEqual(['0 37% starting chance of canceling', so(1), so(2), so(3), so(4)]);
        expect(handle()).toHaveAttribute('aria-valuetext', expect.stringMatching(/4 of 4 facts seen, \d+% so far/));
        mouse('pointermove', 1000 - 100, 9000);
        expect(x()).toBeCloseTo(size.waiting - 100, 3);
        expect(number()).toBe('37%');
        mouse('pointermove', 1000 - whole, 12_000);
        mouse('pointerup', 1000 - whole, 13_000);
        await inside();
        expect(number()).toBe('67%');
        expect(about()).toHaveTextContent('the computer’s guess');
        expect(x(1)).toBeCloseTo(size.waiting, 3); // the next one stands ready
    });

    describe('a finger', () => {
        const finger = (type: string, at: number, y: number, time: number) => mouse(type, at, time, y, 'touch');

        it.each(['pointerup', 'pointercancel'])('that scrolls the page moves no case, however it ends: %s', async (end) => {
            window.matchMedia = originalMatchMedia;
            render(<Scanner />);
            await loaded();
            finger('pointerdown', 300, 400, 1000);
            for (let i = 1; i <= 8; i++) finger('pointermove', 300 - i / 2, 400 - i * 20, 1000 + i * 8);
            finger(end, 296, 240, 1070);
            await frames(400);
            expect(x()).toBe(size.waiting);
            expect(line()).toHaveTextContent('Drag the suitcase into the scanner.');
        });

        it('that is taken away in the middle of a pull lets the case go back', async () => {
            render(<Scanner />);
            await loaded();
            finger('pointerdown', 300, 400, 1000);
            for (let i = 1; i <= 8; i++) finger('pointermove', 300 - i * 20, 400, 1000 + i * 8);
            expect(x()).toBeCloseTo(size.waiting - 160, 3);
            finger('pointercancel', 140, 400, 1070);
            expect(x()).toBe(size.waiting);
        });

        it('pulls one to one once it moves sideways', async () => {
            window.matchMedia = originalMatchMedia;
            render(<Scanner />);
            await loaded();
            finger('pointerdown', 300, 400, 1000);
            finger('pointermove', 296, 401, 1050);
            expect(x()).toBe(size.waiting);
            finger('pointermove', 200, 420, 1500);
            expect(x()).toBeCloseTo(size.waiting - 100, 3);
            finger('pointerup', 200, 420, 2000);
        });
    });

    it('stays where a slow hand leaves it, goes on once all facts are through, and then stays in', async () => {
        window.matchMedia = originalMatchMedia;
        render(<Scanner />);
        await loaded();
        drag(whole * 0.5, 400);
        await frames();
        expect(x()).toBeCloseTo(size.waiting - whole * 0.5, 3);
        drag(-60, 9); // a short pull out is no pull in
        await frames(500);
        expect(x()).toBe(size.waiting);
        expect(line()).toHaveTextContent('Drag the suitcase into the scanner.');
        drag(whole * 0.92, 400);
        await inside();
        expect(x()).toBe(size.inside);
        drag(-400, 400); // nothing pulls it out again
        await frames();
        expect(x()).toBe(size.inside);
    });

    it('lets go of a mouse that was released outside the window', async () => {
        const released = vi.fn();
        Object.assign(Element.prototype, { hasPointerCapture: () => true, releasePointerCapture: released });
        render(<Scanner />);
        await loaded();
        mouse('pointerdown', 1000, 1000);
        mouse('pointermove', 900, 1200);
        const moved = new MouseEvent('pointermove', { bubbles: true, clientX: 500, buttons: 0 });
        Object.defineProperties(moved, { pointerId: { value: 1 }, pointerType: { value: 'mouse' }, timeStamp: { value: 3000 } });
        fireEvent(document.querySelector('.scene')!, moved);
        expect(released).toHaveBeenCalledWith(1);
        expect(x()).toBeCloseTo(size.waiting - 100, 3);
        Object.assign(Element.prototype, { hasPointerCapture: undefined, releasePointerCapture: undefined });
    });

    it('finishes a throw, and is there at once for people who ask for less motion', async () => {
        window.matchMedia = originalMatchMedia;
        render(<Scanner />);
        await loaded();
        drag(200, 9);
        await inside();
        cleanup();
        sessionStorage.clear();
        window.matchMedia = ((query: string) => ({ ...originalMatchMedia(query), matches: query.includes('reduced-motion') })) as typeof window.matchMedia;
        render(<Scanner />);
        await loaded();
        drag(200, 9);
        expect(x()).toBe(size.inside);
    });

    it('moves with the keyboard, a little or all the way', async () => {
        render(<Scanner />);
        await loaded();
        fireEvent.keyDown(handle(), { key: 'ArrowRight' });
        expect(x()).toBeCloseTo(size.waiting - whole * 0.1, 3);
        fireEvent.keyDown(handle(), { key: 'PageUp' });
        fireEvent.keyDown(handle(), { key: 'PageUp' });
        expect(handle()).toHaveAttribute('aria-valuetext', expect.stringMatching(/part way in, [12] of 4 facts seen/));
        fireEvent.keyDown(handle(), { key: 'Home' });
        expect(x()).toBe(size.waiting);
        for (let i = 0; i < 10; i++) fireEvent.keyDown(handle(), { key: 'ArrowRight' });
        await inside();
        expect(number()).toBe('67%');
    });

    it('is pull, guess, see, and then the same for the next one', async () => {
        await pull();
        expect(line()).toHaveTextContent('What do you think?');
        expect(heard()).toHaveTextContent('Suitcase 1 of 40: 315 days ahead raises it a lot. 1 special request lowers it. No deposit lowers it. Travel website raises it. 67%, the computer’s guess. What do you think?');
        expect(outcome()).toBeNull();
        noButton('Next suitcase');
        const facts = part('.stage').getByRole('list', { name: 'What the scanner shows of suitcase 1 of 40' });
        expect(within(facts).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
            '315 days ahead: raises it a lot', '1 special request: lowers it', 'No deposit: lowers it', 'Travel website: raises it',
        ]);

        button('Stayed').focus();
        fireEvent.click(button('Stayed'));
        // The stamp first. The sentence, the score and the bar follow after a rest.
        expect(outcome()).toHaveTextContent('They canceled');
        expect(line()).toHaveTextContent('What do you think?');
        expect(button('Stayed')).toHaveAttribute('aria-pressed', 'true');
        fireEvent.click(button('Canceled')); // too late
        expect(document.querySelector('.date')).toBeNull();
        expect(document.querySelector('.score')).toBeNull();
        await told();
        expect(line()).toHaveTextContent('You were wrong. The computer was right.');
        expect(line()).toHaveFocus();
        expect(document.querySelector('.score')).toHaveTextContent('You 0, computer 1');
        expect(heard()).toHaveTextContent('Suitcase 1 of 40: they canceled. You were wrong. The computer was right. You 0, computer 1.');
        noButton('Canceled');
        expect(part('.counter').getByText('What if they had booked later?')).toBeInTheDocument();

        expect(x(1)).toBe(size.waiting);
        fireEvent.click(button('Next suitcase'));
        expect(handle()).toHaveFocus();
        // It stood there already, and waits for the hand again
        expect(handle()).toHaveAttribute('aria-valuetext', 'Suitcase 2 of 40, booked 15 days ahead, waiting');
        expect(x()).toBe(size.waiting);
        expect(number()).toBe('37%');
        expect(line()).toHaveTextContent('Drag the suitcase into the scanner.');
        expect(shown()).toBe(0);
        expect(outcome()).toBeNull();
        expect(heard()).toBeEmptyDOMElement();
        fireEvent.keyDown(handle(), { key: 'Enter' });
        await inside();
        expect(number()).toBe('26%');
        expect(line()).toHaveTextContent('To the computer, the same trip, but booked 15 days ahead, not 315. What do you think?');
        fireEvent.click(button('Stayed'));
        await told();
        expect(outcome()).toHaveTextContent('They stayed');
        expect(line()).toHaveTextContent('You were right, and so was the computer.');
        expect(document.querySelector('.score')).toHaveTextContent('You 1, computer 2');
    });

    it('lets the old case out with its stamp on, while the next one stands still', async () => {
        window.matchMedia = originalMatchMedia; // with motion
        await pull();
        fireEvent.click(button('Canceled'));
        await told();
        fireEvent.click(button('Next suitcase'));
        let old = x(0);
        expect(old).toBe(size.inside);
        while (document.querySelector('.scanner [data-case="0"]')) {
            expect(outcome()).toHaveTextContent('They canceled');
            expect(x(0)).toBeLessThanOrEqual(old);
            old = x(0);
            expect(x(1)).toBe(size.waiting);
            expect(number()).toBe('37%');
            expect(part('.small-print').getByRole('button', { name: 'Start over' })).toBeInTheDocument();
            await frames(16);
        }
        expect(old + size.bag).toBeLessThan(200);
        expect(outcome()).toBeNull();
    }, 15_000);

    it('can also be gone on with by pulling the next one, which pushes the old one out, but not before a guess', async () => {
        window.matchMedia = originalMatchMedia;
        await pull();
        drag(300, 400);
        await frames(100);
        expect(place()).toBe(1);
        expect(x()).toBe(size.inside);
        fireEvent.click(button('Canceled'));
        await told();
        mouse('pointerdown', 1000, 1000);
        mouse('pointermove', 998, 1200);
        expect(place()).toBe(1);
        mouse('pointermove', 800, 2000);
        expect(place()).toBe(2);
        expect(x(1)).toBeCloseTo(size.waiting - 200, 3);
        expect(x(0)).toBeCloseTo(size.inside - 200, 3);
        mouse('pointermove', 1000 - whole, 6000);
        mouse('pointerup', 1000 - whole, 7000);
        await inside();
        expect(number()).toBe('26%');
    }, 15_000);

    describe('fast keys', () => {
        const again = () => fireEvent.keyDown(handle(), { key: 'Enter' });
        beforeEach(() => { window.matchMedia = originalMatchMedia; }); // with motion

        it('never bring the old case back after "Next suitcase"', async () => {
            await pull();
            fireEvent.click(button('Canceled'));
            await told();
            fireEvent.click(button('Next suitcase'));
            fireEvent.keyDown(handle(), { key: 'Enter', repeat: true }); // still down from the button
            await frames(60);
            expect(handle()).toHaveAttribute('aria-valuetext', expect.stringContaining('waiting'));
            again();
            again();
            await inside();
            expect(place()).toBe(2);
            expect(outcome()).toBeNull();
        }, 15_000);

        it('open the first one after "Start over"', async () => {
            await pull();
            fireEvent.click(button('Canceled'));
            await told();
            fireEvent.click(button('Next suitcase'));
            fireEvent.click(part('.small-print').getByRole('button', { name: 'Start over' }));
            again();
            await inside();
            expect(place()).toBe(1);
            expect(number()).toBe('67%');
            fireEvent.click(part('.small-print').getByRole('button', { name: 'Start over' }));
            expect(line()).toHaveTextContent('Drag the suitcase into the scanner.');
            again();
            await inside();
            expect(place()).toBe(1);
        }, 15_000);

        it('and a reload in the middle keep what was asked for', async () => {
            await pull();
            fireEvent.click(button('Canceled'));
            await told();
            fireEvent.click(button('Next suitcase'));
            cleanup(); // the old one is still on its way out
            render(<Scanner />);
            await loaded();
            expect(handle()).toHaveAttribute('aria-valuetext', 'Suitcase 2 of 40, booked 15 days ahead, waiting');
            expect(outcome()).toBeNull();
        }, 15_000);
    });

    it.each([[27468, 'You were right. The computer was wrong.'], [4784, 'You were wrong, and so was the computer.']])('says who was right about line %i', async (which, verdict) => {
        await pull();
        await goTo(SUITCASES.indexOf(byLine(which)) + 1);
        fireEvent.click(button('Stayed'));
        await told();
        expect(line()).toHaveTextContent(verdict);
    }, 25_000);

    describe('another date', () => {
        const guessed = async (page?: React.ReactElement) => {
            await pull(page);
            fireEvent.click(button('Canceled'));
            await told();
        };

        it('asks the model exactly that and changes the case itself, only the stamp fades', async () => {
            await guessed();
            const places = () => [...document.querySelectorAll('.scanner .item')].map((el) => el.querySelector('text')!.getAttribute('x'));
            const before = places();
            const drawing = () => Number(/scale\((.+)\)/.exec(document.querySelector<HTMLElement>('[data-fact=lead_time] .drawing')!.style.transform)![1]);
            const large = drawing();
            fireEvent.change(days(), { target: { value: '15' } });
            await waitFor(() => expect(number()).toBe(chanceOf(byLine(25334).values)));
            expect(vi.mocked(explain)).toHaveBeenCalledWith({ ...byLine(69723).values, lead_time: 15 });
            expect(about()).toHaveTextContent('the computer’s guess for that date');
            expect(document.querySelector('label')).toHaveTextContent('What if they had booked 15 days ahead?');
            const calendar = document.querySelector('[data-fact=lead_time]')!;
            expect(calendar).toHaveTextContent('15 days aheadlowers it a little');
            expect(calendar).toHaveClass('down');
            expect(drawing()).toBeLessThan(large * 0.75);
            expect(places()).toEqual(before);
            expect(outcome()).toHaveClass('faded');
            expect(heard()).toHaveTextContent('26%, the computer’s guess for that date. 15 days ahead lowers it a little.');

            fireEvent.change(days(), { target: { value: '315' } });
            expect(number()).toBe('67%');
            expect(document.querySelector('[data-fact=lead_time]')).toHaveTextContent('raises it a lot');
            expect(outcome()).not.toHaveClass('faded');
        });

        it('turns the words of the other facts too, where the model does', async () => {
            // On the 22nd, two facts that lower the real booking raise the one for the same day
            const { values } = SUITCASES[21];
            const words = (list: ReturnType<typeof factsIn>) => list.map((f) => effectOf(f.value).split(' ')[0]);
            const [real, other] = [words(factsIn(values)), words(factsIn({ ...values, lead_time: 0 }, values))];
            expect(real).not.toEqual(other);
            sessionStorage.setItem('searchflow-cases', JSON.stringify({ n: 21, done: true, guesses: { [SUITCASES[21].id]: { said: 'stayed', computer: true } } }));
            render(<Scanner />);
            await told();
            const said = () => [...document.querySelectorAll('.scanner .item')].map((el) => el.querySelector('.effect')!.textContent!.split(' ')[0]);
            expect(said()).toEqual(real);
            const bar = days();
            fireEvent.change(bar, { target: { value: bar.getAttribute('min')! } });
            const lowest = words(factsIn({ ...values, lead_time: Number(bar.getAttribute('min')) }, values));
            await waitFor(() => expect(said()).toEqual(lowest));
        });

        it('has ends that fit the booking', async () => {
            await guessed();
            expect(document.querySelector('.date p')).toHaveTextContent('1 day1 year');
            expect(days()).toHaveAttribute('max', '365');
            for (const { values: { lead_time } } of bookings) expect(lead_time).toBeLessThanOrEqual(730);
        });

        it('is forgotten with the next case and by a reload', async () => {
            await guessed();
            fireEvent.change(days(), { target: { value: '15' } });
            await waitFor(() => expect(number()).toBe('26%'));
            cleanup();
            render(<Scanner />);
            await waitFor(() => expect(number()).toBe('67%'));
            expect(outcome()).toHaveTextContent('They canceled');
            expect(shown()).toBe(4);
            expect(document.querySelector('.score')).toHaveTextContent('You 1, computer 1');
            expect(days()).toHaveValue('315');
            fireEvent.change(days(), { target: { value: '15' } });
            fireEvent.click(button('Next suitcase'));
            expect(number()).toBe('37%');
        });

        it('never reaches the staircase, which starting over clears', async () => {
            await guessed(<MemoryRouter><ScannerPage /></MemoryRouter>);
            const below = () => document.querySelector('.good figcaption')!;
            await waitFor(() => expect(below()).toHaveTextContent('Of 1,496 that scored 60 to 70%, 1,029 canceled. Your last suitcase is one of these.'));
            fireEvent.change(days(), { target: { value: '1' } });
            await waitFor(() => expect(number()).toBe(chanceOf({ ...byLine(69723).values, lead_time: 1 })));
            expect(below()).toHaveTextContent('Of 1,496 that scored 60 to 70%');
            fireEvent.click(document.querySelectorAll('.stairs button')[2]); // looking at another column
            expect(below()).toHaveTextContent('scored 20 to 30%');

            fireEvent.click(part('.small-print').getByRole('button', { name: 'Start over' }));
            await waitFor(() => expect(below()).not.toHaveTextContent('Your last'));
            expect(line()).toHaveTextContent('Drag the suitcase into the scanner.');
            expect(handle()).toHaveFocus();
            fireEvent.keyDown(handle(), { key: 'Enter' });
            await inside(); // the old guess is gone
            await waitFor(() => expect(below()).toHaveTextContent('60 to 70%, 1,029 canceled. Your last suitcase is one of these.'));
        });

        it('goes back when the finger turns out to be scrolling the page', async () => {
            await guessed();
            const bar = days();
            fireEvent.pointerDown(bar, { pointerId: 1 });
            fireEvent.change(bar, { target: { value: '71' } });
            fireEvent.pointerCancel(bar, { pointerId: 1 });
            expect(bar).toHaveValue('315');

            // Some browsers end the same swipe with a normal pointerup
            const finger = (type: string, y: number) => {
                const event = new MouseEvent(type, { bubbles: true, clientX: 100, clientY: y });
                Object.defineProperty(event, 'pointerType', { value: 'touch' });
                fireEvent(bar, event);
            };
            finger('pointerdown', 300);
            fireEvent.change(bar, { target: { value: '200' } });
            finger('pointermove', 240);
            finger('pointerup', 200);
            expect(bar).toHaveValue('315');

            finger('pointerdown', 300); // a tap is meant for the bar
            fireEvent.change(bar, { target: { value: '200' } });
            finger('pointerup', 301);
            expect(bar).toHaveValue('200');
        });
    });

    it('ends with a way back to the start', async () => {
        sessionStorage.setItem('searchflow-cases', JSON.stringify({ n: 39, done: true, guesses: { [SUITCASES[39].id]: { said: 'stayed', computer: true } } }));
        render(<Scanner />);
        await waitFor(() => expect(outcome()).not.toBeNull());
        noButton('Next suitcase');
        fireEvent.click(button('Start over'));
        await loaded();
        expect(handle()).toHaveAttribute('aria-valuetext', expect.stringContaining('Suitcase 1 of 40'));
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
        for (const truth of ['never saw them in training', 'first six are picked examples', 'The other 34 are a random draw', 'CC BY 4.0', 'Nuno Antonio, Ana de Almeida and Luis Nunes', 'not what the guest would have done', 'simulated traffic', 'worked out afterwards from the payments', 'only be known later', 'where the model starts, 37%', '38% really canceled', 'three others that count most', 'what the other ten add', 'different hotels, which the model is not told']) {
            expect(about).toHaveTextContent(truth);
        }
    });
});
