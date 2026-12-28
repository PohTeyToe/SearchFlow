/** Every picture of the hotel is drawn here once, into small sprites. No image files. */
export type Pen = CanvasRenderingContext2D;
export type Tone = 0 | 1;
/** By day and by night */
export const C = {
    wall: ['#f3a79c', '#8d4a72'], bay: ['#f9c1b4', '#a05a80'], trim: ['#fff4e6', '#cda9bd'], shade: ['#d9776f', '#63305a'],
    shutter: ['#1d6b62', '#1c3f55'], glass: ['#59344f', '#251a3d'], base: ['#fbe3d0', '#a9839b'], roof: ['#1c5f5b', '#173a4c'], roofLine: ['#2f7d76', '#235268'],
    far: ['#4d9c9c', '#2a3566'], hill: ['#2d7d74', '#1f2a55'], palm: ['#17574a', '#141d3f'], trunk: ['#a56a4b', '#2c2447'],
    pave: ['#ecd9c4', '#a896b4'], slab: ['#e0c8b0', '#9b88a9'], joint: ['#c6aa92', '#84739a'], curb: ['#fbf1e4', '#cdbfd6'], road: ['#1d4650', '#121736'],
} as const;
export const LIT = '#ffd66b';
export const INK = '#231a3a';
export const PALE = '#fff8ea';
const COAT = ['#146c72', '#b02a4a', '#2f4486', '#f6e7dc', '#3b8350', '#7d3a72', '#1c6aa0', '#e0603a'];
const SKIN = ['#f7d3b4', '#e0a87f', '#bb7c52', '#8b5738', '#603a29'];
const HAIR = ['#2a1a25', '#6d3b26', '#cc913f', '#d9d4d0', '#96351f'];
const BAG = ['#8c4b2d', '#30405c', '#2f7265', '#b23a3a', '#e6b04a'];

/**
 * Whether canvases are drawn by the processor and not by the graphics chip. Where there is no such chip, a browser may
 * imitate one, and that takes several times as long. Set once by the painter, before anything is drawn.
 */
export const drawing = { plain: false };
export const penOf = (c: HTMLCanvasElement, opaque = false) => c.getContext('2d', { alpha: !opaque, willReadFrequently: drawing.plain });

export function sheet(w: number, h: number, scale: number): [HTMLCanvasElement, Pen] {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.ceil(w * scale));
    c.height = Math.max(1, Math.ceil(h * scale));
    const g = penOf(c)!;
    g.scale(scale, scale);
    return [c, g];
}
const box = (g: Pen, c: string, x: number, y: number, w: number, h: number) => { g.fillStyle = c; g.fillRect(x, y, w, h); };
const disc = (g: Pen, c: string, x: number, y: number, r: number) => { g.fillStyle = c; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };
const cap = (g: Pen, c: string, x: number, y: number, r: number) => { g.fillStyle = c; g.beginPath(); g.arc(x, y, r, Math.PI, 0); g.fill(); };
const round = (g: Pen, c: string, x: number, y: number, w: number, h: number, r: number | number[]) => { g.fillStyle = c; g.beginPath(); g.roundRect(x, y, w, h, r); g.fill(); };
const shape = (g: Pen, c: string, ...p: number[]) => { g.fillStyle = c; g.beginPath(); for (let i = 0; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]); g.closePath(); g.fill(); };
const of = <T,>(list: readonly T[], n: number) => list[n % list.length];

export const seedOf = (id: string) => {
    let h = 2166136261;
    for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
    return ((h ^ (h >>> 13)) >>> 0) >>> 2;
};

export type Arms = 'bag' | 'down' | 'up';
/** (x, y) is where the feet are. The same seed is always the same person. */
export function person(g: Pen, seed: number, x: number, y: number, height: number, arms: Arms) {
    const coat = of(COAT, seed), skin = of(SKIN, seed >> 3), hair = of(HAIR, seed >> 5), other = of(COAT, seed + 3), kind = (seed >> 2) % 6;
    g.save();
    g.translate(x, y);
    g.scale(height / 40, height / 40);
    if (arms === 'bag') {
        g.strokeStyle = INK; g.lineWidth = 1.4; g.strokeRect(11.2, -14, 5, 4);
        round(g, of(BAG, seed >> 4), 8, -11, 11.5, 11, 1.5);
        box(g, 'rgba(255,255,255,.35)', 8, -7.4, 11.5, 1.6);
    }
    box(g, INK, -4.6, -10, 3.8, 10); box(g, INK, 0.8, -10, 3.8, 10);
    const long = kind === 1 || kind === 4;
    shape(g, coat, -5.6, -27, 5.6, -27, long ? 8.4 : 6.6, long ? -5 : -9, long ? -8.4 : -6.6, long ? -5 : -9);
    round(g, coat, -6.8, -27.6, 13.6, 9, 3.6);
    g.strokeStyle = coat; g.lineWidth = 3.4; g.lineCap = 'round';
    if (arms === 'bag') { g.beginPath(); g.moveTo(5.6, -24.5); g.lineTo(11.6, -15); g.stroke(); }
    if (arms === 'up') {
        g.beginPath(); g.moveTo(-5.4, -25); g.lineTo(-8.6, -36); g.moveTo(5.4, -25); g.lineTo(8.6, -36); g.stroke();
        disc(g, skin, -8.8, -38, 1.9); disc(g, skin, 8.8, -38, 1.9);
    }
    if (kind === 2 || kind === 5) box(g, other, -4.4, -28.2, 8.8, 3);
    if (kind === 1) round(g, hair, -6.4, -38.6, 12.8, 13, 5);
    box(g, skin, -1.9, -30, 3.8, 4); disc(g, skin, 0, -33, 5);
    if (kind === 0 || kind === 4) cap(g, hair, 0, -34, 5.4);
    if (kind === 1) cap(g, hair, 0, -34, 5.6);
    if (kind === 2) { box(g, hair, -5.2, -36, 10.4, 3); round(g, coat, -4.6, -41, 9.2, 5.6, 1.6); box(g, coat, -7.6, -36.6, 15.2, 1.9); }
    if (kind === 3) { g.fillStyle = hair; g.beginPath(); g.arc(0, -32.6, 5, 0.1, Math.PI - 0.1); g.fill(); }
    if (kind === 4) disc(g, hair, 0, -40.2, 2.9);
    if (kind === 5) { cap(g, other, 0, -34.4, 5.5); disc(g, PALE, 0, -40.4, 1.7); }
    g.restore();
}

/** A lit room through its window, with whoever sleeps there */
export function room(g: Pen, w: number, h: number, decor: number, seeds: number[]) {
    const a = '#e6a548', b = '#f2bd58';
    g.save(); g.beginPath(); g.rect(0, 0, w, h); g.clip();
    box(g, LIT, 0, 0, w, h);
    if (decor === 0) { box(g, b, 0, 0, w * 0.14, h); box(g, b, w * 0.86, 0, w * 0.14, h); }
    if (decor === 1) { box(g, a, w * 0.1, h * 0.14, w * 0.24, h * 0.24); box(g, PALE, w * 0.14, h * 0.18, w * 0.16, h * 0.16); }
    if (decor === 2) { box(g, a, w * 0.82, h * 0.38, w * 0.05, h); shape(g, PALE, w * 0.72, h * 0.4, w * 0.97, h * 0.4, w * 0.91, h * 0.18, w * 0.78, h * 0.18); }
    if (decor === 3) box(g, b, 0, h * 0.56, w, h);
    if (decor === 4) {
        g.fillStyle = '#4c8a54';
        for (const [x, y] of [[0.12, 0.5], [0.2, 0.4], [0.08, 0.66], [0.24, 0.62]]) { g.beginPath(); g.ellipse(w * x, h * y, w * 0.05, h * 0.15, x * 9 - 1, 0, 7); g.fill(); }
        box(g, '#a5432f', w * 0.08, h * 0.76, w * 0.18, h);
    }
    if (decor === 5) box(g, b, 0, 0, w, h * 0.2);
    const n = seeds.length, H = Math.min(h * 1.62, w * 1.9), gap = Math.min(w / (n + 0.15), H * 0.46);
    seeds.forEach((s, i) => { const k = i > 1 ? 0.78 : 1; person(g, s, w / 2 + (i - (n - 1) / 2) * gap, h + H * 0.42 * k, H * k, 'down'); });
    g.restore();
}

export interface House { w: number; cols: number; rows: number; rowH: number; ground: number; winW: number; winH: number; wide: boolean }
/** Left and top of a window, counted from the top left of the walls */
export const windowIn = (h: House, i: number): [number, number] => {
    const cw = h.w / h.cols;
    return [(i % h.cols) * cw + (cw - h.winW) / 2, (h.rows - 1 - Math.floor(i / h.cols)) * h.rowH + (h.rowH - h.winH) * 0.5];
};

/** Walls, windows without light, and the ground floor. The roof is a thing of its own. */
export function walls(h: House, scale: number, t: Tone, margin: number): HTMLCanvasElement {
    const { w, cols, rows, rowH, ground, winW, winH, wide } = h, top = rows * rowH, cw = w / cols, wing = Math.round(cols * 0.3), bay = cols - 2 * wing;
    const [c, g] = sheet(w + 2 * margin, top + ground, scale);
    g.translate(margin, 0);
    box(g, C.wall[t], 0, 0, w, top);
    // The middle steps forward
    box(g, C.shade[t], cw * wing - 4, 0, cw * bay + 12, top); box(g, C.bay[t], cw * wing - 4, 0, cw * bay + 8, top);
    const q = Math.max(3, cw * 0.13);
    for (const x of [0, w - q]) for (let y = 0, k = 0; y < top; y += rowH / 2, k++) box(g, C.trim[t], k % 2 && x ? x + q * 0.35 : x, y + 1, k % 2 ? q * 0.65 : q, rowH / 2 - 2);
    for (let i = 0; i < cols * rows; i++) {
        const [x, y] = windowIn(h, i), e = Math.max(1.3, winW * 0.07), sh = cw * 0.11;
        if (wide) for (const s of [x - e - sh - 1, x + winW + e + 1]) { box(g, C.shutter[t], s, y - e, sh, winH + e); for (let k = 1; k < 5; k++) box(g, C.shade[t], s, y - e + (winH + e) * k / 5, sh, 1); }
        box(g, C.shade[t], x - e, y - e, winW + 2 * e, winH + 3.4 * e);
        box(g, C.trim[t], x - e, y - e, winW + 2 * e, winH + 2 * e);
        box(g, C.glass[t], x, y, winW, winH);
        shape(g, 'rgba(255,255,255,.09)', x + winW * 0.5, y, x + winW * 0.85, y, x + winW * 0.42, y + winH, x + winW * 0.08, y + winH);
        // Balconies in the middle, a sill everywhere else
        const col = i % cols;
        if (col >= wing && col < wing + bay) { box(g, C.trim[t], x - 2.4 * e, y + winH + 0.2 * e, winW + 4.8 * e, 1.7 * e); }
        else box(g, C.trim[t], x - 1.8 * e, y + winH + 0.4 * e, winW + 3.6 * e, 1.4 * e);
    }
    for (const r of [2, 6]) { box(g, C.trim[t], 0, r * rowH - 1.5, w, 3); box(g, C.shade[t], 0, r * rowH + 1.5, w, 1.5); }
    box(g, C.trim[t], -margin * 0.3, -1, w + margin * 0.6, 4);
    // Ground floor
    box(g, C.base[t], -4, top, w + 8, ground); box(g, C.trim[t], -8, top - 2, w + 16, Math.max(4, ground * 0.09));
    const door = cw * 1.8, arches = Math.max(1, Math.round(cols * 0.4)), side = (w / 2 - door * 0.8) / arches;
    for (const s of [-1, 1]) for (let j = 0; j < arches; j++) {
        const cx = w / 2 + s * (door * 0.8 + side * (j + 0.45)), a = side * 0.6, b = ground * 0.62, y = top + ground * 0.3;
        round(g, C.trim[t], cx - a / 2 - 3, y - 3, a + 6, b + 3, [a / 2, a / 2, 0, 0]);
        g.save(); g.beginPath(); g.roundRect(cx - a / 2, y, a, b, [a / 2, a / 2, 0, 0]); g.clip();
        box(g, '#f0b252', cx - a / 2, y, a, b);
        if (j % 2) { disc(g, PALE, cx, y + b * 0.42, a * 0.13); box(g, '#c97f3b', cx - 1, y + b * 0.42, 2, b); box(g, '#c97f3b', cx - a * 0.36, y + b * 0.66, a * 0.72, b); }
        else { shape(g, '#d18743', cx - a / 2, y, cx - a * 0.1, y, cx - a / 2, y + b * 0.85); shape(g, '#d18743', cx + a / 2, y, cx + a * 0.1, y, cx + a / 2, y + b * 0.85); }
        g.restore();
    }
    const m = w / 2, d = door / 2;
    box(g, C.trim[t], m - d * 0.84, top + ground * 0.2, d * 1.68, ground); box(g, LIT, m - d * 0.7, top + ground * 0.34, d * 1.4, ground);
    for (const x of [-0.7, -0.05, 0.6]) box(g, '#8c4b2d', m + d * x, top + ground * 0.34, d * 0.1, ground);
    // Striped awning
    const n = 9, aw = d * 2.7, ay = top + ground * 0.02, ah = ground * 0.36;
    for (let k = 0; k < n; k++) {
        const x = (v: number, s: number) => m + (v / n - 0.5) * aw * s;
        shape(g, k % 2 ? PALE : '#d23b4e', x(k, 0.86), ay, x(k + 1, 0.86), ay, x(k + 1, 1), ay + ah * 0.72, x(k, 1), ay + ah * 0.72);
        g.beginPath(); g.arc((x(k, 1) + x(k + 1, 1)) / 2, ay + ah * 0.72, aw / n / 2, 0, Math.PI); g.fill();
    }
    return c;
}

export const roofMargin = (w: number) => Math.round(w * 0.045);
/** Lies on the walls or on whoever stands on them, and carries the number */
export function roof(w: number, h: number, scale: number, t: Tone): HTMLCanvasElement {
    const m = roofMargin(w), [c, g] = sheet(w + 2 * m, h, scale), e = h * 0.13, slope = w * 0.05, W = w + 2 * m;
    shape(g, C.roof[t], m * 0.7, h - e, m + slope, 0, m + w - slope, 0, W - m * 0.7, h - e);
    // Slates
    g.strokeStyle = C.roofLine[t]; g.lineWidth = Math.max(1, h * 0.014); g.beginPath();
    for (let r = 1; r < 6; r++) { const y = (h - e) * r / 6, x = m + slope - (slope + m * 0.3) * r / 6; g.moveTo(x, y); g.lineTo(W - x, y); }
    for (let r = 0; r < 6; r++) for (let x = m + slope + (r % 2) * h * 0.12; x < m + w - slope; x += h * 0.24) { g.moveTo(x, (h - e) * r / 6); g.lineTo(x, (h - e) * (r + 1) / 6); }
    g.stroke();
    box(g, C.trim[t], m + slope - 4, 0, w - 2 * slope + 8, Math.max(3, h * 0.05));
    // Round windows
    for (const x of w > h * 5 ? [0.13, 0.24, 0.76, 0.87] : w > h * 3.4 ? [0.15, 0.85] : []) { const cx = m + w * x, cy = h * 0.5, r = h * 0.17; disc(g, C.trim[t], cx, cy, r * 1.3); disc(g, '#f0b252', cx, cy, r); box(g, C.trim[t], cx - r, cy - 1, 2 * r, 2); box(g, C.trim[t], cx - 1, cy - r, 2, 2 * r); }
    // The board for the number
    const bw = Math.max(w * 0.4, h * 1.9);
    round(g, C.trim[t], W / 2 - bw / 2 - 5, h * 0.08, bw + 10, h * 0.76, 5); round(g, '#c22f46', W / 2 - bw / 2, h * 0.08 + 5, bw, h * 0.76 - 10, 3);
    // The eaves
    box(g, C.trim[t], 0, h - e, W, e * 0.62); box(g, C.shade[t], m * 0.5, h - e * 0.38, W - m, e * 0.38);
    return c;
}

/** Sea, land, pavement and road. The sky is a plain colour behind it. */
export function scenery(W: number, H: number, y: { horizon: number; ground: number; pave: number }, left: number, right: number, unit: number, scale: number, t: Tone, coast: boolean): HTMLCanvasElement {
    const [c, g] = sheet(W, H, scale), { horizon, ground, pave } = y;
    // A headland with a lighthouse
    const hill = (x: number, w: number, h: number, colour: string) => { g.fillStyle = colour; g.beginPath(); g.moveTo(x - w / 2, horizon + 2); g.bezierCurveTo(x - w * 0.28, horizon - h * 0.3, x - w * 0.2, horizon - h, x, horizon - h); g.bezierCurveTo(x + w * 0.16, horizon - h, x + w * 0.24, horizon - h * 0.4, x + w / 2, horizon + 2); g.fill(); };
    if (coast) {
        hill(right + 150 * unit, 620 * unit, 120 * unit, C.far[t]);
        const lx = right + 62 * unit, ly = horizon - 92 * unit;
        shape(g, C.trim[t], lx - 8 * unit, ly, lx - 5.5 * unit, ly - 50 * unit, lx + 5.5 * unit, ly - 50 * unit, lx + 8 * unit, ly);
        box(g, '#d23b4e', lx - 7 * unit, ly - 26 * unit, 14 * unit, 11 * unit); box(g, LIT, lx - 4.5 * unit, ly - 61 * unit, 9 * unit, 11 * unit); cap(g, C.roof[t], lx, ly - 61 * unit, 7 * unit);
        hill(left * 0.05, 520 * unit, 92 * unit, C.far[t]);
    }
    // The promenade: a low wall, then hedges
    box(g, C.hill[t], 0, ground - 26 * unit, W, 30 * unit);
    for (let x = -10; x < W + 30; x += 46 * unit) disc(g, C.hill[t], x, ground - 24 * unit, 25 * unit);
    const palm = (x: number, h: number, lean: number) => {
        g.strokeStyle = C.trunk[t]; g.lineWidth = 8 * unit; g.lineCap = 'round'; g.beginPath(); g.moveTo(x, ground); g.quadraticCurveTo(x + lean * 0.2, ground - h * 0.6, x + lean, ground - h); g.stroke();
        g.fillStyle = C.palm[t];
        for (const a of [-2.9, -2.35, -1.85, -1.3, -0.75, -0.2, 0.25, 2.95]) {
            const L = 62 * unit, ex = x + lean + Math.cos(a) * L, ey = ground - h + Math.sin(a) * L * 0.62 + 20 * unit, mx = x + lean + Math.cos(a) * L * 0.5, my = ground - h + Math.sin(a) * L * 0.95 - 6 * unit;
            g.beginPath(); g.moveTo(x + lean, ground - h); g.quadraticCurveTo(mx, my - 8 * unit, ex, ey); g.quadraticCurveTo(mx, my + 11 * unit, x + lean, ground - h + 7 * unit); g.fill();
        }
    };
    if (coast) { palm(left - 62 * unit, 236 * unit, -22 * unit); palm(left - 118 * unit, 168 * unit, -30 * unit); palm(right + 74 * unit, 208 * unit, 24 * unit); palm(right + 158 * unit, 262 * unit, 16 * unit); }
    // Large slabs, the front ones larger, so that it is a pavement at first glance
    box(g, C.pave[t], 0, ground, W, pave);
    const rows = [0.24, 0.32, 0.44];
    let y0 = ground;
    rows.forEach((share, r) => {
        const h = pave * share, w = pave * (0.95 + r * 0.32);
        for (let k = -1, x = -w * (0.3 + 0.37 * r); x < W; k++, x += w) if ((k * 7 + r * 3) % 5 === 0) box(g, C.slab[t], x, y0, w, h);
        g.strokeStyle = C.joint[t]; g.lineWidth = Math.max(1, 1.5 * unit); g.beginPath();
        for (let x = -w * (0.3 + 0.37 * r); x < W; x += w) { g.moveTo(x, y0); g.lineTo(x, y0 + h); }
        g.moveTo(0, y0 + h); g.lineTo(W, y0 + h); g.stroke();
        y0 += h;
    });
    box(g, C.joint[t], 0, ground, W, Math.max(1.5, 2 * unit));
    box(g, C.curb[t], 0, ground + pave, W, 6 * unit); box(g, C.road[t], 0, ground + pave + 6 * unit, W, H);
    return c;
}

export function coach(w: number, h: number, scale: number, decks: number, seats: number): HTMLCanvasElement {
    const [c, g] = sheet(w + 10, h, scale), r = h * (decks > 1 ? 0.105 : 0.17), body = h - r * 1.1;
    round(g, '#f0ae35', 0, 0, w, body, [10, 16, 4, 4]); box(g, PALE, 0, body * (decks > 1 ? 0.5 : 0.74), w, 4); box(g, '#cd8522', 0, body - 7, w, 7);
    const sw = (w - 34) / seats, dh = body / (decks > 1 ? 2.15 : 1.35);
    for (let d = 0; d < decks; d++) for (let i = 0; i < seats; i++) box(g, INK, 8 + i * sw, 7 + d * dh, sw - 4, dh * 0.62);
    shape(g, '#bfe3e4', w - 22, 7, w - 3, 7, w - 1, 7 + dh * 0.7, w - 22, 7 + dh * 0.7);
    for (const x of [w * 0.16, w * 0.84]) { disc(g, '#17112a', x, h - r, r); disc(g, '#cdc1cd', x, h - r, r * 0.42); }
    disc(g, PALE, w - 4, body - 14, 4);
    return c;
}

/** The number on its board, in the middle of the roof */
export function number(g: Pen, m: number, top: number, h: number, sold: number) {
    const big = h * 0.6, small = h * 0.3, gap = h * 0.09, y = top + h * 0.67;
    g.fillStyle = '#fff'; g.textAlign = 'left'; g.textBaseline = 'alphabetic';
    g.font = `${big}px Hotel, sans-serif`; const a = g.measureText(String(sold)).width;
    g.font = `${small}px Hotel, sans-serif`; const b = g.measureText('sold').width, x = m - (a + gap + b) / 2;
    g.fillText('sold', x + a + gap, y);
    g.font = `${big}px Hotel, sans-serif`; g.fillText(String(sold), x, y);
}
