import { clamp } from '../../utils';
import { Cast } from './cast';
import { ease, ROW, type Actor, type Film, type From } from './film';
import { MOST, ROOMS, type Guest } from './night';
import { C, coach, INK, LIT, number, PALE, person, roof, roofMargin, scenery, sheet, walls, windowIn, type House, type Pen } from './sprites';

export interface Rect { x: number; y: number; w: number; h: number }
const mid = (a: Rect, b: Rect, p: number): Rect => ({ x: a.x + (b.x - a.x) * p, y: a.y + (b.y - a.y) * p, w: a.w + (b.w - a.w) * p, h: a.h + (b.h - a.h) * p });
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
/** Day, evening, sunset, night */
const between = (stops: number[][], p: number) => {
    const at = p * (stops.length - 1), i = Math.min(stops.length - 2, Math.floor(at)), q = at - i;
    return `rgb(${stops[i].map((v, k) => Math.round(v + (stops[i + 1][k] - v) * q))})`;
};
const SKY = ['#1f7f98', '#5b5da6', '#b8475f', '#1c2454'].map(rgb);
const SEA = ['#12647a', '#3f3f80', '#743058', '#141b42'].map(rgb);
const CLOUD = ['#4d9fb3', '#8280c0', '#cf6b72', '#2b3468'].map(rgb);

export interface Eye { hover: number; focus: number; open: number }

export class Painter {
    readonly pen: Pen;
    W = 0;
    H = 0;
    S = 1;
    unit = 1;
    house!: House;
    left = 0;
    top = 0;
    ground = 0;
    pave = 0;
    horizon = 0;
    stackH = 0;
    roofH = 0;
    private gripH = 0;
    private size = 0;
    private wide = true;
    private art!: Record<'walls' | 'roof' | 'land', [HTMLCanvasElement, HTMLCanvasElement]>;
    private cast!: Cast;
    private shadow!: HTMLCanvasElement;
    /** Who is drawn already: this round, the next, and everybody the roof could be pulled up for */
    private ready: string[] = [];
    private ride?: { key: object; art: HTMLCanvasElement; w: number; h: number; decks: number; per: number };

    constructor(private canvas: HTMLCanvasElement) {
        const pen = canvas.getContext('2d', { alpha: false });
        if (!pen) throw new Error('No canvas');
        this.pen = pen;
    }

    /** Text stands beside the hotel, or above it on a narrow screen. Returns where it may go. */
    layout(W: number, H: number, ratio: number) {
        this.W = W; this.H = H; this.S = Math.min(ratio || 1, 2);
        this.canvas.width = Math.round(W * this.S); this.canvas.height = Math.round(H * this.S);
        const wide = this.wide = W >= 700 && W > H * 0.95;
        const u = this.unit = wide ? clamp(H / 900, 0.5, 1.2) : clamp(H / 1000, 0.62, 1);
        const road = wide ? 50 * u : 106, ground = wide ? 76 * u : 52 * u, head = wide ? 14 * u : 176;
        this.pave = wide ? 62 * u : 50 * u;
        this.roofH = wide ? 92 * u : 58 * u;
        this.gripH = wide ? 44 * u : 32 * u;
        const flex = H - road - this.pave - ground - this.roofH - this.gripH - head, share = 0.96;
        const rowH = clamp(flex / (10 + 4 * share), 13, 60);
        this.stackH = rowH * share;
        const w = Math.min(wide ? W * 0.41 : W - 40, rowH * (wide ? 15 : 16));
        const winH = rowH * (wide ? 0.66 : 0.68), winW = Math.min(w / 10 * (wide ? 0.52 : 0.66), winH * 1.15);
        this.house = { w, cols: 10, rows: 10, rowH, ground, winW, winH, wide };
        this.ground = H - road - this.pave;
        this.top = this.ground - ground - 10 * rowH;
        this.left = wide ? W - w - Math.max(roofMargin(w) + 16, W * 0.1) : (W - w) / 2;
        this.horizon = wide ? H * 0.69 : this.ground - ground * 1.5;
        this.size = this.house.w / ROW;
        const m = roofMargin(w), y = { horizon: this.horizon, ground: this.ground, pave: this.pave };
        const both = (make: (t: 0 | 1) => HTMLCanvasElement): [HTMLCanvasElement, HTMLCanvasElement] => [make(0), make(1)];
        this.art = {
            walls: both((t) => walls(this.house, this.S, t, m)),
            roof: both((t) => roof(w, this.roofH, this.S, t)),
            land: both((t) => scenery(W, H, y, this.left, this.left + w, u, this.S, t, wide)),
        };
        this.cast = new Cast({ winW, winH, stackW: this.size, stackH: this.stackH, tall: this.tall() }, this.S, MOST);
        this.shadow = this.nobody();
        this.ready = [];
        this.ride = undefined;
        return { wide, text: this.left - 34, road };
    }

    // ---- where things are ----
    roofAt(film: Film) { return this.top - (film.roof / ROW) * this.stackH; }
    /** One finger's width up is this many more sold */
    perPixel() { return ROW / this.stackH; }
    /** Everything on the roof that can be held: the roof itself, the number and the grip */
    grip(film: Film): Rect {
        const m = roofMargin(this.house.w), y = this.roofAt(film) - this.roofH - this.gripH;
        return { x: this.left - m, y, w: this.house.w + 2 * m, h: this.roofH + this.gripH };
    }
    window(i: number): Rect {
        const [x, y] = windowIn(this.house, i);
        return { x: this.left + x, y: this.top + y, w: this.house.winW, h: this.house.winH };
    }
    private stack(slot: number): Rect {
        return { x: this.left + (slot % ROW) * this.size, y: this.top - (Math.floor(slot / ROW) + 1) * this.stackH, w: this.size, h: this.stackH };
    }
    private tall() { return this.wide ? 66 * this.unit : 50 * this.unit; }
    /** Outwards from the door, in up to three rows. (x, y) is between the feet. */
    private street(spot: number) {
        const gap = this.tall() * 0.78, door = this.left + this.house.w / 2, first = this.house.w * 0.13 + gap * 0.3;
        const right = Math.max(1, Math.floor((this.W - door - first - gap * 0.4) / gap)), left = Math.min(this.wide ? 14 : right, Math.max(1, Math.floor((door - first - gap * 0.4) / gap)));
        const per = right + left, row = Math.floor(spot / per), i = spot % per, pairs = Math.min(right, left);
        const onRight = i < 2 * pairs ? i % 2 === 1 : right > left, k = i < 2 * pairs ? i >> 1 : i - pairs;
        return { x: door + (onRight ? 1 : -1) * (first + (k + (row % 2) * 0.5) * gap), y: this.ground + this.pave * (0.36 + 0.26 * (row % 3)) };
    }
    private rect(p: From): Rect {
        if (p.at === 'between') return mid(this.rect(p.a), this.rect(p.b), p.share);
        if (p.at === 'room') return this.window(p.room);
        if (p.at === 'stack') return this.stack(p.slot);
        if (p.at === 'street') { const { x, y } = this.street(p.spot), { winW, winH } = this.house; return { x: x - winW / 2, y: y - winH, w: winW, h: winH }; }
        return { x: -999, y: -999, w: 1, h: 1 };
    }
    private share(film: Film, a: Actor) { return a.takes ? clamp((film.now - a.since) / a.takes, 0, 1) : 1; }
    where(film: Film, a: Actor): Rect {
        const p = this.share(film, a);
        return a.from && p < 1 ? mid(this.rect(a.from), this.rect(a.to), ease(p)) : this.rect(a.to);
    }
    /** Where a booking is, or where it would have been */
    around(film: Film, i: number): Rect {
        const a = film.actors[i];
        return a && a.gone === undefined ? this.where(film, a) : this.window(i % ROOMS);
    }
    /** Which booking is under this point, or −1. A dark room still belongs to whoever booked it. */
    hit(film: Film, x: number, y: number): number {
        const flying = 6;
        for (let i = film.actors.length - 1; i >= 0; i--) {
            const a = film.actors[i];
            if (!a || a.gone !== undefined || a.seat !== undefined) continue;
            const there = this.share(film, a) === 1;
            if (a.to.at === 'street' && there) {
                const s = this.street(a.to.spot), t = this.tall();
                if (Math.abs(x - s.x) < t * 0.4 && y > s.y - t * 1.05 && y < s.y + 6) return i;
            } else if (a.to.at === 'stack' || !there) {
                const r = this.where(film, a), e = there ? 0 : flying;
                if (x > r.x - e && x < r.x + r.w + e && y > r.y - e && y < r.y + r.h + e) return i;
            }
        }
        // A window counts as large as its piece of wall, so that a finger finds it
        const { w, cols, rows, rowH } = this.house, col = Math.floor((x - this.left) / (w / cols)), row = rows - 1 - Math.floor((y - this.top) / rowH);
        if (col < 0 || col >= cols || row < 0 || row >= rows) return -1;
        const room = row * cols + col;
        const who = film.actors.findIndex((a) => a && a.gone === undefined && a.to.at === 'room' && a.to.room === room);
        return who < 0 ? room : who;
    }

    // ---- guests, drawn ahead ----
    /** Stands in for everybody who was sold a room that does not exist */
    private nobody() {
        const [c, g] = sheet(this.size, this.stackH, this.S);
        person(g, 4, this.size / 2, this.stackH, this.stackH * 0.94, 'up');
        g.globalCompositeOperation = 'source-in'; g.fillStyle = PALE; g.fillRect(0, 0, this.size, this.stackH);
        return c;
    }
    /** Draws the guests of this round and the next a few per frame, so that no frame has to do them all */
    warm(film: Film) {
        const next = film.ahead;
        const all: [Guest[], number][] = [[film.night, film.sold], [next.night, next.sold], [film.night, MOST]];
        this.cast.keep(next.night[0].night);
        this.cast.keep(film.night[0].night);
        let left = 3;
        for (const [k, [night, sold]] of all.entries()) {
            const id = `${night[0].id} ${sold}`;
            if (this.ready[k] === id) continue;
            for (let i = 0; i < sold; i++) {
                for (const pose of i < ROOMS ? ['window'] as const : ['window', 'down', 'up', 'street'] as const) {
                    if ((pose !== 'street' || night[i].came) && this.cast.make(night[i], pose) && --left <= 0) return;
                }
            }
            this.ready[k] = id;
        }
    }

    // ---- one picture ----
    paint(film: Film, eye: Eye, idle: boolean) {
        const { pen: g, W, H, unit: u } = this, n = clamp(film.dark, 0, 1), T = idle ? film.now : 0;
        const put = (c: HTMLCanvasElement, x: number, y: number) => g.drawImage(c, x, y, c.width / this.S, c.height / this.S);
        const both = (pair: [HTMLCanvasElement, HTMLCanvasElement], x: number, y: number) => {
            if (n < 1) put(pair[0], x, y);
            if (n > 0) { g.globalAlpha = n; put(pair[1], x, y); g.globalAlpha = 1; }
        };
        g.setTransform(this.S, 0, 0, this.S, 0, 0);
        g.fillStyle = between(SKY, n); g.fillRect(0, 0, W, H);
        this.sky(g, n, T);
        g.fillStyle = between(SEA, n); g.fillRect(0, this.horizon, W, H - this.horizon);
        this.sea(g, n, T);
        both(this.art.land, 0, 0);

        const right = this.left + this.house.w, roofY = this.roofAt(film), m = roofMargin(this.house.w);
        // Whatever holds the roof up while it is held
        if (film.held) {
            g.strokeStyle = PALE; g.lineWidth = 3 * u; g.beginPath();
            for (const x of [this.left + 5 * u, right - 5 * u]) { g.moveTo(x, this.top); g.lineTo(x, roofY); }
            for (let y = this.top - this.stackH; y > roofY; y -= this.stackH) { g.moveTo(this.left, y); g.lineTo(right, y); }
            g.stroke();
            // One place for everybody who was sold a room that does not exist
            g.globalAlpha = 0.34;
            for (let i = 0; i < film.sold - ROOMS; i++) { const r = this.stack(i); if (r.y + r.h > roofY) put(this.shadow, r.x, r.y); }
            g.globalAlpha = 1;
        }
        this.flags(g, roofY - this.roofH, n, T);
        both(this.art.walls, this.left - m, this.top);
        this.guests(film, eye);
        both(this.art.roof, this.left - m, roofY - this.roofH);
        this.sign(film, roofY, T);
        this.moving(film, eye, T);
        this.drive(film);
    }

    private sky(g: Pen, n: number, T: number) {
        const { W, H, unit: u } = this, wide = this.wide, x = wide ? this.left + this.house.w + W * 0.052 : W * 0.84, r = (wide ? 40 : 24) * u;
        if (n > 0.55) { g.globalAlpha = (n - 0.55) / 0.45; g.fillStyle = PALE; for (let i = 0; i < 34; i++) { const s = i % 5 ? 1.5 : 2.6; g.fillRect((i * 397.3) % W, (i * 211.7) % (this.horizon * 0.8), s, s); } g.globalAlpha = 1; }
        if (n < 0.75) { g.fillStyle = '#ffcf5c'; g.beginPath(); g.arc(x, (wide ? H * 0.2 : 212) + (this.horizon + r * 1.4 - (wide ? H * 0.2 : 212)) * Math.min(1, n / 0.7), r, 0, 7); g.fill(); }
        if (n > 0.45) {
            const y = this.horizon + ((wide ? H * 0.17 : 205) - this.horizon) * ease((n - 0.45) / 0.55);
            g.fillStyle = PALE; g.beginPath(); g.arc(x, y, r * 0.8, 0, 7); g.fill();
            g.fillStyle = between(SKY, n); g.beginPath(); g.arc(x - r * 0.36, y - r * 0.16, r * 0.7, 0, 7); g.fill();
        }
        g.fillStyle = between(CLOUD, n);
        for (const [at, y, s] of wide ? [[0.36, 0.085, 1], [0.86, 0.3, 0.7], [0.05, 0.56, 0.8]] : [[0.2, 0.245, 0.5], [0.86, 0.19, 0.4]]) {
            const cx = ((at * W + T * 0.006 * s) % (W + 260)) - 60, cy = y * H, k = 46 * s * (wide ? u : 1);
            g.beginPath(); g.roundRect(cx - 2 * k, cy, 4 * k, k * 0.72, k * 0.36); g.roundRect(cx - 0.9 * k, cy - k * 0.5, 2 * k, k, k * 0.5); g.fill();
        }
    }
    private sea(g: Pen, n: number, T: number) {
        const { W, unit: u, horizon } = this, deep = this.ground - 26 * u - horizon;
        g.fillStyle = between(CLOUD, n);
        for (let i = 0; i < (this.wide ? 26 : 8); i++) {
            const y = horizon + 8 * u + ((i * 37) % 100) / 100 * (deep - 14 * u), w = (22 + (i % 5) * 13) * u;
            g.fillRect(((i * 173.3 + Math.sin(T / 1400 + i) * 9) % W), y, w * (0.8 + 0.2 * Math.sin(T / 900 + i * 2)), 2 * u);
        }
        if (!this.wide) return;
        const x = ((T * 0.011 + W * 0.2) % (this.left + 100)) - 40, y = horizon + 26 * u, tilt = Math.sin(T / 1100) * 0.045;
        g.save(); g.translate(x, y); g.rotate(tilt); g.scale(u, u);
        g.fillStyle = PALE; g.beginPath(); g.moveTo(2, -8); g.lineTo(2, -64); g.quadraticCurveTo(34, -30, 32, -8); g.fill();
        g.fillStyle = '#d23b4e'; g.beginPath(); g.moveTo(-3, -8); g.lineTo(-3, -54); g.quadraticCurveTo(-22, -26, -22, -8); g.fill();
        g.fillStyle = INK; g.beginPath(); g.moveTo(-28, -4); g.lineTo(38, -4); g.quadraticCurveTo(30, 11, 18, 11); g.lineTo(-16, 11); g.fill();
        g.restore();
    }
    private flags(g: Pen, y: number, n: number, T: number) {
        const { unit: u, house: { w } } = this, tall = (this.wide ? 54 : 34) * u, long = (this.wide ? 42 : 24) * u;
        for (const s of [0.09, 0.91]) {
            const x = this.left + w * s, wave = (k: number) => Math.sin(T / 260 - k * 3 + s * 9) * 3.2 * u * k;
            g.fillStyle = C.trim[n > 0.5 ? 1 : 0]; g.fillRect(x - 1.5 * u, y - tall, 3 * u, tall + 4);
            g.fillStyle = '#d23b4e'; g.beginPath(); g.moveTo(x, y - tall);
            for (let k = 0; k <= 1.001; k += 0.2) g.lineTo(x + long * k, y - tall + wave(k));
            for (let k = 1; k >= -0.001; k -= 0.2) g.lineTo(x + long * k, y - tall * 0.56 + wave(k));
            g.fill();
        }
    }

    private guests(film: Film, eye: Eye) {
        const { pen: g } = this, now = film.now;
        const full = new Set<number>();
        for (const a of film.actors) {
            if (!a) continue;
            if (a.gone === undefined && a.to.at === 'room') full.add(a.to.room);
            const ranks = a.to.at === 'stack' && a.from !== undefined;
            if (a.from && !ranks && this.share(film, a) < 1 || a.to.at === 'street' || a.to.at === 'nowhere') continue;
            const left = a.gone === undefined ? 1 : 1 - (now - a.gone) / 130;
            if (left <= 0) continue;
            const r = ranks ? this.where(film, a) : this.rect(a.to);
            g.globalAlpha = left;
            this.lit(a, r, film);
            g.globalAlpha = 1;
        }
        // Rooms nobody sleeps in, counted one by one
        if (film.counted !== undefined) {
            let k = 0;
            g.strokeStyle = PALE;
            for (let row = 9; row >= 0; row--) for (let c = 0; c < 10; c++) {
                const i = row * 10 + c;
                if (full.has(i)) continue;
                const p = (now - film.counted - k++ * 26) / 240;
                if (p < 0) continue;
                const r = this.window(i), e = 8 * (1 - Math.min(1, p)) ** 3;
                g.lineWidth = Math.max(1.6, 2.4 * this.unit); g.strokeRect(r.x - e, r.y - e, r.w + 2 * e, r.h + 2 * e);
            }
        }
        for (const i of [eye.open, eye.focus, eye.hover]) {
            if (i < 0) continue;
            const a = film.actors[i];
            if (a?.to.at === 'street' && a.gone === undefined) continue;
            const r = a && a.gone === undefined ? this.where(film, a) : i < ROOMS ? this.window(i) : undefined;
            if (r) { g.strokeStyle = '#fff'; g.lineWidth = 3; g.strokeRect(r.x - 3, r.y - 3, r.w + 6, r.h + 6); }
        }
        // The model goes from booking to booking
        if (film.scan) {
            const p = (now - film.scan.since) / film.scan.takes;
            if (p >= 0 && p <= 1) { g.fillStyle = '#fff'; g.fillRect(this.left - 6 + (this.house.w + 12) * p, this.top - 8, Math.max(3, 5 * this.unit), 10 * this.house.rowH + 16); }
        }
    }
    private lit(a: Actor, r: Rect, film: Film) {
        const g = this.pen, held = a.to.at === 'stack' && this.share(film, a) === 1;
        if (a.to.at === 'stack') this.cast.put(g, a.guest, held && Math.floor(a.to.slot / ROW) === Math.ceil(film.roof / ROW - 0.2) - 1 ? 'up' : 'down', r.x, r.y, r.w + 0.6, r.h);
        else this.cast.put(g, a.guest, 'window', r.x, r.y, r.w, r.h);
        if (a.dim > 0.02) { const was = g.globalAlpha; g.globalAlpha = was * Math.min(0.86, a.dim * 0.95); g.fillStyle = '#33214d'; g.fillRect(r.x, r.y, r.w, r.h); g.globalAlpha = was; }
    }
    /** Everybody who is on the way, and everybody outside, back to front */
    private moving(film: Film, eye: Eye, T: number) {
        const { pen: g } = this, tall = this.tall(), busAt = film.bus ? this.busX(film) : -1e4;
        const out: [Actor, number][] = [];
        for (let i = 0; i < film.actors.length; i++) {
            const a = film.actors[i];
            if (!a || a.gone !== undefined) continue;
            if (a.to.at === 'street') { out.push([a, i]); continue; }
            const p = this.share(film, a);
            if (a.from && a.to.at !== 'stack' && p < 1) this.fly(a, this.where(film, a), Math.sin(p * Math.PI), 1);
        }
        out.sort(([a], [b]) => (a.to as { spot: number }).spot - (b.to as { spot: number }).spot);
        for (const [a, i] of out) {
            const s = this.street((a.to as { spot: number }).spot), p = this.share(film, a), up = clamp((p - 0.74) / 0.26, 0, 1);
            if (film.bus && busAt > s.x) {
                if (a.seat === undefined) { a.seat = film.bus.riders.length; film.bus.riders.push(a); }
                if (busAt > s.x + 22) continue;
            }
            if (up < 1) this.fly(a, this.where(film, a), Math.sin(p * Math.PI), 1 - up);
            if (up > 0) {
                const k = 0.6 + 0.4 * up, shift = Math.sin(T / 520 + i * 2.1) * 0.7;
                g.globalAlpha = up;
                this.cast.put(g, a.guest, 'street', s.x - tall * 0.4 * k + shift, s.y - tall * 1.09 * k, tall * 1.1 * k, tall * 1.14 * k);
                g.globalAlpha = 1;
                if (eye.open === i || eye.focus === i || eye.hover === i) { g.strokeStyle = '#fff'; g.lineWidth = 3; g.strokeRect(s.x - tall * 0.42, s.y - tall * 1.1, tall * 1.02, tall * 1.16); }
            }
        }
    }
    private fly(a: Actor, r: Rect, lift: number, alpha: number) {
        const g = this.pen, e = r.w * 0.09 * lift;
        g.globalAlpha = 0.28 * alpha; g.fillStyle = INK; g.fillRect(r.x + 4, r.y + 6, r.w, r.h);
        g.globalAlpha = alpha; this.cast.put(g, a.guest, 'window', r.x - e, r.y - e, r.w + 2 * e, r.h + 2 * e);
        g.strokeStyle = '#fff'; g.lineWidth = Math.max(1.3, 2 * this.unit); g.strokeRect(r.x - e, r.y - e, r.w + 2 * e, r.h + 2 * e);
        g.globalAlpha = 1;
    }

    private busX(film: Film) {
        const p = (film.at - film.bus!.since) / film.bus!.takes, w = this.busSize(film).w;
        return -10 + (this.W + w + 20) * p;
    }
    private busSize(film: Film) {
        const b = film.bus!;
        if (this.ride?.key !== b.riders) {
            const decks = b.seats > 9 ? 2 : 1, per = clamp(Math.ceil(b.seats / decks), 4, 10), w = per * this.tall() * 0.6 + 34, h = this.tall() * 1.42 * (decks > 1 ? 1.6 : 1);
            this.ride = { key: b.riders, w, h, decks, per, art: coach(w, h, this.S, decks, per) };
        }
        return this.ride!;
    }
    private drive(film: Film) {
        if (!film.bus) return;
        const g = this.pen, { w, h, decks, per, art } = this.busSize(film), x = this.busX(film), y = this.ground + this.pave + (this.wide ? 9 * this.unit : 5) - h;
        const sw = (w - 34) / per, dh = (h - h * (decks > 1 ? 0.105 : 0.17) * 1.1) / (decks > 1 ? 2.15 : 1.35);
        g.drawImage(art, x - w, y, art.width / this.S, art.height / this.S);
        film.bus.riders.forEach((a, j) => {
            const d = decks - 1 - Math.floor(j / per);
            if (d < 0) return;
            const wx = x - 26 - ((j % per) + 1) * sw + 1, wy = y + 7 + d * dh, p = dh * 1.3;
            g.save(); g.beginPath(); g.rect(wx, wy, sw - 4, dh * 0.62); g.clip();
            g.fillStyle = LIT; g.fillRect(wx, wy, sw - 4, dh * 0.62);
            this.cast.put(g, a.guest, 'street', wx + (sw - 4) / 2 - p * 0.4, wy + dh * 0.08, p * 0.79, p * 0.51, [0.72, 0.45]);
            g.restore();
        });
    }

    /** The number on the roof, and the grip to pull it by */
    private sign(film: Film, roofY: number, T: number) {
        const { pen: g, unit: u } = this, m = this.left + this.house.w / 2, h = this.roofH, top = roofY - h;
        number(g, m, top, h, film.shown);
        // The grip lifts a little now and then, to say that it can be pulled
        const beat = (T % 2600) / 2600, hop = film.held || film.roof > 1 ? 0 : beat < 0.22 ? Math.sin(beat / 0.22 * Math.PI) * 6 * u : 0;
        const w = this.house.w * 0.3, gh = this.gripH, gy = top - gh * 0.86 - hop, bar = gh * 0.52;
        g.fillStyle = '#8c4b2d'; for (const s of [-1, 1]) g.fillRect(m + s * w * 0.4 - 5 * u, gy + bar * 0.6, 10 * u, gh * 0.9 + hop - bar * 0.6);
        g.fillStyle = INK; g.beginPath(); g.roundRect(m - w / 2 - 2, gy - 2, w + 4, bar + 4, bar); g.fill();
        g.fillStyle = film.held ? '#fff' : '#ffc84f'; g.beginPath(); g.roundRect(m - w / 2, gy, w, bar, bar / 2); g.fill();
        g.fillStyle = INK; const s = bar * 0.24, cy = gy + bar / 2;
        g.font = `${bar * 0.72}px Hotel, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('Pull', m, cy + bar * 0.05);
        for (const [dx, d] of [[-w * 0.33, -1], [w * 0.33, 1]]) { g.beginPath(); g.moveTo(m + dx - s, cy - d * s * 0.6); g.lineTo(m + dx + s, cy - d * s * 0.6); g.lineTo(m + dx, cy + d * s); g.fill(); }
    }
}
