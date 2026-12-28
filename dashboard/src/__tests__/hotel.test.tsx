import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { StrictMode } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import App from '../App';
import { advise, howOften, LARGEST, SMALLEST } from '../components/hotel/advice';
import averages from '../components/hotel/data/averages.json';
import houses from '../components/hotel/data/houses.json';
import { compared, ending, Film, ROW } from '../components/hotel/film';
import { averageOf, endOf, expectedOf, firstNight, FIRST_NIGHT, guestById, loadNights, modelAverage, modelSells, MOST, ROOMS, settle, SHARE, TARGET, TRIES, twinOf, USUAL, type Nights } from '../components/hotel/night';
import { aboutGuest, howMany, inHundred, whatHappened, whyOf } from '../components/hotel/words';
import { lateness } from '../components/hotel/painter';
import type { BookingValues } from '../model';
import { createEngine } from '../model/engine';

// jsdom has no workers, so the real trees run on this thread
const { file } = vi.hoisted(() => ({ file: { broken: false } }));
vi.mock('../model', async (importOriginal) => ({
    ...await importOriginal<typeof import('../model')>(),
    explain: async (values: BookingValues) => { if (file.broken) throw new Error('offline'); return engine.explain(values); },
}));
const raw = gunzipSync(readFileSync('src/model/data/trees.bin'));
const engine = createEngine(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer);

// The first page is a file of its own, and a busy machine may take a while to bring it
configure({ asyncUtilTimeout: 8000 });
const originalMatchMedia = window.matchMedia;
let all: Nights;
beforeEach(async () => { file.broken = false; all = await loadNights(); });
afterEach(() => { cleanup(); window.matchMedia = originalMatchMedia; });

const inBed = (f: Film) => f.actors.filter((a) => a && a.gone === undefined && a.to.at === 'room');
const outside = (f: Film) => f.actors.filter((a) => a && a.gone === undefined && a.to.at === 'street');
/** What is seen of a night that is over: who is in which window, who is outside, the sign, the sentence and the button */
const seen = (f: Film) => ({
    windows: inBed(f).map((a) => `${(a!.to as { room: number }).room}: ${a!.guest.id}`).sort(),
    outside: outside(f).map((a) => `${(a!.to as { spot: number }).spot}: ${a!.guest.id}`).sort(),
    stack: f.actors.filter((a) => a && a.gone === undefined && a.to.at === 'stack').length,
    aboard: f.actors.filter((a) => a?.seat !== undefined).length,
    bus: f.bus, dark: Math.round(f.dark), roof: Math.round(f.roof), sold: f.shown, line: f.line, model: f.model,
});
/** Lets the film run in steps of one frame */
const run = (f: Film, until: () => boolean, most = 30_000) => { let t = 0; while (!until()) { f.tick(16); t += 16; if (t > most) throw new Error(`Still "${f.line}" after ${most} ms`); } return t; };

describe('the nights', () => {
    it('are thirty times 220 real bookings, with the risk that the model in this repository gives them', () => {
        expect(all.nights).toHaveLength(30);
        for (const night of all.nights) expect(night).toHaveLength(220);
        for (const guest of [...all.nights.flat().filter((_, i) => i % 23 === 0), ...all.rare]) expect(Math.abs(engine.explain(guest.values).chance - guest.risk)).toBeLessThan(0.00051);
        expect(all.nights[FIRST_NIGHT]).toBe(firstNight);
    });

    it('have the averages the page speaks of', () => {
        expect(averages.nights).toBe(20_000);
        expect(averageOf(100).dark).toBeCloseTo(38.3, 1);
        expect([averageOf(USUAL).dark, averageOf(USUAL).outside].map((n) => n.toFixed(1))).toEqual(['3.5', '1.6']);
        expect([modelAverage.dark, modelAverage.outside].map((n) => n.toFixed(1))).toEqual(['3.9', '0.6']);
        // Why 159: that many bring 98, as many as the model aims for
        expect(Math.round(USUAL * SHARE)).toBe(TARGET);
    });

    it('put the first hundred in their rooms and the rest in the rooms that stayed empty, top floor first', () => {
        for (const night of all.nights) for (const sold of [ROOMS, 137, USUAL, MOST]) {
            const places = settle(night, sold);
            const { came, dark, outside: left } = endOf(night, sold);
            const taken = places.flatMap((p) => (p.at === 'room' ? [p.room] : []));
            const street = places.flatMap((p) => (p.at === 'street' ? [p.spot] : []));
            expect(new Set(taken).size).toBe(taken.length);
            expect([taken.length, street.length]).toEqual([ROOMS - dark, left]);
            expect(taken.length + street.length).toBe(came);
            expect(Math.min(dark, left)).toBe(0);
            expect(street).toEqual(street.map((_, i) => i));
            places.forEach((p, i) => {
                expect(p.at === 'nowhere').toBe(!night[i].came);
                if (i < ROOMS && night[i].came) expect(p).toEqual({ at: 'room', room: i });
            });
            // Nobody who booked later gets a room while somebody who booked earlier stands outside
            const extra = places.slice(ROOMS).filter((p) => p.at !== 'nowhere').map((p) => p.at);
            expect(extra.indexOf('street') < 0 || !extra.slice(extra.indexOf('street')).includes('room')).toBe(true);
            const floors = places.slice(ROOMS).flatMap((p) => (p.at === 'room' ? [Math.floor(p.room / 10)] : []));
            expect(floors).toEqual([...floors].sort((a, b) => b - a));
        }
    });

    it('are sold by the model for as long as no more than 98 guests are likely', () => {
        for (const night of all.nights) {
            const sold = modelSells(night);
            expect(expectedOf(night, sold)).toBeLessThanOrEqual(TARGET);
            expect(expectedOf(night, sold + 1)).toBeGreaterThan(TARGET);
        }
    });

    it('have a twin with the other ending for every booking, with the same risk to a point in a hundred', () => {
        for (const guest of all.nights.flat().filter((_, i) => i % 7 === 0)) {
            const twin = twinOf(guest, all);
            expect(twin.came).toBe(!guest.came);
            expect(guestById(twin.id, all)).toBe(twin);
            // Of those the model was surest about, nobody ever came. The page says so.
            if (guest.risk < 0.93) expect(Math.abs(inHundred(twin.risk) - inHundred(guest.risk))).toBeLessThanOrEqual(1);
            else expect(Math.max(...all.rare.filter((g) => g.came).map((g) => g.risk))).toBe(twin.risk);
        }
    });
});

describe('the film', () => {
    const start = () => { const f = new Film(); f.bring(all.nights); f.start(); return f; };

    it('shows something new in each of the first six rounds, in at most twelve seconds each, and never stands still for a second', () => {
        const f = start();
        const seen: [number, number, string][] = [];
        for (let n = 0; n < 6; n++) {
            let quiet = 0, longest = 0, before = '', last = '';
            const time = run(f, () => {
                if (f.round === n) last = [f.index, f.sold, f.line].join('|');
                const moving = f.actors.some((a) => a && ((a.from && f.now - a.since < a.takes) || (a.gone !== undefined && f.now - a.gone < 130) || f.now - a.since < 60)) || f.scan || f.bus || (f.counted !== undefined && f.now - f.counted < 26 * f.end.dark + 240);
                const now = `${f.line}${f.shown}${f.dark.toFixed(3)}${f.roof.toFixed(1)}`;
                quiet = moving || now !== before ? 0 : quiet + 16;
                before = now;
                longest = Math.max(longest, quiet);
                return f.round > n;
            });
            const [index, sold, line] = last.split('|');
            seen.push([Number(index), Number(sold), line]);
            expect(time).toBeLessThanOrEqual(12_000);
            expect(longest).toBeLessThan(1000);
        }
        expect(seen.map(([index, sold]) => [index, sold])).toEqual([[3, 100], [3, 159], [9, 159], [9, 141], [4, 167], [8, 145]]);
        expect(seen.map(([, , line]) => line)).toEqual([
            '4 in 10 bookings are canceled.',
            '3 rooms dark, nobody outside.',
            '20 bookings have no room.',
            '4 bookings outside instead of 20.',
            'It can be wrong. Over 10 nights: about 6 bookings outside, not 16.',
            '1 booking outside instead of 10.',
        ]);
    });

    it('lets every sentence of the first eight rounds stand long enough to be read', () => {
        const f = start();
        let line = f.line, since = f.now, count = 0;
        run(f, () => {
            if (f.line !== line) {
                const words = line.split(' ').length;
                // While it counts what is sold, only the number changes
                if (words > 3 && !/\d+ sold|^Sell|^Same night, always/.test(line)) { count++; expect(f.now - since, line).toBeGreaterThanOrEqual(words * 220); }
                line = f.line; since = f.now;
            }
            return f.round > 7;
        }, 90_000);
        expect(count).toBeGreaterThan(20);
    });

    it('goes on through every other night and says what the model did, better or worse', () => {
        const f = start();
        const nights = new Set<number>();
        for (let n = 0; n < 31; n++) { run(f, () => f.round > n || f.counted !== undefined && f.resting); nights.add(f.index); if (f.round <= n) run(f, () => f.round > n); }
        run(f, () => f.round > 32);
        expect(nights.size).toBeGreaterThanOrEqual(29);
    });

    it('ends every night with as many in bed and outside as really came', () => {
        const f = start();
        for (let n = 0; n < 8; n++) {
            run(f, () => /(no room|dark|outside|instead of \d+)\.$/.test(f.line));
            for (let i = 0; i < 30; i++) f.tick(16);
            const { came, outside: left } = f.end;
            expect(inBed(f)).toHaveLength(came - left);
            expect(outside(f)).toHaveLength(left);
            run(f, () => f.round > n);
        }
    });

    it('waits after two rounds when the other nights are not there yet, and goes on once they are', () => {
        const f = new Film();
        f.start();
        run(f, () => f.round === 2);
        for (let i = 0; i < 200; i++) f.tick(16);
        expect(f.index).toBe(FIRST_NIGHT);
        f.bring(all.nights);
        run(f, () => f.index === 9);
    });

    it('goes on with the first night when the others cannot be loaded, also by hand and with the model', () => {
        const f = new Film();
        f.start();
        run(f, () => f.round === 2);
        f.giveUp();
        run(f, () => f.line === '4 in 10 bookings are canceled.');
        run(f, () => f.line === '3 rooms dark, nobody outside.');
        f.pull(80);
        f.letGo();
        run(f, () => f.round === 6, 40_000);
        expect([f.index, f.sold]).toEqual([FIRST_NIGHT, MOST]);
        f.choose(true);
        run(f, () => /instead of|would have|the same/.test(f.line));
    });

    it('is taken over in the middle of any round, at once, and goes on with that number', () => {
        for (const wait of [40, 1500, 4000, 6300, 8200, 10_100, 14_000, 17_500, 21_000, 25_000]) {
            const f = start();
            for (let t = 0; t < wait; t += 16) f.tick(16);
            const night = f.index;
            for (const height of [f.roof + 3, 41, 41.4, 12, 0, 80, 200, 59]) {
                f.pull(height);
                const sold = ROOMS + Math.min(MOST - ROOMS, Math.round(height));
                // The roof, the number and the answer belong together before the next picture
                expect(f.shown).toBe(sold);
                expect(f.roof).toBe(Math.min(MOST - ROOMS, height));
                expect(f.line).toContain(`${sold} sold:`);
                f.tick(16);
                expect(f.roof).toBe(Math.min(MOST - ROOMS, height));
            }
            for (let i = 0; i < 60; i++) f.tick(16);
            const { came, outside: left } = endOf(all.nights[night], 159);
            expect([f.index, inBed(f).length, outside(f).length]).toEqual([night, came - left, left]);
            f.letGo();
            run(f, () => f.roof === 0);
            run(f, () => f.index !== night);
            expect(f.sold).toBe(159);
        }
    });

    it('plays the same night again for the model, and back', () => {
        const f = start();
        run(f, () => f.round === 2 && f.line.includes('no room'));
        f.choose(true);
        expect([f.index, f.sold, f.model]).toEqual([9, 141, true]);
        run(f, () => f.line === '4 bookings outside instead of 20.');
        f.choose(false);
        expect([f.index, f.sold, f.model]).toEqual([9, 159, false]);
        expect(f.line).toBe('Same night, always 159.');
        run(f, () => f.line === '20 bookings have no room.');
    });

    it('stands still while a booking is open, but nobody freezes in the air', () => {
        const f = start();
        run(f, () => f.line === 'So the extra bookings get their rooms.');
        for (let i = 0; i < 12; i++) f.tick(16);
        f.paused = true;
        const { line, round } = f;
        for (let i = 0; i < 400; i++) f.tick(16);
        expect([f.line, f.round]).toEqual([line, round]);
        expect(f.actors.every((a) => !a?.from || f.now - a.since >= a.takes)).toBe(true);
        f.paused = false;
        run(f, () => f.line === '3 rooms dark, nobody outside.');
    });

    it('stands at the end of each night for people who ask for less motion', () => {
        const f = new Film();
        f.bring(all.nights);
        f.still = true;
        f.start(1);
        expect(f.line).toBe('159 sold, 62 canceled. 3 rooms dark, nobody outside.');
        expect([inBed(f).length, outside(f).length, f.roof, f.dark]).toEqual([97, 0, 0, 1]);
        for (let i = 0; i < 500; i++) f.tick(16);
        expect(f.round).toBe(1);
        f.skip();
        expect([f.line, outside(f).length]).toEqual(['159 sold, 39 canceled. 20 bookings have no room.', 20]);
        f.step(-10);
        f.tick(16);
        expect(f.line).toBe('149 sold, 38 canceled. 11 bookings have no room.');
        expect(outside(f)).toHaveLength(endOf(all.nights[9], 149).outside);
    });

    it('counts bookings and never people, because one booking can be for several', () => {
        const people = (f: Film) => outside(f).reduce((sum, a) => sum + a!.guest.values.guests_total, 0);
        const said = new Set<string>();
        const f = new Film(() => said.add(f.line));
        f.bring(all.nights);
        f.start();
        run(f, () => f.line === '20 bookings have no room.');
        expect([outside(f).length, people(f)]).toEqual([20, 41]);
        run(f, () => f.round > 7, 90_000);
        for (const line of said) expect(line).not.toMatch(/guest|people|person/);
        expect(ending({ came: 0, never: 0, dark: 0, outside: 1 })).toBe('1 booking has no room.');
    });

    it('never leaves a figure of another night, so that a figure and its card are the same booking', () => {
        for (let round = 1; round < 7; round++) for (const wait of [0, 16, 64, 160, 320, 480]) {
            const f = start();
            run(f, () => f.round === round, 90_000);
            for (let t = 0; t < wait; t += 16) f.tick(16);
            const same = () => f.actors.every((a, i) => !a || a.guest === f.night[i]);
            expect(same()).toBe(true);
            f.pull(12);
            expect(same()).toBe(true);
            for (let t = 0; t < 700; t += 16) f.tick(16);
            expect(same()).toBe(true);
            expect(inBed(f).length + outside(f).length).toBe(f.end.came);
        }
    });

    it('goes on by key from the number that is shown', () => {
        const f = start();
        run(f, () => f.round === 1 && f.shown === 115);
        f.step(1);
        expect([f.sold, f.shown]).toEqual([116, 116]);
        const calm = new Film();
        calm.bring(all.nights);
        calm.still = true;
        calm.start(1);
        calm.step(-59);
        calm.choose(true);
        expect(calm.shown).toBe(165);
        calm.step(1);
        expect(calm.shown).toBe(166);
    });

    it('compares bookings with bookings and rooms with rooms', () => {
        const e = (dark: number, outside: number) => ({ came: 0, never: 0, dark, outside });
        expect(compared(e(0, 4), e(0, 20), 159)).toBe('4 bookings outside instead of 20.');
        expect(compared(e(8, 0), e(9, 0), 159)).toBe('8 rooms dark instead of 9.');
        expect(compared(e(0, 5), e(2, 0), 159)).toBe('5 bookings outside. Selling 159 would have left 2 rooms dark.');
        expect(compared(e(4, 0), e(0, 5), 159)).toBe('4 rooms dark. Selling 159 would have left 5 bookings outside.');
        expect(compared(e(0, 0), e(1, 0), 130)).toBe('Every room full. Selling 130 would have left 1 room dark.');
        expect(compared(e(0, 1), e(0, 0), 130)).toBe('1 booking outside. Selling 130 would have filled every room.');
        expect(compared(e(0, 2), e(0, 2), 159)).toBe('2 bookings outside, the same as with 159 sold.');
        expect(compared(e(0, 0), e(0, 0), 159)).toBe('Every room full, the same as with 159 sold.');
    });

    it('says that the house is full when the last one is in, and never before', () => {
        for (const first of [2, 3, 4, 5]) {
            const f = start();
            run(f, () => f.round === first && f.line === 'Now the house is full.', 90_000);
            const there = inBed(f).filter((a) => !a!.from || f.now - a!.since >= a!.takes);
            expect(there).toHaveLength(ROOMS);
        }
    });

    it('comes to the same settled picture from the middle of anything', () => {
        for (const round of [0, 1, 2, 3, 4, 5, 9]) {
            const played = start();
            run(played, () => played.round === round && played.resting === false && played.counted !== undefined || played.round === round && played.end.outside > 0 && /(no room|instead of \d+|dark|outside)\.$/.test(played.line) && !!played.bus === false && outside(played).length === played.end.outside, 120_000);
            for (let t = 0; t < 850 && !played.bus; t += 16) played.tick(16);
            played.bus = undefined;
            const expected = seen(played);
            for (const wait of [0, 300, 1200, 2500, 4000, 6000, 7600]) {
                const f = start();
                run(f, () => f.round === round, 120_000);
                for (let t = 0; t < wait && f.round === round; t += 16) f.tick(16);
                // As the painter does it: some are on the bus already
                if (f.bus) outside(f).slice(0, 2).forEach((a) => { a!.seat = f.bus!.riders.length; f.bus!.riders.push(a!); });
                if (f.round !== round) continue;
                f.settle();
                expect(seen(f)).toEqual(expected);
                const linked = start();
                run(linked, () => linked.round === 2 && !!linked.bus, 60_000);
                linked.show(f.picture);
                expect(seen(linked)).toEqual(expected);
            }
        }
    });

    it('fits everybody it ever sells to under the roof', () => {
        expect((MOST - ROOMS) % ROW).toBe(0);
    });
});

describe('a booking', () => {
    it('is told in plain words', () => {
        expect(aboutGuest(all.nights[9][62])).toBe('2 guests, booked 117 days ahead on a travel website.');
        for (const guest of [...all.nights.flat(), ...all.rare]) expect(aboutGuest(guest)).toMatch(/^\d+ guests?, booked (on the day itself|one day ahead|\d+ days ahead) .+[a-z]\.$/);
        const lost = all.nights[9].find((g) => !g.came)!;
        expect(whatHappened(lost)).toBe('They never came.');
        expect(whatHappened(all.nights[9][62], { at: 'street', spot: 0 })).toBe('They came, but every room was taken.');
    });

    it('says why a non-refundable booking counts as risky, because the label looks wrong', () => {
        const guest = all.nights.flat().find((g) => g.values.deposit_type_encoded === 'Non Refund')!;
        expect(whyOf(engine.explain(guest.values), guest)[0]).toBe('Marked non-refundable. In these records, nearly all such bookings were canceled.');
        // "No deposit" would seem to calm the model, only because of that label
        for (const other of all.nights[9]) for (const line of whyOf(engine.explain(other.values), other)) expect(line).toMatch(/^Marked non-refundable|^(?!No deposit).+: (much |a little )?(more|less) likely to cancel\.$/);
        // Rounded, this would say that all of them were canceled, beside one that came
        expect(howMany({ count: 3778, canceled: 3777 })).toBe('3,777 of 3,778 bookings like these were canceled.');
        expect(howMany({ count: 923, canceled: 395 })).toBe('Of 100 bookings like these, about 43 were canceled.');
    });
});

describe('your hotel', () => {
    it('sells the smallest number that fills the house, and never says more than was measured', () => {
        const tables: Record<string, number[][]> = houses;
        expect(tables[100]).toEqual(averages.sameNumber);
        for (let rooms = SMALLEST; rooms <= LARGEST; rooms += 10) for (const full of [SHARE, 0.8, 0.96, 0.99]) {
            const a = advise(tables[rooms], rooms, full);
            expect(a.full).toBeGreaterThanOrEqual(full - 0.002);
            expect(tables[rooms][a.sell - rooms]).toEqual([a.dark, a.outside, a.nights]);
            if (a.sell > rooms) expect(1 - tables[rooms][a.sell - rooms - 1][0] / rooms).toBeLessThan(full);
        }
        expect(howOften(averageOf(USUAL).nights, TRIES)).toBe('Somebody is left outside one night in 3.');
        // Two nights in 20,000 are rare, and they are not never
        const rare = advise(tables[40], 40, 0.7);
        expect([rare.sell, rare.nights]).toEqual([46, 2]);
        expect(howOften(rare.nights, TRIES)).toBe('Somebody was left outside in 2 of 20,000 tries.');
        expect(howOften(0, TRIES)).toBe('Nobody was left outside: none in 20,000 tries.');
        for (const table of Object.values(tables)) for (const [, outside, nights] of table) expect(Number.isInteger(nights) && nights > 0 || outside === 0).toBe(true);
    });
});

describe('the first page', { timeout: 20_000 }, () => {
    const calm = () => { window.matchMedia = ((query: string) => ({ ...originalMatchMedia(query), matches: query.includes('reduced-motion') })) as typeof window.matchMedia; };
    const open = async (path: string) => {
        window.history.pushState({}, '', path);
        render(<StrictMode><App /></StrictMode>);
        await screen.findByRole('heading', { name: 'Why hotels sell more rooms than they have' });
    };

    it('says the same to people who cannot see it, and sells with the keyboard', async () => {
        calm();
        await open('/');
        const roof = screen.getByRole('slider', { name: 'Rooms sold' });
        await waitFor(() => expect(roof).toHaveAttribute('aria-valuetext', '159 sold, 62 canceled. 3 rooms dark, nobody outside.'));
        fireEvent.keyDown(roof, { key: 'ArrowUp' });
        expect(roof).toHaveAttribute('aria-valuenow', '160');
        fireEvent.keyDown(roof, { key: 'Home' });
        expect(roof).toHaveAttribute('aria-valuenow', '100');
        expect(roof).toHaveAttribute('aria-valuetext', '100 sold, 38 canceled. 38 rooms dark, nobody outside.');
        fireEvent.click(screen.getByRole('button', { name: 'Let the model guess who cancels' }));
        expect(await screen.findByRole('button', { name: 'Without the model' })).toHaveAttribute('aria-pressed', 'true');
        expect(roof).toHaveAttribute('aria-valuenow', '165');
        expect(screen.getByRole('link', { name: 'Hotel booking demand datasets' })).toBeInTheDocument();
    });

    it('opens a booking at its address, so a reload keeps it, and its twin one step further', async () => {
        calm();
        await open('/?booking=9-62');
        const card = await screen.findByRole('dialog', { name: 'One booking' });
        expect(within(card).getByText('2 guests, booked 117 days ahead on a travel website.')).toBeInTheDocument();
        expect(await within(card).findByText('The model gave them a 30 in 100 chance of canceling.')).toBeInTheDocument();
        fireEvent.change(await within(card).findByRole('slider', { name: 'Try another date' }), { target: { value: '5' } });
        const chance = Math.round(engine.explain({ ...all.nights[9][62].values, lead_time: 5 }).chance * 100);
        expect(await within(card).findByText(`Booked 5 days ahead, it would say ${chance} in 100.`)).toBeInTheDocument();
        const toTwin = within(card).getByRole('button', { name: 'Same risk, but they never came' });
        toTwin.focus();
        fireEvent.click(toTwin);
        expect(await screen.findByRole('dialog', { name: 'Two bookings with the same risk' })).toHaveTextContent('They came.');
        expect(window.location.search).toBe('?booking=9-62&twin');
        // The key goes where the focus really is, not to the dialog
        expect(document.activeElement).not.toBe(document.body);
        fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
        await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
        expect(window.location.search).toBe('');
    });

    it('keeps the number that was sold in the address, for a reload and for a shared link', async () => {
        calm();
        await open('/?booking=3-163&sold=180');
        const roof = screen.getByRole('slider', { name: 'Rooms sold' });
        expect(await screen.findByText('They came, but every room was taken.')).toBeInTheDocument();
        expect(roof).toHaveAttribute('aria-valuenow', '180');
        cleanup();
        // Without it, enough are sold for this booking to be one of them
        await open('/?booking=3-163');
        expect(await screen.findByRole('dialog', { name: 'One booking' })).toBeInTheDocument();
        expect(screen.getByRole('slider', { name: 'Rooms sold' })).toHaveAttribute('aria-valuenow', '164');
        cleanup();
        await open('/?booking=3-20&sold=9999');
        await screen.findByRole('dialog', { name: 'One booking' });
        expect(screen.getByRole('slider', { name: 'Rooms sold' })).toHaveAttribute('aria-valuenow', '180');
    });

    it('puts up the same settled picture after playing, a reload, Back, Forward and another size', async () => {
        const sizes: (() => void)[] = [];
        const { ResizeObserver: Watch } = window;
        let width = 1440;
        vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => width);
        window.ResizeObserver = class { constructor(run: () => void) { sizes.push(run); } observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
        type Hotel = { film: Film; step: (ms: number) => void };
        const hotel = () => (window as unknown as { hotel: Hotel }).hotel;
        const play = (until: (f: Film) => boolean) => act(() => { const { film, step } = hotel(); for (let i = 0; i < 9000 && !until(film); i++) step(16); expect(until(film)).toBe(true); });
        const card = () => screen.findByRole('dialog', { name: 'One booking' });
        const closed = () => waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
        try {
            // With the model, and compared with another number than usual
            await open('/#step');
            await waitFor(() => expect(hotel().film.nights).toHaveLength(30));
            play((f) => f.line === '20 bookings have no room.');
            act(() => { hotel().film.pull(50); hotel().film.letGo(); });
            fireEvent.click(screen.getByRole('button', { name: 'Let the model guess who cancels' }));
            play((f) => f.line === '4 bookings outside instead of 12.');
            const played = seen(hotel().film);
            expect(played).toMatchObject({ sold: 141, model: true, aboard: 0, bus: undefined });

            fireEvent.keyDown(screen.getByRole('group', { name: /^The hotel/ }), { key: 'Enter' });
            await card();
            const { pathname, search } = window.location;
            expect(search).toBe(`?booking=${hotel().film.night[0].id}&sold=141&instead=150`);
            expect(seen(hotel().film)).toEqual(played);

            width = 390;
            act(() => sizes.forEach((run) => run()));
            expect(seen(hotel().film)).toEqual(played);

            // Back closes it and the film goes on. Forward comes in the middle of another night, with its bus.
            act(() => window.history.back());
            await closed();
            play((f) => f.index !== 9 && !!f.bus);
            act(() => window.history.forward());
            await card();
            expect(seen(hotel().film)).toEqual(played);

            // Back from another page
            fireEvent.click(screen.getByRole('button', { name: 'Menu' }));
            fireEvent.click(screen.getByRole('link', { name: 'Settings' }));
            await screen.findByRole('heading', { name: 'Settings' });
            act(() => window.history.back());
            await card();
            expect(seen(hotel().film)).toEqual(played);

            cleanup();
            await open(`${pathname}${search}#step`);
            await card();
            expect(seen(hotel().film)).toEqual(played);
        } finally {
            window.ResizeObserver = Watch;
            vi.restoreAllMocks();
        }
    });

    it('writes the number on the sign into the address, also while more are being sold', async () => {
        await open('/#step');
        const { film, step } = (window as unknown as { hotel: { film: Film; step: (ms: number) => void } }).hotel;
        await waitFor(() => expect(film.nights).toHaveLength(30));
        act(() => { while (!(film.round === 2 && film.shown === 107)) step(16); });
        // A few frames can pass before the page is drawn with the booking
        act(() => { fireEvent.keyDown(screen.getByRole('group', { name: /^The hotel/ }), { key: 'Enter' }); step(300); });
        await screen.findByRole('dialog', { name: 'One booking' });
        expect(window.location.search).toBe('?booking=9-0&sold=107');
        expect(film.shown).toBe(107);
        const { search } = window.location;
        cleanup();
        await open(`/${search}#step`);
        await screen.findByRole('dialog', { name: 'One booking' });
        expect((window as unknown as { hotel: { film: Film } }).hotel.film.shown).toBe(107);
    });

    it('closes a booking when the roof is moved by key, and tells the two risks of a far twin', async () => {
        calm();
        await open('/?booking=3-163&sold=180');
        await screen.findByText('They came, but every room was taken.');
        fireEvent.keyDown(screen.getByRole('slider', { name: 'Rooms sold' }), { key: 'Home' });
        await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
        expect(window.location.search).toBe('');
        expect(screen.getByRole('slider', { name: 'Rooms sold' })).toHaveAttribute('aria-valuenow', '100');
        cleanup();
        await open('/?booking=0-14&twin');
        expect(await screen.findByRole('dialog', { name: 'Two bookings, 99 and 92 in 100' })).toBeInTheDocument();
        cleanup();
        // The slider holds the date of the booking itself, also when that is more than a year away
        const n = all.nights[3].findIndex((g, i) => i < ROOMS && g.values.lead_time > 400);
        const night = n < 0 ? all.nights.findIndex((list) => list.slice(0, ROOMS).some((g) => g.values.lead_time > 400)) : 3;
        const place = all.nights[night].findIndex((g) => g.values.lead_time > 400);
        await open(`/?booking=${night}-${place}`);
        const date = await screen.findByRole('slider', { name: 'Try another date' });
        expect(date).toHaveValue(String(all.nights[night][place].values.lead_time));
    });

    it('keeps the story on time however long a frame takes, and does not count the time in a hidden tab', async () => {
        const frames: FrameRequestCallback[] = [];
        const ask = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((run) => { if (run.name === 'tick') frames.push(run); else setTimeout(() => run(performance.now()), 5); return 1; });
        try {
            await open('/');
            const line = () => document.querySelector('.line')!.textContent;
            const at = (ms: number) => act(() => { frames.splice(0).at(-1)!(ms); });
            at(1000);
            // Five frames a second
            for (let t = 1200; t <= 2600; t += 200) at(t);
            expect(line()).toBe('100 rooms, 100 bookings.');
            at(2800); at(3000);
            expect(line()).toBe('38 bookings are canceled.');
            fireEvent(document, new Event('visibilitychange'));
            at(90_000);
            expect(line()).toBe('38 bookings are canceled.');
        } finally { ask.mockRestore(); }
    });

    it('takes a device for slow after several late frames in a short time, and not for a slow screen or a hiccup', () => {
        const after = (list: number[]) => { const late = lateness(); return list.some((ms) => late(ms)); };
        const many = (n: number, ms: number) => Array.from({ length: n }, () => ms);
        expect(after(many(2000, 34))).toBe(false);
        expect(after(many(40, 0).flatMap(() => [...many(120, 17), 90]))).toBe(false);
        expect(after(many(6, 80))).toBe(true);
        expect(after(many(20, 0).flatMap(() => [30, 70]))).toBe(true);
    });

    it('says once that each figure is one booking', async () => {
        calm();
        await open('/');
        expect(screen.getByText(/^Each figure is one real booking, for one room\./)).toBeInTheDocument();
    });

    it('closes the twin and then the booking on Back, and stays on the page', async () => {
        calm();
        await open('/');
        const house = screen.getByRole('group', { name: /^The hotel/ });
        const roof = screen.getByRole('slider', { name: 'Rooms sold' });
        await waitFor(() => expect(roof).toHaveAttribute('aria-valuenow', '159'));
        await act(async () => { await loadNights(); });
        fireEvent.keyDown(house, { key: 'Enter' });
        await screen.findByRole('dialog', { name: 'One booking' });
        fireEvent.click(screen.getByRole('button', { name: /^Same risk/ }));
        await screen.findByRole('dialog', { name: 'Two bookings with the same risk' });
        act(() => window.history.back());
        await screen.findByRole('dialog', { name: 'One booking' });
        act(() => window.history.back());
        await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
        expect(window.location.pathname).toBe('/');
        expect(roof).toHaveAttribute('aria-valuenow', '159');
    });

    it('works without the model, and with an address that leads nowhere', async () => {
        calm();
        file.broken = true;
        await open('/?booking=9-62');
        expect(await screen.findByText('The model gave them a 30 in 100 chance of canceling.')).toBeInTheDocument();
        expect(screen.queryByRole('slider', { name: 'Try another date' })).not.toBeInTheDocument();
        cleanup();
        await open('/?booking=77-9999');
        await waitFor(() => expect(screen.getByRole('slider', { name: 'Rooms sold' })).toHaveAttribute('aria-valuenow', '159'));
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('answers for another house', async () => {
        await open('/');
        const rooms = screen.getByRole('slider', { name: 'Rooms' });
        await waitFor(() => { fireEvent.keyDown(rooms, { key: 'ArrowLeft' }); expect(rooms).toHaveAttribute('aria-valuenow', '40'); });
        const small = advise(houses[40], 40, 0.96);
        expect(screen.getByText(`40 rooms, 96% full on average: sell ${small.sell}.`)).toBeInTheDocument();
        expect(screen.getByText(howOften(small.nights, TRIES))).toBeInTheDocument();
    });
});
