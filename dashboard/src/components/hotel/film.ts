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

/** Four nights are picked for the first six rounds. The others follow as they are in the data. */
const REST = Array.from({ length: 30 }, (_, i) => i).filter((i) => ![FIRST_NIGHT, 9, 4, 8].includes(i));

type Kind = 'plain' | 'same' | 'model' | 'mine';
interface Round { kind: Kind; night: number; sold: number; again?: boolean; quick?: boolean; doubt?: boolean; pace?: number }

/** Sets off gently and arrives gently */
export const ease = (p: number) => (p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2);
const same = (a: Place, b: Place) => a.at === b.at && (a.at === 'room' ? a.room === (b as typeof a).room : a.at === 'street' ? a.spot === (b as typeof a).spot : a.at === 'stack' ? a.slot === (b as typeof a).slot : true);

/** How long the way into a room takes, and the way outside */
const INSIDE = 620;
const OUTSIDE = 820;
const LONG_AGO = 1e5;
/** A slow frame. Whoever sets off in it arrives that much later. */
const FRAME = 50;

/** One figure is one booking and needs one room, however many people it is for */
const bookings = (n: number) => `${n} booking${n === 1 ? '' : 's'}`;
const rooms = (n: number) => `${n} room${n === 1 ? '' : 's'}`;
const short = (e: Ending) => (e.outside ? `${bookings(e.outside)} outside` : e.dark ? `${rooms(e.dark)} dark` : 'every room full');
export const ending = (e: Ending) => (e.outside ? `${bookings(e.outside)} ha${e.outside === 1 ? 's' : 've'} no room.`
    : e.dark ? `${rooms(e.dark)} dark, nobody outside.` : 'Every room full, nobody outside.');

/** The model's night beside the same one with the same number as always */
export function compared(e: Ending, o: Ending, sold: number): string {
    const now = e.outside ? `${bookings(e.outside)} outside` : e.dark ? `${rooms(e.dark)} dark` : 'Every room full';
    if (e.outside === o.outside && e.dark === o.dark) return `${now}, the same as with ${sold} sold.`;
    if (e.outside && o.outside) return `${now} instead of ${o.outside}.`;
    if (e.dark && o.dark) return `${now} instead of ${o.dark}.`;
    const would = o.outside ? `left ${bookings(o.outside)} outside` : o.dark ? `left ${rooms(o.dark)} dark` : 'filled every room';
    return `${now}. Selling ${sold} would have ${would}.`;
}

/** How a night ends. Everything that is seen then follows from these: the windows, whoever is outside and the sentence. */
export interface Picture {
    night: number;
    sold: number;
    /** Sold by the model, and this is the number it is compared with */
    beside?: number;
}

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
    /** The model sells, and this is the number it is compared with */
    private beside?: number;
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
    get model() { return this.beside !== undefined; }
    /** How this night ends, whatever is still on its way */
    get picture(): Picture { return { night: this.index, sold: this.sold, beside: this.beside }; }
    /** The same for the number on the sign at this moment. The model is only done when all are sold. */
    get moment(): Picture { return { night: this.index, sold: this.shown, beside: this.shown === this.sold ? this.beside : undefined }; }
    get resting() { return this.todo.length === 0; }

    // ---- the script ----
    /** The first six rounds each show one new thing, and whatever has been seen before goes faster. Then every other night in the order of the data. */
    private script(n: number): Round {
        const night = (i: number) => this.nights[i] ?? firstNight;
        if (this.mine !== undefined && !this.model) return { kind: 'mine', night: this.next(n), sold: this.mine, quick: true, pace: 0.65 };
        switch (this.alone ? n % 2 : n) {
            case 0: return { kind: 'plain', night: FIRST_NIGHT, sold: ROOMS };
            case 1: return { kind: 'same', night: FIRST_NIGHT, sold: USUAL, again: true };
            case 2: return { kind: 'same', night: 9, sold: USUAL, quick: true, pace: 0.72 };
            case 3: return { kind: 'model', night: 9, sold: modelSells(night(9)), again: true, pace: 0.72 };
            case 4: return { kind: 'model', night: 4, sold: modelSells(night(4)), quick: true, doubt: true, pace: 0.65 };
            case 5: return { kind: 'model', night: 8, sold: modelSells(night(8)), quick: true, pace: 0.65 };
            default: { const i = REST[(n - 6) % REST.length]; return { kind: 'model', night: i, sold: modelSells(night(i)), quick: true, pace: 0.6 }; }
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
        this.begin(round);
    }

    private begin(round: Round) {
        const { kind, sold } = round;
        this.index = round.night;
        this.night = this.nights[round.night] ?? firstNight;
        this.sold = sold;
        this.beside = kind === 'model' ? this.mine ?? USUAL : undefined;
        if (this.still) { this.put(this.picture); return; }
        this.plan = settle(this.night, sold);
        this.clear();

        const e = this.end;
        const first = kind === 'plain';
        const byModel = kind === 'model';
        const pace = round.pace ?? 1;
        if (this.round === 0) this.light(0, 1); else if (this.sky.to) this.light(0, 550);
        this.target = 0;
        this.sign(ROOMS);

        // Everybody who booked is there: a hundred in their rooms. Nobody stays from another night.
        this.actors.length = Math.min(this.actors.length, ROOMS);
        if (this.actors.some((a) => a && a.guest.night !== this.index)) this.actors = [];
        // The sentence that says why the hotel sells more has to be read before the counting starts. Meanwhile the house fills again.
        const reads = !first && !byModel && !round.quick;
        for (let i = 0; i < ROOMS; i++) {
            if (first) this.appear(i);
            else this.in(((i % 10) * 30 + Math.floor(i / 10) * 12) * (reads ? 2.5 : 1), () => this.appear(i));
        }
        let t = first ? 1800 : reads ? 1400 : 420;
        this.say(first ? '100 rooms, 100 bookings.' : !round.quick ? 'So the hotel sells more.' : round.again ? `Same night, always ${sold}.` : 'Another night.');
        if (byModel) {
            this.say(`${round.again ? 'Same' : 'Another'} night. The model guesses who will cancel.`);
            const takes = round.quick ? 1150 : 1500;
            this.in(t, () => { this.scan = { since: this.now, takes }; });
            for (let i = 0; i < ROOMS; i++) this.in(t + ((i % 10) + 0.5) / 10 * takes, () => { const a = this.actors[i]; if (a) a.dim = a.guest.risk; });
            t += takes + 100;
        }
        const extra = sold - ROOMS;
        if (extra) {
            const takes = (byModel ? 1500 : round.quick ? 1000 : 1700) * pace;
            const said = (n: number) => (byModel ? `${n} sold, ${Math.round(expectedOf(this.night, n))} likely to come.`
                : kind === 'mine' || round.quick ? `${round.again ? 'Same' : 'Another'} night, ${n} sold.` : `Sell ${n} and about ${Math.round(n * SHARE)} come.`);
            this.in(t, () => { this.scan = undefined; });
            for (let i = ROOMS; i < sold; i++) this.in(t + ((i - ROOMS) / extra) * takes, () => { this.appear(i, byModel ? this.night[i].risk : 0); this.sign(i + 1); this.target = Math.ceil((i + 1 - ROOMS) / ROW) * ROW; this.say(said(i + 1)); });
            t += takes + (byModel ? 500 : round.quick ? 350 : 650);
        }

        // Evening. Some never come.
        const never = this.plan.flatMap((p, i) => (p.at === 'nowhere' ? [i] : [])).sort((a, b) => (a * 7919) % 211 - (b * 7919) % 211);
        const cancel = first ? 1600 : 1000 * pace;
        // The first evening falls slowly, from while there is still time to read
        this.in(first ? t - 1000 : t - 150, () => this.light(1, first ? 3400 : 1900 * pace));
        this.in(t, () => { this.say(`${bookings(never.length)} ${never.length === 1 ? 'is' : 'are'} canceled.`); });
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
            if (inside.length) this.in(t, () => this.say(round.quick || byModel ? 'Extra bookings fill the empty rooms.' : 'So the extra bookings get their rooms.'));
            const gap = Math.min(80, 2000 / here.length) * pace;
            here.forEach((i, k) => {
                const out = this.plan[i].at === 'street';
                // Full is when the last one is in. Only then do the others go outside.
                if (out && (k === 0 || this.plan[here[k - 1]].at !== 'street')) { t += k ? INSIDE - gap + FRAME + 60 : 300; this.in(t + k * gap - 60, () => this.say('The house is full.')); }
                this.in(t + k * gap, () => this.go(i, this.plan[i], out ? OUTSIDE : INSIDE));
                // A whole row has gone, so everybody above comes down one, and the roof with them
                if ((k + 1) % ROW === 0) this.in(t + k * gap + 90, () => this.lower(here, k + 1));
            });
            t += here.length * gap;
            this.in(t + 60, () => { this.target = 0; });
            t += (e.outside ? OUTSIDE : INSIDE) + FRAME - gap;
        }

        this.in(t, () => { if (e.dark) this.counted = this.now; this.say(this.sentence()); });
        const said = t;
        t += first ? 1150 : round.doubt ? 2200 : round.quick ? 1500 : 1700;
        const more = this.moral(round);
        if (more) { this.in(t, () => this.say(more)); t += first ? 1600 : round.doubt ? 2620 : 2300; }
        this.leave(said + 750, t, more ? 1400 : 420);
    }

    /** What this night showed. It follows from the picture alone, so it is the same however one gets there. */
    private sentence(): string {
        const e = this.end;
        if (this.beside !== undefined) return compared(e, endOf(this.night, this.beside), this.beside);
        if (this.still) return `${this.sold} sold, ${e.never} canceled. ${ending(e)}`;
        return this.sold === ROOMS && e.dark > 1 ? `${rooms(e.dark)} stay dark.` : ending(e);
    }
    /** The sentence worth knowing */
    private moral({ kind, doubt }: Round): string | undefined {
        if (kind === 'plain') return '4 in 10 bookings are canceled.';
        if (doubt) return `It can be wrong. Over 10 nights: about ${Math.round(modelAverage.outside * 10)} bookings outside, not ${Math.round(averageOf(USUAL).outside * 10)}.`;
        if (kind === 'mine') return `Always ${this.sold}: ${averageOf(this.sold).outside.toFixed(1)} bookings outside on an average night.`;
    }

    /** A bus for whoever is outside. `bus` and `done` are times from now, `dawn` is how long before the end it gets light. */
    private leave(bus: number, done: number, dawn = 420) {
        const n = this.plan.filter((p) => p.at === 'street').length;
        let end = done;
        if (n) {
            const takes = 2300;
            this.in(bus, () => { this.bus = { since: this.at, takes, seats: Math.min(20, Math.max(4, n)), riders: [] }; });
            end = Math.max(done, bus + takes - 300);
        }
        // Morning comes while the last sentence still stands there
        this.in(end - dawn, () => this.light(0, dawn + 480));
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
        this.say(this.sentence());
        this.afterHand(1800);
    }
    /** One more or one less, without lifting anything */
    step(by: number) {
        const n = Math.min(MOST, Math.max(ROOMS, this.shown + by));
        this.mine = n;
        if (this.still) { this.put({ night: this.index, sold: n }); return; }
        this.sell(n);
        this.say(this.sentence());
        this.target = this.sold - ROOMS;
        this.in(1200, () => { this.target = 0; });
        this.afterHand(3200);
    }
    private afterHand(ms: number) {
        if (this.still) return;
        this.in(ms, () => { this.say(this.moral({ kind: 'mine', night: this.index, sold: this.sold })!); });
        this.leave(ms + 1500, ms + 2200);
    }

    private sell(n: number) {
        this.beside = undefined;
        this.mine = n;
        this.clear();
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
        if (this.waiting) { this.waiting = false; this.index = FIRST_NIGHT; }
        const mine = this.mine ?? USUAL;
        this.begin(model ? { kind: 'model', night: this.index, sold: modelSells(this.night), again: true } : { kind: 'same', night: this.index, sold: mine, quick: true, again: true });
        // The opening rounds have made their point once somebody has taken over
        this.round = Math.max(this.round, 5);
        if (!model) this.mine = mine;
    }

    // ---- the settled picture ----
    /** Whatever was going on is over */
    private clear() {
        this.todo = [];
        this.bus = undefined;
        this.scan = undefined;
        this.counted = undefined;
    }
    /**
     * Puts up how a night ends, at once and from nothing, so that nobody is left from what was played before. The only
     * way to a picture that is not played: from an address, after Back and Forward, in another size and without motion.
     */
    private put({ night, sold, beside }: Picture) {
        this.clear();
        this.held = false;
        this.roof = this.target = this.speed = 0;
        this.sky = { from: 1, to: 1, since: this.now, takes: 1 };
        this.index = night;
        this.night = this.nights[night] ?? firstNight;
        this.sold = Math.min(MOST, Math.max(ROOMS, sold));
        // The model sells one number and no other
        this.beside = beside !== undefined && this.sold === modelSells(this.night) ? Math.min(MOST, Math.max(ROOMS, beside)) : undefined;
        this.plan = settle(this.night, this.sold);
        this.actors = this.plan.map((to, i): Actor => ({
            guest: this.night[i], since: this.now, takes: 0, dim: 0,
            to: to.at === 'nowhere' && i < ROOMS ? { at: 'room', room: i } : to,
            gone: to.at === 'nowhere' ? -LONG_AGO : undefined,
        }));
        this.counted = -LONG_AGO;
        this.sign(this.sold);
        this.say(this.sentence());
        // The film goes on from there
        if (!this.still && !this.waiting) this.leave(2200, 3000);
    }
    /** A picture from an address. The opening rounds are not needed any more. */
    show(picture: Picture) {
        this.round = Math.max(this.round, 5);
        this.waiting = false;
        if (picture.beside !== undefined && picture.beside !== USUAL) this.mine = picture.beside;
        this.put(picture);
    }
    /** Whatever is under way comes to its end at once. Beside an open booking it is the picture of its address. */
    settle() { if (this.round >= 0) this.put(this.paused ? this.moment : this.picture); }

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
