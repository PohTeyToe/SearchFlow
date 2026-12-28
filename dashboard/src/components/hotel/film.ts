import {
    averageOf, endOf, expectedOf, firstNight, FIRST_NIGHT, modelAverage, modelSells, MOST, ROOMS, settle, SHARE, USUAL,
    type Ending, type Guest, type Place,
} from './night';

/** How many stand side by side under the roof */
export const ROW = 20;

/** Somebody who is called back halfway starts from there */
export type From = Place | { at: 'between'; a: From; b: Place; share: number };

export interface Actor {
    guest: Guest;
    to: Place;
    from?: From;
    /** When it set off or came to be, and how long it takes */
    since: number;
    takes: number;
    /** When its light went out */
    gone?: number;
    /** How far the model has turned the light down */
    dim: number;
    /** On the bus */
    seat?: number;
}

/** Three nights are picked for the first five rounds. The others follow as they are in the data. */
const REST = Array.from({ length: 30 }, (_, i) => i).filter((i) => ![FIRST_NIGHT, 9, 4].includes(i));

type Kind = 'plain' | 'same' | 'model' | 'mine';
interface Round { kind: Kind; night: number; sold: number; again?: boolean; quick?: boolean; doubt?: boolean }

/** Sets off gently and arrives gently */
export const ease = (p: number) => (p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2);
const same = (a: Place, b: Place) => a.at === b.at && (a.at === 'room' ? a.room === (b as typeof a).room : a.at === 'street' ? a.spot === (b as typeof a).spot : a.at === 'stack' ? a.slot === (b as typeof a).slot : true);

const guests = (n: number) => `${n} guest${n === 1 ? '' : 's'}`;
const rooms = (n: number) => `${n} room${n === 1 ? '' : 's'}`;
const short = (e: Ending) => (e.outside ? `${e.outside} outside` : e.dark ? `${e.dark} dark` : 'a full house');
export const ending = (e: Ending) => (e.outside ? `${guests(e.outside)} ha${e.outside === 1 ? 's' : 've'} no room.`
    : e.dark ? `${rooms(e.dark)} dark, nobody outside.` : 'Every room full, nobody outside.');

/**
 * The film: what is sold, who comes, where everybody goes. It knows nothing about pixels.
 * `at` is film time and stands still while a booking is open. `now` never stops, so nothing freezes halfway.
 */
export class Film {
    now = 0;
    at = 0;
    actors: (Actor | undefined)[] = [];
    night: Guest[] = firstNight;
    index = FIRST_NIGHT;
    sold = ROOMS;
    /** Sold so far, as the sign on the roof says it */
    shown = ROOMS;
    /** How high the roof is, in guests that fit under it */
    roof = 0;
    held = false;
    paused = false;
    /** Without motion: straight to how each night ends */
    still = false;
    model = false;
    /** What the visitor pulled the roof to */
    mine?: number;
    line = '';
    scan?: { since: number; takes: number };
    bus?: { since: number; takes: number; seats: number; riders: Actor[] };
    /** Since when the dark rooms are being counted */
    counted?: number;
    nights: Guest[][] = [];
    plan: Place[] = [];
    round = -1;
    private sky = { from: 0, to: 0, since: 0, takes: 1 };
    private target = 0;
    private speed = 0;
    private todo: { at: number; run: () => void }[] = [];
    private waiting = false;
    /** The other nights will not come, so the first one goes on alone */
    private alone = false;

    constructor(private changed: () => void = () => {}) {}

    /** 0 is day, 1 is night */
    get dark() {
        const { from, to, since, takes } = this.sky;
        return from + (to - from) * Math.min(1, (this.now - since) / takes);
    }
    get end() { return endOf(this.night, this.sold); }
    /** The round after this one, so that it can be got ready */
    get ahead() { const { night, sold } = this.script(this.round + 1); return { night: this.nights[night] ?? firstNight, sold }; }
    get resting() { return this.todo.length === 0; }

    // ---- the script ----
    /** The first five rounds each show one new thing. Then every other night in the order of the data. */
    private script(n: number): Round {
        const night = (i: number) => this.nights[i] ?? firstNight;
        if (this.mine !== undefined && !this.model) return { kind: 'mine', night: this.next(n), sold: this.mine, quick: true };
        switch (this.alone ? n % 2 : n) {
            case 0: return { kind: 'plain', night: FIRST_NIGHT, sold: ROOMS };
            case 1: return { kind: 'same', night: FIRST_NIGHT, sold: USUAL, again: true };
            case 2: return { kind: 'same', night: 9, sold: USUAL, quick: true };
            case 3: return { kind: 'model', night: 9, sold: modelSells(night(9)), again: true };
            case 4: return { kind: 'model', night: 4, sold: modelSells(night(4)), quick: true, doubt: true };
            default: { const i = REST[(n - 5) % REST.length]; return { kind: 'model', night: i, sold: modelSells(night(i)), quick: true }; }
        }
    }
    private next(n: number) { return this.nights.length ? (this.index + (n ? 1 : 0)) % this.nights.length : FIRST_NIGHT; }

    start(round = 0) { this.play(round); }
    skip() { this.play(this.round + 1); }

    /** All nights have arrived */
    bring(nights: Guest[][]) {
        this.nights = nights;
        if (this.waiting) this.play(this.round);
    }
    /** They could not be loaded */
    giveUp() {
        this.alone = true;
        if (this.waiting) this.play(this.round);
    }

    private play(n: number) {
        this.round = n;
        // Nights that are not here yet are waited for. The first two rounds need none.
        this.waiting = (n > 1 || this.mine !== undefined) && !this.nights.length && !this.alone;
        if (this.waiting) return;
        const round = this.script(n);
        if (round.kind === 'model') this.model = n >= 3;
        this.begin(round);
    }

    private begin(round: Round) {
        const { kind, sold } = round;
        this.index = round.night;
        this.night = this.nights[round.night] ?? firstNight;
        this.sold = sold;
        this.plan = settle(this.night, sold);
        this.todo = [];
        this.bus = undefined;
        this.scan = undefined;
        this.counted = undefined;
        if (this.still) { this.finish(); this.say(this.lastLine(round)); return; }

        const e = this.end;
        const first = kind === 'plain';
        const byModel = kind === 'model';
        if (this.round === 0) this.light(0, 1); else if (this.sky.to) this.light(0, 550);
        this.target = 0;
        this.sign(ROOMS);

        // Everybody who booked is there: a hundred in their rooms
        this.actors.length = Math.min(this.actors.length, ROOMS);
        for (let i = 0; i < ROOMS; i++) {
            if (first) this.appear(i);
            else this.in((i % 10) * 30 + Math.floor(i / 10) * 12, () => this.appear(i));
        }
        let t = first ? 900 : 420;
        this.say(first ? '100 rooms, 100 sold.' : !round.quick ? 'So the hotel sells more.' : round.again ? `Same night, always ${sold}.` : 'Another night.');
        if (byModel) {
            this.say(round.again ? 'Same night. The model checks every booking.' : 'Another night. The model checks every booking.');
            const takes = round.quick ? 900 : 1500;
            this.in(t, () => { this.scan = { since: this.now, takes }; });
            for (let i = 0; i < ROOMS; i++) this.in(t + ((i % 10) + 0.5) / 10 * takes, () => { const a = this.actors[i]; if (a) a.dim = a.guest.risk; });
            t += takes + 100;
        }
        const extra = sold - ROOMS;
        if (extra) {
            const takes = byModel ? 1200 : round.quick ? 1000 : 2100;
            const said = (n: number) => (byModel ? `${n} sold, ${Math.round(expectedOf(this.night, n))} likely to come.`
                : kind === 'mine' || round.quick ? `${round.again ? 'Same' : 'Another'} night, ${n} sold.` : `Sell ${n} and about ${Math.round(n * SHARE)} come.`);
            this.in(t, () => { this.scan = undefined; });
            for (let i = ROOMS; i < sold; i++) this.in(t + ((i - ROOMS) / extra) * takes, () => { this.appear(i, byModel ? this.night[i].risk : 0); this.sign(i + 1); this.target = Math.ceil((i + 1 - ROOMS) / ROW) * ROW; this.say(said(i + 1)); });
            t += takes + (round.quick ? 450 : 800);
        }

        // Evening. Some never come.
        const never = this.plan.flatMap((p, i) => (p.at === 'nowhere' ? [i] : [])).sort((a, b) => (a * 7919) % 211 - (b * 7919) % 211);
        const cancel = first ? 1600 : 1000;
        this.in(t - 150, () => this.light(1, first ? 2400 : 2000));
        this.in(t, () => { this.say(`${never.length} never turn up.`); });
        never.forEach((i, k) => this.in(t + (k / never.length) * cancel, () => this.away(i)));
        t += cancel + 150;

        if (extra) {
            // The ones under the roof close ranks, then row by row they take the rooms that stayed empty
            const here = this.plan.flatMap((p, i) => (i >= ROOMS && p.at !== 'nowhere' ? [i] : []));
            this.in(t, () => {
                for (const a of this.actors) if (a) a.dim = 0;
                here.forEach((i, k) => this.go(i, { at: 'stack', slot: k }, 260));
                this.target = Math.ceil(here.length / ROW) * ROW;
            });
            t += 330;
            const inside = here.filter((i) => this.plan[i].at === 'room');
            if (inside.length) this.in(t, () => this.say(round.quick || byModel ? 'The extra guests take the empty rooms.' : 'So the extra guests get their rooms.'));
            const gap = Math.min(80, (round.quick ? 1500 : 2100) / here.length);
            here.forEach((i, k) => {
                const out = this.plan[i].at === 'street';
                if (out && (k === 0 || this.plan[here[k - 1]].at !== 'street')) { t += 380; this.in(t + k * gap - 60, () => this.say('Now the house is full.')); }
                this.in(t + k * gap, () => this.go(i, this.plan[i], out ? 820 : 620));
                // A whole row has gone, so everybody above comes down one, and the roof with them
                if ((k + 1) % ROW === 0) this.in(t + k * gap + 90, () => this.lower(here, k + 1));
            });
            t += here.length * gap;
            this.in(t + 60, () => { this.target = 0; });
            t += e.outside ? 700 : 420;
        }

        this.in(t, () => { if (e.dark) this.counted = this.now; this.say(first ? `${rooms(e.dark)} stay dark.` : this.lastLine(round)); });
        t += first ? 1300 : round.quick ? 1250 : 1400;
        const more = this.moral(round);
        if (more) { this.in(t, () => this.say(more)); t += first ? 1200 : 1800; }
        this.leave(more ? t - 2350 : t - 500, t);
    }

    /** What the round showed */
    private lastLine({ kind, again }: Round): string {
        const e = this.end;
        if (this.still && kind !== 'model') return `${this.sold} sold, ${e.never} never turned up. ${ending(e)}`;
        if (kind !== 'model') return ending(e);
        const other = this.mine ?? USUAL;
        const o = endOf(this.night, other);
        if (again && e.outside && o.outside) return `${e.outside} outside instead of ${o.outside}.`;
        return `The model: ${short(e)}. Always ${other}: ${short(o)}.`;
    }
    /** The sentence worth knowing */
    private moral({ kind, doubt }: Round): string | undefined {
        if (kind === 'plain') return '4 in 10 bookings are canceled.';
        if (doubt) return `It can be wrong. On average it leaves ${modelAverage.outside.toFixed(1)} outside, not ${averageOf(USUAL).outside.toFixed(1)}.`;
        if (kind === 'mine') return `Always ${this.sold}: ${averageOf(this.sold).outside.toFixed(1)} outside on an average night.`;
    }

    /** A bus for whoever is outside. `bus` and `done` are times from now. */
    private leave(bus: number, done: number) {
        const n = this.plan.filter((p) => p.at === 'street').length;
        let end = done;
        if (n) {
            const takes = 2300;
            this.in(bus, () => { this.bus = { since: this.at, takes, seats: Math.min(20, Math.max(4, n)), riders: [] }; });
            end = Math.max(done, bus + takes - 300);
        }
        // Morning comes while the last sentence still stands there
        this.in(end - 420, () => this.light(0, 900));
        this.in(end, () => this.play(this.round + 1));
    }

    // ---- the hand ----
    /** The roof is where the finger is, and how high it is, is how many are sold */
    pull(height: number) {
        const roof = Math.min(MOST - ROOMS, Math.max(0, height));
        const n = ROOMS + Math.round(roof);
        if (!this.held || n !== this.sold) this.sell(n);
        this.held = true;
        this.roof = this.target = roof;
        this.speed = 0;
    }
    letGo() {
        if (!this.held) return;
        this.held = false;
        this.target = 0;
        this.afterHand(1800);
    }
    /** One more or one less, without lifting anything */
    step(by: number) {
        this.sell(Math.min(MOST, Math.max(ROOMS, (this.mine ?? this.sold) + by)));
        this.target = this.still ? 0 : this.sold - ROOMS;
        this.in(1200, () => { this.target = 0; });
        this.afterHand(3200);
    }
    private afterHand(ms: number) {
        if (this.still) return;
        this.in(ms, () => { this.say(this.moral({ kind: 'mine', night: this.index, sold: this.sold })!); });
        this.leave(ms + 1500, ms + 2200);
    }

    private sell(n: number) {
        this.model = false;
        this.mine = n;
        this.todo = [];
        this.bus = undefined;
        this.scan = undefined;
        this.counted = undefined;
        this.sold = n;
        this.plan = settle(this.night, n);
        if (this.sky.to !== 1) this.light(1, 500);
        this.actors.length = Math.min(this.actors.length, n);
        this.plan.forEach((to, i) => {
            if (!this.actors[i]) this.appear(i);
            const a = this.actors[i]!;
            a.dim = 0;
            a.seat = undefined;
            if (to.at === 'nowhere') { if (a.gone === undefined) this.away(i); return; }
            if (a.gone !== undefined) this.appear(i);
            const b = this.actors[i]!;
            if (!same(b.to, to)) this.go(i, to, 420);
        });
        this.sign(n);
        this.say(`${n} sold: ${short(this.end)}.`);
    }

    /** The same night again, sold by the model or not */
    choose(model: boolean) {
        this.held = false;
        this.model = model;
        if (this.waiting) { this.waiting = false; this.index = FIRST_NIGHT; }
        const mine = this.mine ?? USUAL;
        this.begin(model ? { kind: 'model', night: this.index, sold: modelSells(this.night), again: true } : { kind: 'same', night: this.index, sold: mine, quick: true, again: true });
        // The five opening rounds have made their point once somebody has taken over
        this.round = Math.max(this.round, 4);
        if (!model) this.mine = mine;
    }

    /** Straight to the end of a night, for a booking that is opened from its address and for less motion */
    finish() {
        this.todo = [];
        this.light(1, 1);
        this.now += 1;
        this.roof = this.target = 0;
        this.actors = this.plan.map((to, i): Actor => ({ guest: this.night[i], to: to.at === 'nowhere' ? (i < ROOMS ? { at: 'room', room: i } : { at: 'nowhere' }) : to, since: 0, takes: 0, dim: 0, gone: to.at === 'nowhere' ? -1e5 : undefined }));
        this.counted = -1e5;
        this.sign(this.sold);
    }
    /** Opens on this night, at its end */
    show(night: number) {
        this.round = Math.max(this.round, 4);
        this.index = night;
        this.night = this.nights[night];
        this.sold = this.mine ?? USUAL;
        this.plan = settle(this.night, this.sold);
        this.finish();
        this.say(ending(this.end));
        if (!this.still) this.leave(2200, 3000);
    }

    // ---- moving ----
    private in(ms: number, run: () => void) { this.todo.push({ at: this.at + ms, run }); }
    private light(to: number, takes: number) { this.sky = { from: this.dark, to, since: this.now, takes }; }
    private say(line: string) { if (line !== this.line) { this.line = line; this.changed(); } }
    private sign(n: number) { this.shown = n; }
    private appear(i: number, dim = 0) {
        const to: Place = i < ROOMS ? { at: 'room', room: i } : { at: 'stack', slot: i - ROOMS };
        this.actors[i] = { guest: this.night[i], to, since: this.now, takes: 0, dim };
    }
    private away(i: number) { const a = this.actors[i]; if (a) a.gone = this.now; }
    private go(i: number, to: Place, takes: number) {
        const a = this.actors[i];
        if (!a) return;
        const share = a.takes ? Math.min(1, (this.now - a.since) / a.takes) : 1;
        const from: From = a.from && share < 1 ? { at: 'between', a: a.from, b: a.to, share: ease(share) } : a.to;
        this.actors[i] = { ...a, from, to, since: this.now, takes: this.still ? 0 : takes };
    }
    private lower(here: number[], left: number) {
        for (let k = left; k < here.length; k++) {
            const a = this.actors[here[k]];
            if (a?.to.at === 'stack') this.go(here[k], { at: 'stack', slot: k - left }, 200);
        }
        this.target = Math.ceil((here.length - left) / ROW) * ROW;
    }

    tick(ms: number) {
        this.now += ms;
        if (!this.paused) this.at += ms;
        // What is due runs in its order, and may add to the list
        for (;;) {
            let first = -1;
            this.todo.forEach((e, i) => { if (e.at <= this.at && (first < 0 || e.at < this.todo[first].at)) first = i; });
            if (first < 0) break;
            this.todo.splice(first, 1)[0].run();
        }
        if (this.held) return;
        // The roof has weight: pushed up quickly, and it lands with one small bounce
        const s = ms / 1000;
        if (this.still) { this.roof = this.target; return; }
        this.speed += ((this.target - this.roof) * 260 - this.speed * 25) * s;
        this.roof += this.speed * s;
        if (this.roof < 0) { this.roof = 0; this.speed = Math.abs(this.speed) > 30 ? -this.speed * 0.25 : 0; }
    }
}
