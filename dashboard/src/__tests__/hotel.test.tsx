import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { StrictMode } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import App from '../App';
import { advise, howOften, LARGEST, SMALLEST } from '../components/hotel/advice';
import averages from '../components/hotel/data/averages.json';
import houses from '../components/hotel/data/houses.json';
import { Film, ROW } from '../components/hotel/film';
import { averageOf, endOf, expectedOf, firstNight, FIRST_NIGHT, guestById, loadNights, modelAverage, modelSells, MOST, ROOMS, settle, SHARE, TARGET, twinOf, USUAL, type Nights } from '../components/hotel/night';
import { aboutGuest, inHundred, whatHappened, whyOf } from '../components/hotel/words';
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
/** Lets the film run in steps of one frame */
const run = (f: Film, until: () => boolean, most = 20_000) => { let t = 0; while (!until()) { f.tick(16); t += 16; if (t > most) throw new Error(`Still "${f.line}" after ${most} ms`); } return t; };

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

    it('shows something new in each of the first five rounds, in at most twelve seconds each, and never stands still for a second', () => {
        const f = start();
        const seen: [number, number, string][] = [];
        for (let n = 0; n < 5; n++) {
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
        expect(seen.map(([index, sold]) => [index, sold])).toEqual([[3, 100], [3, 159], [9, 159], [9, 141], [4, 167]]);
        expect(seen.map(([, , line]) => line)).toEqual([
            '4 in 10 bookings are canceled.',
            '3 rooms dark, nobody outside.',
            '20 guests have no room.',
            '4 outside instead of 20.',
            'It can be wrong. On average it leaves 0.6 outside, not 1.6.',
        ]);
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
            run(f, () => /(no room|dark|outside|outside instead of \d+)\.$/.test(f.line));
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
        run(f, () => f.line.startsWith('The model:') || f.line.includes('instead of'));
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
        run(f, () => f.line === '4 outside instead of 20.');
        f.choose(false);
        expect([f.index, f.sold, f.model]).toEqual([9, 159, false]);
        expect(f.line).toBe('Same night, always 159.');
        run(f, () => f.line === '20 guests have no room.');
    });

    it('stands still while a booking is open, but nobody freezes in the air', () => {
        const f = start();
        run(f, () => f.line === 'So the extra guests get their rooms.');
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
        expect(f.line).toBe('159 sold, 62 never turned up. 3 rooms dark, nobody outside.');
        expect([inBed(f).length, outside(f).length, f.roof, f.dark]).toEqual([97, 0, 0, 1]);
        for (let i = 0; i < 500; i++) f.tick(16);
        expect(f.round).toBe(1);
        f.skip();
        expect([f.line, outside(f).length]).toEqual(['159 sold, 39 never turned up. 20 guests have no room.', 20]);
        f.step(-10);
        f.tick(16);
        expect(f.line).toBe('149 sold: 11 outside.');
        expect(outside(f)).toHaveLength(endOf(all.nights[9], 149).outside);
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
        expect(howOften(averageOf(USUAL).nights)).toBe('Somebody is left outside one night in 3.');
        expect(howOften(0)).toBe('Nobody is ever left outside.');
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
        await waitFor(() => expect(roof).toHaveAttribute('aria-valuetext', '159 sold, 62 never turned up. 3 rooms dark, nobody outside.'));
        fireEvent.keyDown(roof, { key: 'ArrowUp' });
        expect(roof).toHaveAttribute('aria-valuenow', '160');
        fireEvent.keyDown(roof, { key: 'Home' });
        expect(roof).toHaveAttribute('aria-valuenow', '100');
        expect(roof).toHaveAttribute('aria-valuetext', '100 sold: 38 dark.');
        fireEvent.click(screen.getByRole('button', { name: 'Let the model choose' }));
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
        fireEvent.click(within(card).getByRole('button', { name: 'Same risk, but they never came' }));
        expect(await screen.findByRole('dialog', { name: 'Two bookings with the same risk' })).toHaveTextContent('They came.');
        expect(window.location.search).toBe('?booking=9-62&twin');
        fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
        await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
        expect(window.location.search).toBe('');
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
        expect(screen.getByText(howOften(small.nights))).toBeInTheDocument();
    });
});
