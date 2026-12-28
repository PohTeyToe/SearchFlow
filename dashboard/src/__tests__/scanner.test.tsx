import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { StrictMode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { placesOn } from '../components/xray/Answers';
import { BELT } from '../components/xray/belt';
import { LABEL, LYING, STANDING, chanceAfter, contentsOf, countedAt, lay } from '../components/xray/contents';
import { HowGood, bandOf, trackRecord } from '../components/xray/HowGood';
import { START, logit, showChance, shortFact, toReading } from '../components/xray/reading';
import { Scanner } from '../components/xray/Scanner';
import { measure } from '../components/xray/useBelt';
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
const loadOf = (values: BookingValues, shape = LYING) => {
    const { base, chance, factors } = read(values);
    return { base, chance, things: lay(contentsOf(factors, values), shape) };
};

describe('what lies in a case', () => {
    it('is the calendar, the three others that count most and one bag for all the rest, and adds up to the answer', () => {
        for (const { values } of bookings) {
            const { base, chance, factors } = read(values);
            const things = contentsOf(factors, values);
            expect(factors).toHaveLength(14);
            expect(things).toHaveLength(5);
            expect(things[0].id).toBe('lead_time');
            expect(things[4]).toMatchObject({ id: 'rest', label: 'everything else' });
            const smallest = Math.min(...things.slice(1, 4).map((t) => Math.abs(t.value)));
            for (const f of factors) if (!things.some((t) => t.id === f.feature)) expect(Math.abs(f.value)).toBeLessThanOrEqual(smallest);
            const sum = things.reduce((all, t) => all + t.value, logit(base));
            expect(1 / (1 + Math.exp(-sum))).toBeCloseTo(chance, 5);
        }
    });

    it('is packed the same in the two cases that are compared, but for the calendar', () => {
        const [first, second, third, fourth] = BELT.map((b) => loadOf(b.values).things);
        expect(first.map((t) => t.id)).toEqual(second.map((t) => t.id));
        first.slice(1).forEach((t, i) => {
            const { x, y, w, h, label } = second[i + 1];
            expect({ x, y, w, h, label }).toEqual({ x: t.x, y: t.y, w: t.w, h: t.h, label: t.label });
            expect(Math.sign(second[i + 1].value)).toBe(Math.sign(t.value));
        });
        expect(second[0].w).toBeLessThan(first[0].w);
        expect([first[0].label, second[0].label]).toEqual(['315 days ahead', '15 days ahead']);
        expect(fourth).toEqual(third);
        // What the page says about them: 14 facts, one different, and none
        const facts = (i: number) => Object.entries(BELT[i].values);
        expect(facts(1).filter(([k, v]) => BELT[0].values[k as keyof BookingValues] !== v)).toEqual([['lead_time', 15]]);
        expect(BELT[3].values).toEqual(BELT[2].values);
    });

    it.each([['lying', LYING], ['standing', STANDING]])('has room for everything and its name, and one thing at a time in the light: %s', (_, shape) => {
        const { body } = shape;
        const wide = (text: string) => text.length * LABEL.size * 0.56;
        for (const { values } of bookings) {
            const { things } = loadOf(values, shape);
            things.forEach((a, i) => {
                expect(a.y - a.h / 2).toBeGreaterThanOrEqual(body.y + 17);
                expect(a.y + a.h / 2 + LABEL.gap).toBeLessThan(body.y + body.height);
                for (const b of things.slice(i + 1)) {
                    expect(Math.abs(a.x - b.x)).toBeGreaterThan(40);
                    const apart = Math.abs(a.x - b.x) * 2 >= Math.max(a.w, wide(a.label)) + Math.max(b.w, wide(b.label)) - 14 || Math.abs(a.y - b.y) >= (a.h + b.h) / 2 + 4;
                    expect(apart, `${a.label} and ${b.label}`).toBe(true);
                }
            });
        }
    });

    it('is named in short, plain words', () => {
        for (const { values } of bookings) for (const { id } of features) expect(shortFact(id, values).length).toBeLessThan(19);
        expect(shortFact('market_segment_encoded', byLine(69723).values)).toBe('Travel website');
    });
});

describe('the number', () => {
    it('starts at the average', () => {
        expect(START).toBeCloseTo(read(bookings[0].values).base, 3);
    });

    it('changes once per thing, up for orange and down for blue, and ends at the answer', () => {
        for (const { values } of bookings) {
            const load = loadOf(values);
            expect(chanceAfter(load, 0)).toBeCloseTo(load.base, 6);
            load.things.forEach((t, i) => {
                expect(countedAt(load.things, t.x - 0.1)).toBe(i);
                expect(countedAt(load.things, t.x)).toBe(i + 1);
                if (i < 4) expect(chanceAfter(load, i + 1) > chanceAfter(load, i)).toBe(t.value > 0);
            });
            expect(chanceAfter(load, 5)).toBe(load.chance);
        }
    });

    it('is never certain', () => {
        expect([0.0004, 0.004, 0.006, 0.5, 0.994, 0.9978].map(showChance)).toEqual(['<1', '<1', '1', '50', '99', '>99']);
    });
});

describe('the tags on the rim', () => {
    it.each([[1440, 705], [1280, 605], [768, 829], [390, 579], [320, 400], [844, 400]])('stay clear of everything in the case at %i wide', (width, height) => {
        const { shape, unit } = measure(width, height);
        const { top, height: tall, width: wide, left } = placesOn(shape, unit);
        const highest = Math.min(...shape.slots.map((s) => s.y - shape.box.h / 2));
        expect(top + tall).toBeLessThanOrEqual(highest * unit);
        expect(tall).toBeGreaterThanOrEqual(40);
        expect(left.canceled + wide).toBeLessThan(left.stayed);
    });
});

describe('Scanner', () => {
    // Queries look at one part of the page each. Within its part, a query skips whatever is hidden.
    const part = (selector: string) => within(document.querySelector<HTMLElement>(selector)!);
    const belt = () => document.querySelector<HTMLElement>('.handle')!;
    const said = () => belt().getAttribute('aria-valuetext')!;
    const heard = () => document.querySelector('[data-heard]')!;
    const line = () => document.querySelector('.say')!;
    const about = () => document.querySelector('.number-name')!;
    const chanceOf = (values: BookingValues) => `${showChance(engine.explain(values).chance)}%`;
    const next = () => part('.desk').getByRole('button', { name: 'Next suitcase' });
    const tag = (name: 'Canceled' | 'Stayed') => part('.answers').getByRole('button', { name });
    const noTags = () => expect(document.querySelector('.answers')).toBeNull();
    const days = () => part('.desk').getByRole('slider', { name: 'Days booked ahead' });
    const truth = () => document.querySelector('.window .truth');
    const loaded = () => waitFor(() => expect(document.querySelectorAll('.window .item').length).toBeGreaterThan(0));
    const lit = () => document.querySelectorAll('.window .on-belt:first-child .item.up, .window .on-belt:first-child .item.down').length;
    const row = () => parseFloat(document.querySelector<HTMLElement>('[data-row]')!.style.transform.split('(')[1]);
    const tagsUp = () => waitFor(() => expect(document.querySelector('.answers')).not.toBeNull(), { timeout: 8000 });
    async function pull(page: React.ReactElement = <Scanner />) {
        render(page);
        await loaded();
        fireEvent.keyDown(belt(), { key: 'Enter' });
        await tagsUp();
    }
    async function goTo(place: number) {
        for (let i = Number(belt().getAttribute('aria-valuenow')); i < place; i++) fireEvent.keyDown(belt(), { key: 'PageUp' });
        await waitFor(() => expect(said()).toContain(`Suitcase ${place} of 40, ${chanceOf(BELT[place - 1].values)}, the computer’s guess`));
    }
    /** A mouse with a time for every move, since a throw is about speed */
    const mouse = (type: string, x: number, at: number, y = 400, el = document.querySelector('.stage')!) => {
        const event = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, button: 0, buttons: type === 'pointerup' ? 0 : 1 });
        Object.defineProperties(event, { pointerId: { value: 1 }, pointerType: { value: 'mouse' }, timeStamp: { value: at } });
        fireEvent(el, event);
    };
    const drag = (way: number, ms: number, from = 1420) => {
        mouse('pointerdown', from, 1000);
        for (let i = 1; i <= 6; i++) mouse('pointermove', from - (i * way) / 6, 1000 + i * ms);
        mouse('pointerup', from - way, 1000 + 6 * ms + (ms > 50 ? 500 : 2)); // a slow hand rests before it lets go
    };
    const { pitch } = measure(1440, 720);
    const frames = (ms = 300) => new Promise((done) => setTimeout(done, ms));

    beforeEach(() => { Element.prototype.setPointerCapture = vi.fn(); });
    afterEach(() => { vi.restoreAllMocks(); });

    it('stands still when it opens, with the first case in front of the light and the average on the number', async () => {
        window.matchMedia = originalMatchMedia; // with motion
        render(<StrictMode><Scanner /></StrictMode>);
        await loaded();
        const before = row();
        expect(before).toBe(pitch);
        await frames(600);
        expect(row()).toBe(before);
        expect(document.querySelector('[data-number]')).toHaveTextContent('37');
        expect(about()).toHaveTextContent('average chance of canceling');
        expect(said()).toBe('Suitcase 1 of 40, 37%, average chance of canceling');
        expect(document.querySelector('.hint')).toHaveTextContent('Pull the suitcase into the light.');
        expect(lit()).toBe(0);
        noTags();
        for (const later of ['.later', '.next', '.truth', '.small-print button']) expect(document.querySelector(later)).toBeNull();
    });

    it('can be reached as a slider among everything on the page', async () => {
        render(<Scanner />);
        expect(screen.getByRole('slider')).toBe(belt());
        expect(belt()).toHaveAccessibleName('Suitcases on the belt');
    }, 20_000);

    it('follows the hand one to one, lights one thing after the other and says so at once', async () => {
        window.matchMedia = originalMatchMedia;
        render(<Scanner />);
        await loaded();
        const { slots } = LYING;
        const { bag, unit, line: light, rest } = measure(1440, 720);
        const load = loadOf(byLine(69723).values);
        mouse('pointerdown', 1420, 1000);
        for (let i = 0; i < 5; i++) {
            // Until thing i has just crossed
            const way = (slots[i].x + 4) * unit + (rest + pitch - bag / 2 - light);
            mouse('pointermove', 1420 - way, 2000 + i * 1000);
            await waitFor(() => expect(lit()).toBe(i + 1));
            expect(row()).toBeCloseTo(pitch - way, 3);
            const so = 'chance so far';
            expect(said()).toBe(`Suitcase 1 of 40, ${showChance(chanceAfter(load, i + 1))}%, ${so}`);
        }
        noTags(); // not before the whole case is in
    });

    it('stays where a slow hand leaves it, and rolls in once everything has crossed', async () => {
        await render(<Scanner />);
        await loaded();
        drag(pitch * 0.5, 400);
        await frames();
        expect(row()).toBeCloseTo(pitch * 0.5, 3);
        noTags();
        drag(pitch * 0.32, 400);
        await waitFor(() => expect(row()).toBeCloseTo(0, 6));
        await tagsUp();
    });

    it.each([[300, 'a short throw'], [1400, 'one across the whole page']])('brings the next bag and never skips one: %i px, %s', async (way) => {
        window.matchMedia = originalMatchMedia;
        await pull();
        drag(way, 9);
        await waitFor(() => expect(said()).toContain('Suitcase 2 of 40, 26%, the computer’s guess'), { timeout: 9000 });
    }, 25_000);

    it('is there at once after a throw for people who ask for less motion', async () => {
        await pull();
        drag(300, 9);
        await waitFor(() => expect(row()).toBeCloseTo(-pitch, 3));
    });

    it('moves with the keyboard, a little or a whole bag, and stops at both ends', async () => {
        render(<Scanner />);
        await loaded();
        const at = () => belt().getAttribute('aria-valuenow');
        for (let i = 0; i < 14 && !said().includes('guess'); i++) {
            fireEvent.keyDown(belt(), { key: 'ArrowRight' });
            await frames(50);
        }
        expect(said()).toContain('Suitcase 1 of 40, 67%, the computer’s guess');
        fireEvent.keyDown(belt(), { key: 'PageUp' });
        await waitFor(() => expect(at()).toBe('2'));
        fireEvent.keyDown(belt(), { key: 'End' });
        fireEvent.keyDown(belt(), { key: 'ArrowRight' });
        await waitFor(() => expect(at()).toBe('40'));
        fireEvent.keyDown(belt(), { key: 'Home' });
        await waitFor(() => expect(said()).toContain('Suitcase 1 of 40, 67%'));
    });

    it('goes one step at a time: guess, then what happened, then another date, then the next case', async () => {
        await pull();
        expect(line()).toHaveTextContent('What do you think? Pull a tag.');
        expect(truth()).toBeNull();
        expect(document.querySelector('.later')).toBeNull();
        expect(document.querySelector('.next')).toBeNull();

        fireEvent.click(tag('Stayed'));
        expect(byLine(69723).canceled).toBe(true);
        expect(truth()).toHaveTextContent('Canceled');
        expect(line()).toHaveTextContent('You were wrong. The computer was right.');
        expect(heard()).toHaveTextContent('Suitcase 1 of 40: canceled. You were wrong. The computer was right.');
        noTags();
        expect(part('.desk').getByText('What if they had booked later?')).toBeInTheDocument();

        next().focus();
        fireEvent.click(next());
        expect(belt()).toHaveFocus();
        await waitFor(() => expect(line()).toHaveTextContent('Just like the last one, but booked 15 days ahead, not 315. What do you think?'));
        expect(heard()).toHaveTextContent('Suitcase 2 of 40: 26%, the computer’s guess.');
        expect(heard()).not.toHaveTextContent(/canceled|stayed/i);
        fireEvent.click(tag('Stayed'));
        expect(line()).toHaveTextContent('You were right, and so was the computer.');
        // One stamp, and no word twice once the tag has been stamped over
        expect(document.querySelectorAll('.window .on-belt')[1].querySelectorAll('.truth')).toHaveLength(1);
        for (const drawn of document.querySelectorAll('.stamped')) expect(drawn).toHaveAttribute('aria-hidden', 'true');
    });

    it.each([[27468, 'Stayed', 'You were right. The computer was wrong.'], [4784, 'Stayed', 'You were wrong, and so was the computer.']] as const)('says who was right about line %i', async (which, given, verdict) => {
        await pull();
        await goTo(BELT.indexOf(byLine(which)) + 1);
        fireEvent.click(tag(given));
        expect(line()).toHaveTextContent(verdict);
    });

    describe('a tag', () => {
        const move = (el: HTMLElement, type: string, dx: number, dy: number) => mouse(type, 300 + dx, 1000, 200 + dy, el);
        const click = (el: HTMLElement, detail: number) => { if (el.isConnected) fireEvent(el, new MouseEvent('click', { bubbles: true, detail })); };

        it('counts when it is let go on the case, and leaves the belt alone', async () => {
            await pull();
            const el = tag('Canceled');
            const before = row();
            move(el, 'pointerdown', 0, 0);
            move(el, 'pointermove', 30, 120);
            expect(el.style.transform).toBe('translate(30px, 120px)'); // one to one
            move(el, 'pointerup', 30, 120);
            expect(truth()).toHaveTextContent('Canceled');
            expect(row()).toBe(before);
        });

        it.each([['hardly moved', [[14, 9]]], ['brought back to where it was', [[10, 140], [1, 1]]]])('is no guess when it is %s', async (_, ways) => {
            await pull();
            const el = tag('Canceled');
            move(el, 'pointerdown', 0, 0);
            for (const [dx, dy] of ways) move(el, 'pointermove', dx, dy);
            const [dx, dy] = ways.at(-1)!;
            move(el, 'pointerup', dx, dy);
            click(el, 1);
            expect(truth()).toBeNull();
            expect(el.style.transform).toBe('');
            click(el, 1); // but the next press is
            expect(truth()).toBeNull(); // no new press began
            move(el, 'pointerdown', 0, 0);
            move(el, 'pointerup', 0, 0);
            click(el, 1);
            expect(truth()).toHaveTextContent('Canceled');
        });

        it('keeps the other one from answering while it is in a hand', async () => {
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

    describe('another date', () => {
        const guessed = async (page?: React.ReactElement) => {
            await pull(page);
            fireEvent.click(tag('Canceled'));
        };

        it('turns the first case into the second, moves only the calendar and takes the stamp away', async () => {
            await guessed();
            const others = () => [...document.querySelectorAll('.window .on-belt:first-child .item')].slice(1).map((el) => el.outerHTML);
            const before = others();
            fireEvent.change(days(), { target: { value: '15' } });
            await waitFor(() => expect(said()).toBe(`Suitcase 1 of 40, ${chanceOf(byLine(25334).values)}, the computer’s new guess`));
            expect(vi.mocked(explain)).toHaveBeenCalledWith({ ...byLine(69723).values, lead_time: 15 });
            expect(others()).toEqual(before);
            expect(document.querySelector('.window .item')).toHaveTextContent('15 days ahead');
            expect(document.querySelector('.later label')).toHaveTextContent('What if they had booked 15 days ahead?');
            expect(document.querySelector('.hall .tag')).toHaveTextContent('booked315days ahead');
            expect(truth()).toBeNull();

            fireEvent.change(days(), { target: { value: '315' } });
            await waitFor(() => expect(said()).toContain('67%, the computer’s guess'));
            expect(truth()).toHaveTextContent('Canceled');
            expect(document.querySelector('.stamped.now')).toBeNull(); // stamped before, not again
        });

        it('lasts until the case leaves, and is forgotten by a reload', async () => {
            await guessed();
            fireEvent.change(days(), { target: { value: '15' } });
            await waitFor(() => expect(said()).toContain('26%'));
            fireEvent.click(next());
            await waitFor(() => expect(said()).toContain('Suitcase 2 of 40, 26%'));
            fireEvent.keyDown(belt(), { key: 'PageDown' });
            await waitFor(() => expect(said()).toContain('Suitcase 1 of 40, 67%, the computer’s guess'));
            fireEvent.change(days(), { target: { value: '0' } });
            await waitFor(() => expect(said()).toContain('5%'));
            cleanup();
            render(<Scanner />);
            await waitFor(() => expect(said()).toContain('Suitcase 1 of 40, 67%, the computer’s guess'));
            expect(document.querySelectorAll('.window .on-belt:first-child .item')).toHaveLength(5);
            expect(line()).toHaveTextContent('You were right, and so was the computer.');
        });

        it('never reaches the staircase, which starting over clears for good', async () => {
            window.matchMedia = originalMatchMedia; // with motion, so the first case rolls back out of the light
            render(<MemoryRouter><ScannerPage /></MemoryRouter>);
            await loaded();
            fireEvent.keyDown(belt(), { key: 'Enter' });
            await tagsUp();
            const below = () => document.querySelector('.good figcaption')!;
            await waitFor(() => expect(below()).toHaveTextContent('Of 1,496 that scored 60 to 70%, 1,029 canceled. Your last suitcase is one of these.'));
            fireEvent.click(tag('Canceled'));
            fireEvent.change(days(), { target: { value: '0' } });
            await waitFor(() => expect(said()).toContain('5%'));
            expect(below()).toHaveTextContent('Of 1,496 that scored 60 to 70%');

            fireEvent.click(part('.small-print').getByRole('button', { name: 'Start over' }));
            const seen = new Set<string>();
            await waitFor(() => { seen.add(below().textContent!); expect(row()).toBe(pitch); }, { timeout: 9000, interval: 20 });
            await waitFor(() => expect(below()).not.toHaveTextContent('Your last'));
            await frames(200);
            expect(below()).not.toHaveTextContent('Your last');
            expect(document.querySelector('.hint')).not.toBeNull();
            expect(belt()).toHaveFocus();
            expect(truth()).toBeNull();
        }, 25_000);

        it('puts the calendar back when the finger turns out to be scrolling the page', async () => {
            await guessed();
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

            finger('pointerdown', 300); // a tap is meant for the slider
            fireEvent.change(lead, { target: { value: '200' } });
            finger('pointerup', 301);
            expect(lead).toHaveValue('200');
        });
    });

    it.each([['desktop', 1440, 720], ['phone', 390, 579]])('counts every quick press while the bags pass, and keeps the focus: %s', async (_, width, height) => {
        vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(width);
        vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(height);
        window.matchMedia = originalMatchMedia; // with motion
        await pull();
        expect(document.querySelector('.stage')!.classList.contains('phone')).toBe(width < 760);
        fireEvent.click(tag('Canceled'));
        next().focus();
        fireEvent.click(next());
        for (let i = 0; i < 5; i++) {
            expect(belt()).toHaveFocus();
            fireEvent.keyDown(belt(), { key: 'Enter' });
            await frames(60);
        }
        await waitFor(() => expect(said()).toMatch(/^Suitcase 7 of 40, \S+ the computer’s guess/), { timeout: 12_000 });
        expect(tag('Canceled')).toBeInTheDocument();
    }, 25_000);

    it('goes on calmly, so that every thing can be seen to count', async () => {
        window.matchMedia = originalMatchMedia; // with motion
        await pull();
        fireEvent.click(tag('Canceled'));
        const started = performance.now();
        fireEvent.click(next());
        const second = () => document.querySelectorAll('.window .on-belt')[1].querySelectorAll('.item.up, .item.down').length;
        const at: number[] = [];
        await waitFor(() => { while (at.length < second()) at.push(performance.now() - started); expect(at).toHaveLength(5); }, { timeout: 9000, interval: 5 });
        expect(at[4] - at[0]).toBeGreaterThan(650);
    }, 20_000);

    it('ends with a way back to the start', async () => {
        await pull();
        fireEvent.keyDown(belt(), { key: 'End' });
        await waitFor(() => expect(said()).toContain('Suitcase 40 of 40'));
        await tagsUp();
        fireEvent.click(tag('Stayed'));
        expect(part('.desk').queryByRole('button', { name: 'Next suitcase' })).toBeNull();
        fireEvent.click(part('.desk').getByRole('button', { name: 'Start over' }));
        await waitFor(() => expect(said()).toBe('Suitcase 1 of 40, 37%, average chance of canceling'));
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
        fireEvent.keyDown(belt(), { key: 'Enter' });
        await waitFor(() => expect(said()).toContain('67%, the computer’s guess'));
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
        for (const truth of ['never saw them in training', 'first six are picked examples', 'The other 34 are a random draw', 'CC BY 4.0', 'Nuno Antonio, Ana de Almeida and Luis Nunes', 'not what the guest would have done', 'simulated traffic', 'worked out afterwards from the payments', 'only be known later', 'model’s average, 37%', '38% really canceled', 'sum of the other ten', 'different hotels, which the model is not told']) {
            expect(about).toHaveTextContent(truth);
        }
    });
});
