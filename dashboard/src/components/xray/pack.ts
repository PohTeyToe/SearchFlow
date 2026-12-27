import type { ScoreFactor } from '../../types';
import { objectFor } from './objects';

/** The drawing board of one suitcase, in its own units */
export const BAG = { w: 460, h: 312 };
/** Where things can lie inside it */
export const INSIDE = { left: 38, right: 422, top: 66, bottom: 284 };

/** Area per unit of log-odds. The same for every booking, so a thing twice the size pushes twice as hard. */
const AREA = 13500;
/** Beyond these a thing would hide the rest, or be too small to touch */
const MAX_AREA = 19000;
const MIN_AREA = 1150;
/** Free space around every thing. Leaves room for the mark around the chosen one. */
const GAP = 9;

export interface Placed {
    factor: ScoreFactor;
    /** Middle of the thing */
    x: number;
    y: number;
    w: number;
    h: number;
}

interface Box { factor: ScoreFactor; w: number; h: number }

/** Puts boxes on the lowest free spot, one after the other. Returns nothing when they do not fit. */
function fill(boxes: Box[], left: number, right: number, scale: number): Placed[] | undefined {
    // The outline of what is already there: from x on, everything below y is taken
    let line = [{ x: left, y: INSIDE.bottom }];
    const placed: Placed[] = [];
    for (const { factor, ...box } of boxes) {
        const w = box.w * scale;
        const h = box.h * scale;
        const need = w + GAP;
        let best: { x: number; y: number } | undefined;
        for (const { x } of line) {
            if (x + need > right + GAP + 0.01) continue;
            const y = Math.min(...line.filter((s, i) => s.x < x + need - 0.01 && (line[i + 1]?.x ?? right + GAP) > x + 0.01).map((s) => s.y));
            if (y - h < INSIDE.top) continue;
            if (!best || y - h > best.y - h + 0.01) best = { x, y };
        }
        if (!best) return undefined;
        const { x, y } = best;
        placed.push({ factor, x: x + w / 2, y: y - h / 2, w, h });
        const end = x + need;
        const after = line.filter((s) => s.x <= end).at(-1)!;
        line = [...line.filter((s) => s.x < x), { x, y: y - h - GAP }, ...(end < right ? [{ x: end, y: after.y }] : []), ...line.filter((s) => s.x > end)];
    }
    return placed;
}

const boxOf = (factor: ScoreFactor, perUnit: number): Box => {
    const { w, h } = objectFor(factor.feature);
    const area = Math.min(MAX_AREA, Math.max(MIN_AREA, Math.abs(factor.value) * perUnit));
    const scale = Math.sqrt(area / (w * h));
    return { factor, w: w * scale, h: h * scale };
};

/**
 * Packs the reasons without letting any two touch: what raises the risk on the left, what lowers it on the right.
 * `order` is the order of the untouched booking, so changing one thing moves the others as little as possible.
 */
export function packBag(factors: ScoreFactor[], { order = [], perUnit = AREA }: { order?: string[]; perUnit?: number } = {}): Placed[] {
    const rank = (f: ScoreFactor) => (order.includes(f.feature) ? order.indexOf(f.feature) : 0);
    const sorted = [...factors].sort((a, b) => rank(a) - rank(b) || Math.abs(b.value) - Math.abs(a.value));
    const up = sorted.filter((f) => f.value >= 0).map((f) => boxOf(f, perUnit));
    const down = sorted.filter((f) => f.value < 0).map((f) => boxOf(f, perUnit));
    const area = (boxes: Box[]) => boxes.reduce((sum, b) => sum + (b.w + GAP) * (b.h + GAP), 0);
    const width = INSIDE.right - INSIDE.left;
    const fair = area(up) / Math.max(1, area(up) + area(down));

    for (let scale = 1; scale > 0.2; scale *= 0.95) {
        for (const lean of [0, 0.05, -0.05, 0.1, -0.1, 0.16, -0.16, 0.24, -0.24]) {
            const share = down.length === 0 ? 1 : up.length === 0 ? 0 : Math.min(0.88, Math.max(0.12, fair + lean));
            const middle = INSIDE.left + width * share;
            const left = fill(up, INSIDE.left, middle - (down.length ? GAP : 0), scale);
            const right = left && fill(down, middle + (up.length ? GAP : 0), INSIDE.right, scale);
            if (left && right) return [...left, ...right].sort((a, b) => Math.abs(b.factor.value) - Math.abs(a.factor.value));
        }
    }
    return [];
}
