import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { StrictMode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { LYING, STANDING, SUITCASES, drawnAt, factsOf, throughAt } from '../components/xray/contents';
import { HowGood, bandOf, trackRecord } from '../components/xray/HowGood';
import { START, showChance, shortFact, toReading } from '../components/xray/reading';
import { Scanner } from '../components/xray/Scanner';
import { measure, placeAt } from '../components/xray/usePull';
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
const factsIn = (values: BookingValues) => factsOf(read(values).factors, values);

describe('what the scanner shows', () => {
    it('is the days booked ahead and the three others that count most, each with its direction', () => {
        for (const { values } of bookings) {
            const { factors } = read(values);
            const shown = factsOf(factors, values);
            expect(factors).toHaveLength(14);
            expect(shown).toHaveLength(4);
            expect(shown[0].id).toBe('lead_time');
            const push = (id: string) => factors.find((f) => f.feature === id)!.value;
            const least = Math.min(...shown.slice(1).map((f) => Math.abs(push(f.id))));
            for (const f of factors) if (!shown.some((s) => s.id === f.feature)) expect(Math.abs(f.value)).toBeLessThanOrEqual(least);
            for (const f of shown) expect(f.up).toBe(push(f.id) >= 0);
        }
    });

    it('is the same in the two that are compared, but for the days, and quite the same in the other two', () => {
        const [first, second, third, fourth] = SUITCASES.map((b) => factsIn(b.values));
        expect(second.slice(1)).toEqual(first.slice(1));
        expect([first[0], second[0]]).toEqual([{ id: 'lead_time', label: '315 days ahead', up: true }, { id: 'lead_time', label: '15 days ahead', up: false }]);
        expect(fourth).toEqual(third);
        // What the page says about them: 14 facts, one different, and none
        const other = Object.entries(SUITCASES[1].values).filter(([k, v]) => SUITCASES[0].values[k as keyof BookingValues] !== v);
        expect(other).toEqual([['lead_time', 15]]);
        expect(SUITCASES[3].values).toEqual(SUITCASES[2].values);
    });

    it.each([['lying', LYING], ['standing', STANDING], ['lying and small', drawnAt(LYING, 0.55)]])('has room for every name, and lets one fact through at a time: %s', (_, { slots, box, body, narrow, label }) => {
        const wide = (text: string) => {
            const words = narrow && text.length > 9 ? text.split(' ') : [text];
            // Two lines: no line is longer than the longest word or about half of it
            return (narrow ? Math.max(...words.map((w) => w.length), Math.ceil(text.length / 2)) : text.length) * label * 0.56;
        };
        for (const { values } of bookings) {
            factsIn(values).forEach((a, i, all) => {
                expect(slots[i].y - box.h / 2).toBeGreaterThan(body.y + 14);
                expect(slots[i].y + box.h / 2 + label * (narrow ? 2.4 : 1.3)).toBeLessThan(body.y + body.height);
                all.slice(i + 1).forEach((b, j) => {
                    const other = slots[i + 1 + j];
                    expect(Math.abs(slots[i].x - other.x)).toBeGreaterThan(25);
                    if (slots[i].y === other.y) expect(Math.abs(slots[i].x - other.x), `${a.label} and ${b.label}`).toBeGreaterThan((wide(a.label) + wide(b.label)) / 2);
                });
            });
        }
        expect([0, 200, 1000].map((passed) => throughAt({ slots, box } as typeof LYING, passed))).toEqual([0, expect.any(Number), 4]);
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

describe('the way of a case', () => {
    it.each([[1440, 585], [1280, 485], [768, 709], [390, 463], [390, 348], [320, 260], [844, 260], [1920, 760]])('has it whole on both sides of the line at %i by %i', (width, height) => {
        const size = measure(width, height);
        const waiting = placeAt(0, size);
        const inside = placeAt(1, size);
        expect(waiting.x).toBeGreaterThanOrEqual(waiting.line);
        expect(waiting.x + size.bag).toBeLessThanOrEqual(width);
        expect(inside.x).toBeGreaterThanOrEqual(0);
        expect(inside.x + size.bag).toBeLessThanOrEqual(inside.line);
        expect(size.shape.h * size.unit + size.belt).toBeLessThan(height);
        // Out of sight at both ends, and always seen through while it leaves
        expect(placeAt(-1, size).x).toBeGreaterThanOrEqual(width);
        expect(placeAt(2, size).x + size.bag).toBeLessThanOrEqual(0);
        for (let pos = 1; pos <= 2; pos += 0.05) expect(placeAt(pos, size).line).toBeGreaterThanOrEqual(placeAt(pos, size).x + size.bag);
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
    const shown = () => [...document.querySelectorAll('.item')].filter((el) => !el.classList.contains('unseen')).length;
    const x = () => parseFloat(document.querySelector<HTMLElement>('.hall [data-case]')!.style.transform.split('(')[1]);
    const frames = (ms = 300) => new Promise((done) => setTimeout(done, ms));
    const loaded = () => waitFor(() => expect(document.querySelectorAll('.item')).toHaveLength(4));
    const inside = () => waitFor(() => expect(part('.counter').getByRole('group', { name: 'Your guess' })).toBeInTheDocument(), { timeout: 8000 });
    async function pull(page: React.ReactElement = <Scanner />) {
        render(page);
        await loaded();
        fireEvent.keyDown(handle(), { key: 'Enter' });
        await inside();
    }
    /** From the case in the scanner to the one at this place, also in the scanner */
    async function goTo(place: number) {
        for (let n = Number(/\d+/.exec(handle().getAttribute('aria-valuetext')!)![0]); n < place; n++) {
            fireEvent.click(button('Stayed'));
            fireEvent.click(button('Next suitcase'));
            await loaded();
            fireEvent.keyDown(handle(), { key: 'Enter' });
            await inside();
        }
    }
    /** A mouse with a time for every move, since a throw is about speed */
    const mouse = (type: string, at: number, time: number) => {
        const event = new MouseEvent(type, { bubbles: true, clientX: at, button: 0, buttons: type === 'pointerup' ? 0 : 1 });
        Object.defineProperties(event, { pointerId: { value: 1 }, pointerType: { value: 'mouse' }, timeStamp: { value: time } });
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
        expect(document.querySelectorAll('.hall .bag')).toHaveLength(1);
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

    it('follows the hand one to one, both ways, shows one fact after the other and changes the number once', async () => {
        window.matchMedia = originalMatchMedia;
        render(<Scanner />);
        await loaded();
        const numbers = new Set<string | null>();
        const seen: number[] = [];
        mouse('pointerdown', 1000, 1000);
        for (let way = 0; way < whole - 8; way += 8) {
            mouse('pointermove', 1000 - way, 1100 + way * 10);
            expect(x()).toBeCloseTo(size.waiting - way, 3);
            numbers.add(number());
            if (seen.at(-1) !== shown()) seen.push(shown());
        }
        expect(seen).toEqual([0, 1, 2, 3, 4]);
        expect([...numbers]).toEqual(['37%']);
        mouse('pointermove', 1000 - 100, 9000);
        expect(x()).toBeCloseTo(size.waiting - 100, 3);
        expect(shown()).toBe(0);
        mouse('pointermove', 1000 - whole, 12_000);
        mouse('pointerup', 1000 - whole, 13_000);
        await inside();
        expect(number()).toBe('67%');
        expect(about()).toHaveTextContent('the computer’s guess');
    });

    it('stays where a slow hand leaves it, goes on once all facts are through, and then stays in', async () => {
        window.matchMedia = originalMatchMedia;
        render(<Scanner />);
        await loaded();
        drag(whole * 0.5, 400);
        await frames();
        expect(x()).toBeCloseTo(size.waiting - whole * 0.5, 3);
        expect(number()).toBe('37%');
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
        expect(heard()).toHaveTextContent('Suitcase 1 of 40: 315 days ahead, more likely to cancel. 1 special request, less likely to cancel. No deposit, less likely to cancel. Travel website, more likely to cancel. 67%, the computer’s guess. What do you think?');
        expect(outcome()).toBeNull();
        noButton('Next suitcase');
        const facts = part('.stage').getByRole('list', { name: 'What counts most for suitcase 1 of 40' });
        expect(within(facts).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
            '315 days ahead: makes canceling more likely', '1 special request: makes canceling less likely',
            'No deposit: makes canceling less likely', 'Travel website: makes canceling more likely',
        ]);

        button('Stayed').focus();
        fireEvent.click(button('Stayed'));
        expect(outcome()).toHaveTextContent('They canceled');
        expect(line()).toHaveTextContent('You were wrong. The computer was right.');
        expect(line()).toHaveFocus();
        expect(heard()).toHaveTextContent('Suitcase 1 of 40: they canceled. You were wrong. The computer was right.');
        noButton('Canceled');
        expect(part('.counter').getByText('What if they had booked later?')).toBeInTheDocument();

        fireEvent.click(button('Next suitcase'));
        expect(handle()).toHaveFocus();
        await loaded();
        // It waits for the hand again
        expect(x()).toBe(size.waiting);
        expect(number()).toBe('37%');
        expect(line()).toHaveTextContent('Drag the suitcase into the scanner.');
        expect(document.querySelector('.hall .tag')).toHaveTextContent('booked15days ahead');
        expect(shown()).toBe(0);
        expect(outcome()).toBeNull();
        expect(heard()).toBeEmptyDOMElement();
        fireEvent.keyDown(handle(), { key: 'Enter' });
        await inside();
        expect(number()).toBe('26%');
        expect(line()).toHaveTextContent('To the computer, the same trip, but booked 15 days ahead, not 315.');
        fireEvent.click(button('Stayed'));
        expect(outcome()).toHaveTextContent('They stayed');
        expect(line()).toHaveTextContent('You were right, and so was the computer.');
    });

    it('lets the old case leave with its stamp on before the next one comes, and changes the number once', async () => {
        window.matchMedia = originalMatchMedia; // with motion
        await pull();
        fireEvent.click(button('Canceled'));
        fireEvent.click(button('Next suitcase'));
        const seen: string[] = [];
        for (let i = 0; i < 400 && !(seen.length && x() === size.waiting); i++) {
            const now = `${document.querySelector('.hall .tag')!.textContent} ${outcome()?.textContent ?? 'no stamp'} ${number()} ${x() > size.inside ? 'comes' : 'leaves'}`;
            if (seen.at(-1) !== now) seen.push(now);
            await frames(8);
        }
        expect(seen).toEqual(['booked315days ahead They canceled 37% leaves', 'booked15days ahead no stamp 37% comes']);
    }, 15_000);

    it.each([[27468, 'You were right. The computer was wrong.'], [4784, 'You were wrong, and so was the computer.']])('says who was right about line %i', async (which, verdict) => {
        await pull();
        await goTo(SUITCASES.indexOf(byLine(which)) + 1);
        fireEvent.click(button('Stayed'));
        expect(line()).toHaveTextContent(verdict);
    });

    describe('another date', () => {
        const guessed = async (page?: React.ReactElement) => {
            await pull(page);
            fireEvent.click(button('Canceled'));
        };

        it('asks the model exactly that, and lets only the number speak for it', async () => {
            await guessed();
            const before = document.querySelector('.scanner')!.innerHTML;
            fireEvent.change(days(), { target: { value: '15' } });
            await waitFor(() => expect(number()).toBe(chanceOf(byLine(25334).values)));
            expect(vi.mocked(explain)).toHaveBeenCalledWith({ ...byLine(69723).values, lead_time: 15 });
            expect(about()).toHaveTextContent('the computer’s guess for that date');
            expect(document.querySelector('label')).toHaveTextContent('What if they had booked 15 days ahead?');
            expect(document.querySelector('.scanner')!.innerHTML).toBe(before);
            // The facts were those of the real booking, and so was the stamp
            expect(document.querySelector('.scene')).toHaveClass('invented');
            expect(heard()).toHaveTextContent('26%, the computer’s guess for that date.');

            fireEvent.change(days(), { target: { value: '315' } });
            expect(number()).toBe('67%');
            expect(document.querySelector('.scene')).not.toHaveClass('invented');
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

    it('remembers a case that waits as well as one that is in', async () => {
        await pull();
        fireEvent.click(button('Canceled'));
        fireEvent.click(button('Next suitcase'));
        await loaded();
        cleanup();
        render(<Scanner />);
        await loaded();
        expect(handle()).toHaveAttribute('aria-valuetext', 'Suitcase 2 of 40, booked 15 days ahead, waiting');
        expect(x()).toBe(size.waiting);
    });

    it('ends with a way back to the start', async () => {
        sessionStorage.setItem('searchflow-suitcase', JSON.stringify({ n: 39, done: true, guesses: { [SUITCASES[39].id]: 'stayed' } }));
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
        for (const truth of ['never saw them in training', 'first six are picked examples', 'The other 34 are a random draw', 'CC BY 4.0', 'Nuno Antonio, Ana de Almeida and Luis Nunes', 'not what the guest would have done', 'simulated traffic', 'worked out afterwards from the payments', 'only be known later', 'where the model starts, 37%', '38% really canceled', 'three others that count most', 'do not add up to the number', 'different hotels, which the model is not told']) {
            expect(about).toHaveTextContent(truth);
        }
    });
});
