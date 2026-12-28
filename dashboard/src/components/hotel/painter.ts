import { clamp } from '../../utils';
import { Cast } from './cast';
import { ease, ROW, type Actor, type Film, type From } from './film';
import { MOST, ROOMS, type Guest } from './night';
import { C, coach, drawing, INK, LIT, number, PALE, penOf, person, roof, roofMargin, scenery, sheet, walls, windowIn, type House, type Pen } from './sprites';

/** Lower than this, a screen is a phone on its side */
export const LOW = 500;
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

/** Only what is somewhere else is moved. Every style that is written costs, also when nothing is new. */
const places = new WeakMap<HTMLElement, string>();
export const move = (el: HTMLElement, to: string) => { if (places.get(el) !== to) { places.set(el, to); el.style.transform = to; } };

/** Tells from the time between frames whether a device is often late. A screen with 30 frames a second is not, five late frames within a short time are. */
export function lateness() {
    let late = 0;
    return (ms: number) => (late = Math.max(0, late + (ms > 55 ? 1 : -0.1))) >= 5;
}

/** Draws a little and waits for it. That takes a graphics chip or a processor under 10 ms, and an imitated chip 20 to 40. */
let hard: boolean | undefined;
function hardToDraw(): boolean {
    if (hard !== undefined) return hard;
    drawing.plain = false;
    const g = pencil();
    g.canvas.width = g.canvas.height = 512;
    const draw = (shapes: number) => {
        const start = performance.now();
        for (let i = 0; i < shapes; i++) {
            const x = (i % 10) * 50, y = Math.floor(i / 10) * 50;
            g.fillStyle = i % 2 ? INK : PALE;
            g.beginPath(); g.roundRect(x, y, 40, 44, 9); g.fill();
            g.beginPath(); g.arc(x + 20, y + 20, 12, 0, 7); g.fill();
        }
        g.getImageData(0, 0, 1, 1);
        return performance.now() - start;
    };
    // The first time, a browser gets ready as well
    draw(1);
    return hard = draw(90) > 14;
}

/** In ms, on a slow device */
const STEP = 110;
const show = (el: HTMLElement, seen: boolean) => { el.style.visibility = seen ? '' : 'hidden'; };

/** The other hotel, for whoever has no room */
const ELSEWHERE = 'Hotel Miramar';

const pencil = (opaque = false) => {
    const pen = penOf(document.createElement('canvas'), opaque);
    if (!pen) throw new Error('No canvas');
    return pen;
};

export interface Eye { hover: number; focus: number; open: number }

/** A piece of the front that is drawn again only while something moves in it */
interface Tile extends Rect { pen: Pen; busy: number }

/**
 * The picture is made of many small ones. A canvas that changes is copied as a whole, and without a graphics card that is
 * what takes the time. So the land and the walls stand still by day and by night, and dusk is only the night layer coming
 * in. Sun, moon and clouds are plain elements. A room is drawn again when its light changes, and whatever moves in front of
 * the hotel is drawn in the pieces where it is. The roof is drawn once and then only moved.
 */
export class Painter {
    /** The piece that is being drawn */
    private pen!: Pen;
    private day: Pen;
    private night: Pen;
    /** The stars above the hotel. The big layers begin where there is something on them. */
    private stars: Pen;
    private rooms: Pen;
    private sea: Pen;
    /** Whoever stands under the roof */
    private pile: Pen;
    private lid = document.createElement('div');
    private roofs: [Pen, Pen];
    private board: Pen;
    private handle: Pen;
    private flags: [Pen, Pen];
    private tiles: Tile[] = [];
    private front = document.createElement('div');
    private air = document.createElement('div');
    /** One plain colour each, on a layer of its own: then a browser changes the colour without painting anything */
    private heaven = document.createElement('i');
    private water = document.createElement('i');
    private sun = document.createElement('i');
    private moon = document.createElement('i');
    private clouds: HTMLElement[] = [];
    /** Who is drawn in which room, and how bright */
    private drawn = new Float64Array(ROOMS);
    private last = { dark: -1, turn: 0, shown: 0, held: false, pile: '', letters: false, T: -1, lit: 0, line: '' };
    /** On a slow device everything behind the hotel is one opaque picture */
    private flat?: Pen;
    /** Its clouds and its boat only move when it is drawn again */
    private drift = 0;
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
    /** Where the open sea begins: right of the button */
    shore = 0;
    private landAt = 0;
    private pileAt: [number, number] = [0, 0];
    private roomsAt: [number, number] = [0, 0];
    private seaAt: [number, number] = [0, 0];
    private gripH = 0;
    private size = 0;
    private wide = true;
    private cast!: Cast;
    private shadow!: HTMLCanvasElement;
    /** Who is drawn already: this round, the next, and everybody the roof could be pulled up for */
    private ready: string[] = [];
    private ride?: { key: object; art: HTMLCanvasElement; w: number; h: number; decks: number; per: number };

    /**
     * `slow` is for a device that cannot keep up. Then dusk and whatever sways by itself move in steps, and there is time
     * left for whoever is on the way. It is as sharp as ever: what takes long is putting large layers together.
     */
    constructor(private scene: HTMLElement, readonly slow = hardToDraw()) {
        drawing.plain = slow;
        if (slow) this.flat = pencil(true);
        [this.day, this.night, this.stars, this.rooms, this.sea, this.pile, this.board, this.handle] = [pencil(), pencil(), pencil(), pencil(), pencil(), pencil(), pencil(), pencil()];
        this.roofs = [pencil(), pencil()];
        this.flags = [pencil(), pencil()];
        this.lid.className = 'lid';
        this.lid.append(...[...this.flags, this.handle, ...this.roofs, this.board].map((pen) => pen.canvas));
        this.air.className = 'air';
        this.sun.className = 'sun';
        this.moon.className = 'moon';
        this.air.append(this.moon, this.sun);
        this.heaven.className = this.water.className = 'plain';
        const behind = this.flat ? [this.flat.canvas] : [this.heaven, this.water, this.air, this.sea.canvas, this.day.canvas, this.stars.canvas, this.night.canvas];
        scene.replaceChildren(...behind, this.rooms.canvas, this.pile.canvas, this.lid, this.front);
    }
    remove() { this.scene.replaceChildren(); }
    /** The letters have arrived, so whatever is written is written again */
    letters() { this.last.shown = 0; this.last.letters = false; }
    /** Gives a canvas its place and size */
    private lay({ canvas }: Pen, x: number, y: number, w: number, h: number) {
        canvas.width = Math.ceil(w * this.S); canvas.height = Math.ceil(h * this.S);
        Object.assign(canvas.style, { left: `${x}px`, top: `${y}px`, width: `${canvas.width / this.S}px`, height: `${canvas.height / this.S}px` });
    }

    /** Text stands beside the hotel, or above it on a narrow screen. Returns where it may go. `under` is what it needs below the hotel then. */
    layout(W: number, H: number, ratio: number, under: number) {
        this.W = W; this.H = H; this.S = Math.min(ratio || 1, 2);
        const wide = this.wide = W > H * 0.95 && (W >= 700 || H < 600), low = H < LOW && wide;
        const u = this.unit = low ? H / 860 : wide ? clamp(H / 900, 0.5, 1.2) : clamp(H / 1000, 0.62, 1);
        const road = low ? (W < 660 ? 40 : 28) : wide ? 50 * u : under, ground = wide ? 76 * u : 52 * u, head = wide ? 14 * u : 176;
        this.pave = wide ? 62 * u : 50 * u;
        this.roofH = low ? 32 : wide ? 92 * u : 58 * u;
        this.gripH = low ? 24 : wide ? 44 * u : 32 * u;
        const flex = H - road - this.pave - ground - this.roofH - this.gripH - head, share = 0.96;
        const rowH = clamp(flex / (10 + 4 * share), low ? 9 : 13, 60);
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
        // Whole pixels, so that a room is as sharp on its layer as on the walls
        const px = (v: number) => Math.floor(v * this.S) / this.S;
        const from = this.landAt = Math.floor(wide ? Math.min(this.top, this.horizon - 170 * u, this.ground - 350 * u) : this.top);
        for (const t of [0, 1] as const) {
            const g = t ? this.night : this.day, house = walls(this.house, this.S, t, m);
            this.lay(g, 0, from, W, H - from);
            g.drawImage(scenery(W, H, y, this.left, this.left + w, u, this.S, t, wide), 0, -Math.round(from * this.S));
            g.drawImage(house, Math.round((this.left - m) * this.S), Math.round(this.top * this.S) - Math.round(from * this.S));
        }
        // The lid: its own corner is the top left of the roof
        for (const t of [0, 1] as const) { const art = roof(w, this.roofH, this.S, t); this.lay(this.roofs[t], 0, 0, art.width / this.S, art.height / this.S); this.roofs[t].drawImage(art, 0, 0); }
        const long = (wide ? 42 : 24) * u, high = (wide ? 54 : 34) * u;
        this.flags.forEach((pen, i) => this.lay(pen, m + w * [0.09, 0.91][i] - 4, -high - 6, long + 10, high + 12));
        this.lay(this.board, m + w / 2 - w * 0.3, 0, w * 0.6, this.roofH);
        this.lay(this.handle, m + w / 2 - w * 0.17, -this.gripH, w * 0.34, this.gripH + 10 * u);
        this.pileAt = [px(this.left - 4), px(this.top - 4 * this.stackH - 4)];
        this.lay(this.pile, ...this.pileAt, w + 10, this.top - this.pileAt[1] + 2);
        this.lay(this.stars, 0, 0, W, Math.max(1, from));
        if (this.flat) this.lay(this.flat, 0, 0, W, H);
        this.roomsAt = [px(this.left), px(this.top)];
        this.lay(this.rooms, ...this.roomsAt, w + 2, 10 * rowH + 2);
        this.seaAt = [0, px(this.horizon - 74 * u)];
        this.lay(this.sea, ...this.seaAt, wide ? this.left + 70 * u : 1, wide ? this.ground - this.seaAt[1] - 20 * u : 1);
        // In front: beside, over and below the hotel
        const across = this.left > 60 ? [0, px(this.left - m - 12), px(this.left + w + m + 12), W] : [0, W], near = px(this.ground - 2.5 * this.tall()), down = [0, this.pileAt[1], px(this.top + 6), px(this.top + 5 * rowH), near, px(this.ground + this.pave + 16 * u)];
        this.tiles = [];
        for (let j = 0; j < down.length - 1; j++) for (let i = 0; i < across.length - 1; i++) {
            const tile = { pen: pencil(), busy: 0, x: across[i], y: down[j], w: across[i + 1] - across[i], h: down[j + 1] - down[j] };
            this.lay(tile.pen, tile.x, tile.y, tile.w, tile.h);
            this.tiles.push(tile);
        }
        this.front.replaceChildren(...this.tiles.map((tile) => tile.pen.canvas));
        this.weather();
        this.air.style.height = this.water.style.top = `${this.horizon}px`;
        this.drawn.fill(0);
        this.last = { dark: -1, turn: 0, shown: 0, held: false, pile: '', letters: false, T: -1, lit: 0, line: '' };
        this.cast = new Cast({ winW, winH, stackW: this.size, stackH: this.stackH, tall: this.tall() }, this.S, MOST);
        this.shadow = this.nobody();
        this.ready = [];
        this.ride = undefined;
        return { wide, low, text: this.left - 34, road };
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
        // A browser may do the drawing later than it says, so there is a number to it as well
        const enough = performance.now() + 1.5;
        let left = this.slow ? 1 : 4;
        for (const [k, [night, sold]] of all.entries()) {
            const id = `${night[0].id} ${sold}`;
            if (this.ready[k] === id) continue;
            for (let i = 0; i < sold; i++) {
                for (const pose of i < ROOMS ? ['window'] as const : ['window', 'down', 'up', 'street'] as const) {
                    if ((pose !== 'street' || night[i].came) && this.cast.make(night[i], pose) && (--left <= 0 || performance.now() > enough)) return;
                }
            }
            this.ready[k] = id;
        }
    }

    // ---- one picture ----
    paint(film: Film, eye: Eye, idle: boolean) {
        const { last } = this, now = clamp(film.dark, 0, 1);
        // A step of dusk and a new sentence are both a lot for one frame
        const wait = this.slow && last.dark >= 0 && (film.line !== last.line || (now > 0 && now < 1 && film.now - last.lit < STEP));
        const n = wait ? last.dark : now;
        last.line = film.line;
        const T = !idle ? 0 : this.slow ? Math.floor(film.now / STEP) * STEP : film.now, same = T === last.T;
        if (n !== last.dark) last.lit = film.now;
        if (!this.flat) this.scenes(n, T);
        else if (n !== last.dark) this.backdrop(this.flat, n, idle);
        this.light(film);
        this.under(film);
        this.above(film, n, T);
        // Clouds and waves are slow, so every third frame is enough for them
        if (last.turn++ % 3 === 0 && !this.flat) this.waves(n, T);
        last.dark = n;
        last.T = T;

        const boxes = this.moves(film, eye);
        for (const tile of this.tiles) {
            const here = boxes.filter((b) => b.x < tile.x + tile.w && b.x + b.w > tile.x && b.y < tile.y + tile.h && b.y + b.h > tile.y), busy = here.length > 0;
            if (!busy && !tile.busy) continue;
            // Whoever only stands there shifts a little now and then
            if (busy && tile.busy === here.length && here.every((b) => b.calm) && (this.slow ? same : last.turn % 3)) continue;
            tile.busy = here.length;
            show(tile.pen.canvas, busy);
            if (!busy) continue;
            const g = this.pen = tile.pen;
            g.setTransform(1, 0, 0, 1, 0, 0);
            g.clearRect(0, 0, g.canvas.width, g.canvas.height);
            g.setTransform(this.S, 0, 0, this.S, -tile.x * this.S, -tile.y * this.S);
            this.marks(film, eye);
            this.moving(film, eye, T);
            this.drive(film);
        }
    }
    /** Where something in front is different from the frame before, or may be */
    private moves(film: Film, eye: Eye): (Rect & { calm?: boolean })[] {
        const { house: { w }, left } = this, tall = this.tall();
        const boxes: (Rect & { calm?: boolean })[] = [];
        const round = (r: Rect, e: number) => boxes.push({ x: r.x - e, y: r.y - e, w: r.w + 2 * e, h: r.h + 2 * e });
        for (const a of film.actors) {
            if (!a || a.gone !== undefined) continue;
            const there = !a.from || this.share(film, a) === 1;
            if (a.to.at === 'street') { const s = this.street(a.to.spot); boxes.push({ x: s.x - tall / 2 - 2, y: s.y - tall * 1.15, w: tall * 1.2 + 4, h: tall * 1.25, calm: there }); }
            if (!there && a.to.at !== 'stack') round(this.where(film, a), 12);
        }
        for (const i of [eye.open, eye.focus, eye.hover]) if (i >= 0) round(this.around(film, i), 6);
        if (film.scan) round({ x: left, y: this.top, w, h: 10 * this.house.rowH }, 6);
        if (film.bus) { const { w: bw, h } = this.busSize(film); round({ x: this.busX(film) - bw, y: this.ground + this.pave - h - tall * 0.6, w: bw, h: h + tall * 0.6 }, 30); }
        return boxes;
    }
    /** Whoever stands under the roof, or what holds it up while it is held */
    private under(film: Film) {
        const { last, unit: u, left, S } = this, right = left + this.house.w, roofY = this.roofAt(film), g = this.pile;
        const here = film.actors.filter((a): a is Actor => a?.to.at === 'stack' && (a.gone === undefined || film.now - a.gone < 130));
        const moving = here.some((a) => a.gone !== undefined || (a.from && this.share(film, a) < 1));
        const now = here.length || film.held ? `${here.length} ${this.topRow(film)} ${film.held ? film.roof : ''} ${here.reduce((sum, a) => sum + a.dim, 0)} ${here[0]?.guest.id}` : '';
        if (now === last.pile && !moving) return;
        last.pile = moving ? '?' : now;
        show(g.canvas, now !== '');
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.clearRect(0, 0, g.canvas.width, g.canvas.height);
        g.setTransform(S, 0, 0, S, -this.pileAt[0] * S, -this.pileAt[1] * S);
        if (film.held) {
            g.strokeStyle = PALE; g.lineWidth = 3 * u; g.beginPath();
            for (const x of [left + 5 * u, right - 5 * u]) { g.moveTo(x, this.top); g.lineTo(x, roofY); }
            for (let y = this.top - this.stackH; y > roofY; y -= this.stackH) { g.moveTo(left, y); g.lineTo(right, y); }
            g.stroke();
            // One place for every booking that was sold a room that does not exist
            g.globalAlpha = 0.34;
            for (let i = 0; i < film.sold - ROOMS; i++) { const r = this.stack(i); if (r.y + r.h > roofY) g.drawImage(this.shadow, r.x, r.y, this.shadow.width / S, this.shadow.height / S); }
        }
        for (const a of here) {
            g.globalAlpha = a.gone === undefined ? 1 : 1 - (film.now - a.gone) / 130;
            this.lit(g, a, a.from ? this.where(film, a) : this.rect(a.to), film);
        }
        g.globalAlpha = 1;
    }
    private topRow(film: Film) { return Math.ceil(film.roof / ROW - 0.2) - 1; }
    /** The roof with its number, the grip to pull it by, and the flags */
    private above(film: Film, n: number, T: number) {
        const { last, unit: u, S, house: { w }, roofH: h } = this, m = roofMargin(w);
        move(this.lid, `translate(${this.left - m}px, ${this.roofAt(film) - h}px)`);
        if (n !== last.dark) this.roofs[1].canvas.style.opacity = String(n);
        const start = (g: Pen, x: number, y: number) => { g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, g.canvas.width, g.canvas.height); g.setTransform(S, 0, 0, S, x * S, y * S); };
        if (film.shown !== last.shown) {
            start(this.board, 0, 0);
            number(this.board, w * 0.3, 0, h, last.shown = film.shown);
        }
        if (!last.letters || film.held !== last.held) {
            const g = this.handle, long = w * 0.3, bar = this.gripH * 0.52, y = this.gripH * 0.14;
            last.held = film.held;
            last.letters = true;
            start(g, w * 0.17, 0);
            g.fillStyle = '#8c4b2d'; for (const s of [-1, 1]) g.fillRect(s * long * 0.4 - 5 * u, y + bar * 0.6, 10 * u, this.gripH);
            g.fillStyle = INK; g.beginPath(); g.roundRect(-long / 2 - 2, y - 2, long + 4, bar + 4, bar); g.fill();
            g.fillStyle = film.held ? '#fff' : '#ffc84f'; g.beginPath(); g.roundRect(-long / 2, y, long, bar, bar / 2); g.fill();
            g.fillStyle = INK; const s = bar * 0.24, cy = y + bar / 2;
            g.font = `${bar * 0.72}px Hotel, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('Pull', 0, cy + bar * 0.05);
            for (const [dx, d] of [[-long * 0.33, -1], [long * 0.33, 1]]) { g.beginPath(); g.moveTo(dx - s, cy - d * s * 0.6); g.lineTo(dx + s, cy - d * s * 0.6); g.lineTo(dx, cy + d * s); g.fill(); }
        }
        // It lifts a little now and then, to say that it can be pulled
        const beat = (T % 2600) / 2600, hop = !film.held && film.roof < 1 && beat < 0.22 ? Math.sin(beat / 0.22 * Math.PI) * 6 * u : 0;
        move(this.handle.canvas, `translateY(${(-hop).toFixed(1)}px)`);
        if (this.slow ? T === last.T : last.turn % 2) return;
        const tall = (this.wide ? 54 : 34) * u, long = (this.wide ? 42 : 24) * u;
        this.flags.forEach((g, i) => {
            const wave = (k: number) => Math.sin(T / 260 - k * 3 + i * 8) * 3.2 * u * k;
            start(g, 4, tall + 6);
            g.fillStyle = C.trim[n > 0.5 ? 1 : 0]; g.fillRect(-1.5 * u, -tall, 3 * u, tall + 6);
            g.fillStyle = '#d23b4e'; g.beginPath(); g.moveTo(0, -tall);
            for (let k = 0; k <= 1.001; k += 0.2) g.lineTo(long * k, -tall + wave(k));
            for (let k = 1; k >= -0.001; k -= 0.2) g.lineTo(long * k, -tall * 0.56 + wave(k));
            g.fill();
        });
    }

    // ---- behind the hotel ----
    private weather() {
        const { W, H, unit: u, wide } = this;
        this.clouds.forEach((c) => c.remove());
        this.clouds = (wide ? [[0.36, 0.085, 1], [0.86, 0.3, 0.7], [0.05, 0.56, 0.8]] : [[0.2, 0.245, 0.5], [0.86, 0.19, 0.4]]).map(([at, y, s]) => {
            const c = document.createElement('i'), k = 46 * s * (wide ? u : 1);
            c.className = 'cloud';
            c.dataset.at = String(at * W); c.dataset.speed = String(0.006 * s);
            Object.assign(c.style, { left: `${-2 * k}px`, top: `${y * H}px`, width: `${4 * k}px`, height: `${0.72 * k}px`, fontSize: `${k}px` });
            this.air.append(c);
            return c;
        });
        const r = (wide ? 40 : 24) * u;
        for (const [el, size] of [[this.sun, r], [this.moon, r * 0.8]] as const) Object.assign(el.style, { width: `${2 * size}px`, height: `${2 * size}px`, left: `${-size}px`, top: `${-size}px` });
        this.moon.style.boxShadow = `inset ${-0.38 * r}px ${-0.14 * r}px 0 0 ${PALE}`;
        // The stars belong to the night and come with it
        for (const [g, top] of [[this.stars, 0], [this.night, this.landAt]] as const) {
            g.setTransform(this.S, 0, 0, this.S, 0, -top * this.S);
            g.globalCompositeOperation = 'destination-over'; g.fillStyle = PALE;
            for (let i = 0; i < 34; i++) {
                const s = i % 5 ? 1.5 : 2.6, sky = this.horizon * 0.8;
                // On a small sky the first would stand in rows
                if (H < LOW) g.fillRect(((i * 0.7549) % 1) * W, ((i * 0.5698) % 1) * sky, s, s);
                else g.fillRect((i * 397.3) % W, (i * 211.7) % sky, s, s);
            }
            g.globalCompositeOperation = 'source-over';
        }
    }
    private sunAndMoon(n: number) {
        const { W, H, unit: u, wide, horizon } = this, r = (wide ? 40 : 24) * u, high = wide ? H * 0.2 : 212;
        return {
            r, x: wide ? this.left + this.house.w + W * 0.052 : W * 0.84, sun: high + (horizon + r * 1.4 - high) * Math.min(1, n / 0.7),
            moon: n < 0.45 ? horizon + 2 * r : horizon + r + ((wide ? H * 0.17 : 205) - horizon - r) * ease((n - 0.45) / 0.55),
        };
    }
    /** The same as the layers, in one picture */
    private backdrop(g: Pen, n: number, idle: boolean) {
        const { W, H, S, horizon } = this, { r, x, sun, moon } = this.sunAndMoon(n), sky = between(SKY, n);
        const disc = (colour: string, cx: number, cy: number, radius: number) => { g.fillStyle = colour; g.beginPath(); g.arc(cx, cy, radius, 0, 7); g.fill(); };
        const put = ({ canvas }: Pen, y: number, alpha: number) => { if (alpha) { g.globalAlpha = alpha; g.drawImage(canvas, 0, y, canvas.width / S, canvas.height / S); g.globalAlpha = 1; } };
        if (idle) this.drift += STEP;
        g.setTransform(S, 0, 0, S, 0, 0);
        g.fillStyle = sky; g.fillRect(0, 0, W, horizon);
        disc(PALE, x, moon, r * 0.8); disc(sky, x - r * 0.38, moon - r * 0.14, r * 0.8);
        disc('#ffcf5c', x, sun, r);
        g.fillStyle = between(CLOUD, n);
        for (const { style, dataset: { at, speed } } of this.clouds) {
            const k = parseFloat(style.fontSize), y = parseFloat(style.top), cx = (Number(at) + this.drift * Number(speed)) % (W + 260) - 60;
            g.beginPath(); g.roundRect(cx - 2 * k, y, 4 * k, k * 0.72, k * 0.36); g.fill();
            g.beginPath(); g.roundRect(cx - 0.9 * k, y - k * 0.5, 2 * k, k, k * 0.5); g.fill();
        }
        g.fillStyle = between(SEA, n); g.fillRect(0, horizon, W, H - horizon);
        if (this.wide) this.swell(g, n, this.drift);
        put(this.day, this.landAt, 1); put(this.stars, 0, n); put(this.night, this.landAt, n);
    }
    /** The light of the day, and what hangs in the air */
    private scenes(n: number, T: number) {
        const { W, last } = this;
        if (n !== last.dark) {
            this.heaven.style.backgroundColor = between(SKY, n);
            this.water.style.backgroundColor = between(SEA, n);
            this.night.canvas.style.opacity = this.stars.canvas.style.opacity = String(n);
            // Nobody sees what is behind the full day or the full night
            show(this.night.canvas, n > 0);
            show(this.stars.canvas, n > 0);
            show(this.day.canvas, n < 1);
            for (const c of this.clouds) c.style.backgroundColor = between(CLOUD, n);
            const { x, sun, moon } = this.sunAndMoon(n);
            this.sun.style.transform = `translate(${x}px, ${sun}px)`;
            this.moon.style.transform = `translate(${x}px, ${moon}px)`;
        }
        // Half a pixel at a time is smooth enough for a cloud
        for (const c of this.clouds) move(c, `translateX(${Math.round(((Number(c.dataset.at) + T * Number(c.dataset.speed)) % (W + 260) - 60) * 2) / 2}px)`);
    }
    /** Lights the rooms and counts the dark ones, and only touches those where something is different */
    private light(film: Film) {
        const g = this.rooms, { winW, winH, rowH, w } = this.house, who: (Actor | undefined)[] = [], lights = new Float64Array(ROOMS), taken = new Uint8Array(ROOMS);
        for (const a of film.actors) {
            if (a?.to.at !== 'room') continue;
            if (a.gone === undefined) taken[a.to.room] = 1;
            if (a.from && this.share(film, a) < 1) continue;
            const left = a.gone === undefined ? 1 : Math.max(0, 1 - (film.now - a.gone) / 130);
            if (!left) continue;
            lights[a.to.room] = ((a.guest.night + 1) * 256 + a.guest.place + 1) * 1e4 + Math.round(left * 60) * 100 + Math.round(a.dim * 99);
            who[a.to.room] = a;
        }
        if (film.counted !== undefined) {
            let k = 0;
            for (let row = 9; row >= 0; row--) for (let c = 0; c < 10; c++) {
                const i = row * 10 + c;
                if (!taken[i]) { const p = (film.now - film.counted - k++ * 26) / 240; if (p > 0 && !lights[i]) lights[i] = -Math.ceil(Math.min(1, p) * 40); }
            }
        }
        const near = Math.min(rowH - winH, w / 10 - winW) / 2 - 0.5;
        g.setTransform(this.S, 0, 0, this.S, -this.roomsAt[0] * this.S, -this.roomsAt[1] * this.S);
        for (let i = 0; i < ROOMS; i++) {
            if (lights[i] === this.drawn[i]) continue;
            this.drawn[i] = lights[i];
            const r = this.window(i), a = who[i];
            g.clearRect(r.x - near, r.y - near, r.w + 2 * near, r.h + 2 * near);
            if (a) {
                g.globalAlpha = a.gone === undefined ? 1 : 1 - (film.now - a.gone) / 130;
                this.lit(g, a, r, film);
                g.globalAlpha = 1;
            } else if (lights[i] < 0) {
                const line = Math.max(1.6, 2.4 * this.unit), e = Math.max(0, near - line) * (1 + lights[i] / 40) ** 3;
                g.strokeStyle = PALE; g.lineWidth = line; g.strokeRect(r.x - e, r.y - e, r.w + 2 * e, r.h + 2 * e);
            }
        }
    }
    private waves(n: number, T: number) {
        if (!this.wide) return;
        const { sea: g, S } = this;
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.clearRect(0, 0, g.canvas.width, g.canvas.height);
        g.setTransform(S, 0, 0, S, 0, -this.seaAt[1] * S);
        this.swell(g, n, T);
    }
    /** Waves, and the boat */
    private swell(g: Pen, n: number, T: number) {
        const { unit: u, horizon } = this, width = this.left + 70 * u, deep = this.ground - 26 * u - horizon;
        g.fillStyle = between(CLOUD, n);
        for (let i = 0; i < 16; i++) {
            const y = horizon + 8 * u + ((i * 37) % 100) / 100 * (deep - 14 * u), w = (22 + (i % 5) * 13) * u;
            g.fillRect((i * 173.3 + Math.sin(T / 1400 + i) * 9) % width, y, w * (0.8 + 0.2 * Math.sin(T / 900 + i * 2)), 2 * u);
        }
        // The boat sails between the button and the hotel, and turns around behind the walls and out on the sea
        const from = this.shore + 60 * u, way = this.left + 60 * u - from, trip = way / (0.011 * u);
        if (way < 90 * u) return;
        const leg = (T / trip + 0.08) % 2, done = leg % 1, x = from + way * (leg < 1 ? done : 1 - done), y = horizon + 26 * u;
        const face = (leg < 1 ? 1 : -1) * Math.min(1, done * trip / 900, (1 - done) * trip / 900);
        g.save(); g.translate(x, y); g.rotate(Math.sin(T / 1100) * 0.045); g.scale(u * face, u);
        g.fillStyle = PALE; g.beginPath(); g.moveTo(2, -8); g.lineTo(2, -64); g.quadraticCurveTo(34, -30, 32, -8); g.fill();
        g.fillStyle = '#d23b4e'; g.beginPath(); g.moveTo(-3, -8); g.lineTo(-3, -54); g.quadraticCurveTo(-22, -26, -22, -8); g.fill();
        g.fillStyle = INK; g.beginPath(); g.moveTo(-28, -4); g.lineTo(38, -4); g.quadraticCurveTo(30, 11, 18, 11); g.lineTo(-16, 11); g.fill();
        g.restore();
    }
    /** What is chosen, and the line with which the model goes from booking to booking */
    private marks(film: Film, eye: Eye) {
        const g = this.pen;
        for (const i of [eye.open, eye.focus, eye.hover]) {
            if (i < 0) continue;
            const a = film.actors[i];
            if (a?.to.at === 'street' && a.gone === undefined) continue;
            const r = a && a.gone === undefined ? this.where(film, a) : i < ROOMS ? this.window(i) : undefined;
            if (r) { g.strokeStyle = '#fff'; g.lineWidth = 3; g.strokeRect(r.x - 3, r.y - 3, r.w + 6, r.h + 6); }
        }
        if (film.scan) {
            const p = (film.now - film.scan.since) / film.scan.takes;
            if (p >= 0 && p <= 1) { g.fillStyle = '#fff'; g.fillRect(this.left - 6 + (this.house.w + 12) * p, this.top - 8, Math.max(3, 5 * this.unit), 10 * this.house.rowH + 16); }
        }
    }
    private lit(g: Pen, a: Actor, r: Rect, film: Film) {
        const held = a.to.at === 'stack' && this.share(film, a) === 1;
        if (a.to.at === 'stack') this.cast.put(g, a.guest, held && Math.floor(a.to.slot / ROW) === this.topRow(film) ? 'up' : 'down', r.x, r.y, r.w + 0.6, r.h);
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
            const decks = b.seats > 9 ? 2 : 1, per = clamp(Math.ceil(b.seats / decks), 5, 10), w = per * this.tall() * 0.6 + 34, h = this.tall() * 1.42 * (decks > 1 ? 1.6 : 1);
            this.ride = { key: b.riders, w, h, decks, per, art: coach(w, h, this.S, decks, per) };
        }
        return this.ride!;
    }
    private drive(film: Film) {
        if (!film.bus) return;
        const g = this.pen, { w, h, decks, per, art } = this.busSize(film), x = this.busX(film), y = this.ground + this.pave + (this.wide ? 9 * this.unit : 5) - h;
        const sw = (w - 34) / per, dh = (h - h * (decks > 1 ? 0.105 : 0.17) * 1.1) / (decks > 1 ? 2.15 : 1.35);
        g.drawImage(art, x - w, y, art.width / this.S, art.height / this.S);
        // It says where it goes
        const bh = this.tall() * 0.44, m = x - w / 2;
        g.font = `${bh * 0.6}px Hotel, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
        const bw = g.measureText(ELSEWHERE).width + bh * 0.8, top = y - bh - 5 * this.unit;
        g.fillStyle = INK; g.fillRect(m - bw * 0.36, y - 8, 4, 9); g.fillRect(m + bw * 0.36, y - 8, 4, 9);
        g.fillStyle = PALE; g.beginPath(); g.roundRect(m - bw / 2, top, bw, bh, 4); g.fill();
        g.fillStyle = '#1d6b62'; g.beginPath(); g.roundRect(m - bw / 2 + 2.5, top + 2.5, bw - 5, bh - 5, 2.5); g.fill();
        g.fillStyle = '#fff'; g.fillText(ELSEWHERE, m, top + bh * 0.54);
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
}
