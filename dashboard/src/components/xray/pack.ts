import type { ScoreFactor } from '../../types';
import { objectFor } from './objects';

/** A suitcase in its own units: lying on a wide screen, standing on a phone */
export interface Shape {
    w: number;
    h: number;
    body: { x: number; y: number; width: number; height: number };
    /** Where things can lie inside it */
    inside: { left: number; right: number; top: number; bottom: number };
}
const shape = (w: number, h: number, x: number, top: number): Shape => {
    const body = { x, y: top, width: w - 2 * x, height: h - top - 16 };
    return { w, h, body, inside: { left: x + 18, right: w - x - 18, top: top + 20, bottom: top + body.height - 14 } };
};
export const LYING = shape(460, 312, 20, 46);
export const STANDING = shape(340, 440, 12, 46);

/** Area per unit of log-odds. The same for every booking, so a thing twice the size pushes twice as hard. */
const AREA = 13500;
/** Beyond these a thing would hide the rest, or be too small to touch */
const MAX_AREA = 19000;
const MIN_AREA = 1150;
/** Free space around every thing */
const GAP = 7;
/** Only the strongest few say what they are. The rest say it when touched. */
export const NAMED = 5;
/** Below this a thing is smaller than its own name */
const NAMED_AREA = 2400;
export const LABEL = { size: 14, height: 18 };
const widthOf = (text: string) => text.length * LABEL.size * 0.56;

export interface Placed {
    factor: ScoreFactor;
    /** Middle of the thing */
    x: number;
    y: number;
    w: number;
    h: number;
    /** Written under it */
    label?: string;
}

interface Box { factor: ScoreFactor; w: number; h: number; label?: string }

/** Puts boxes on the lowest free spot, one after the other. Returns nothing when they do not fit. */
function fill(boxes: Box[], { left, right, top, bottom }: Shape['inside'], scale: number): Placed[] | undefined {
    // The outline of what is already there: from x on, everything below y is taken
    let line = [{ x: left, y: bottom }];
    const placed: Placed[] = [];
    for (const { factor, label, ...box } of boxes) {
        const w = box.w * scale;
        const h = box.h * scale;
        const wide = Math.max(w, label ? widthOf(label) : 0);
        const high = h + (label ? LABEL.height : 0);
        const need = wide + GAP;
        let best: { x: number; y: number } | undefined;
        for (const { x } of line) {
            if (x + need > right + GAP + 0.01) continue;
            const y = Math.min(...line.filter((s, i) => s.x < x + need - 0.01 && (line[i + 1]?.x ?? right + GAP) > x + 0.01).map((s) => s.y));
            if (y - high < top) continue;
            if (!best || y > best.y + 0.01) best = { x, y };
        }
        if (!best) return undefined;
        const { x, y } = best;
        placed.push({ factor, label, x: x + wide / 2, y: y - high + h / 2, w, h });
        const end = x + need;
        const after = line.filter((s) => s.x <= end).at(-1)!;
        line = [...line.filter((s) => s.x < x), { x, y: y - high - GAP }, ...(end < right ? [{ x: end, y: after.y }] : []), ...line.filter((s) => s.x > end)];
    }
    return placed;
}

interface Options {
    shape?: Shape;
    /** Drawn area per unit of push */
    area?: number;
    label?: (feature: string) => string;
}
export interface Packing { scale: number; things: Placed[] }

const sizeOf = (factor: ScoreFactor, area: number) => {
    const { w, h } = objectFor(factor.feature);
    const drawn = Math.min(MAX_AREA, Math.max(MIN_AREA, Math.abs(factor.value) * area));
    const scale = Math.sqrt(drawn / (w * h));
    return { w: w * scale, h: h * scale, drawn };
};

/** The same mixed-up orders every time: numbers between 0 and 1 from a small generator */
function dice(seed: number) {
    let state = seed * 7919 + 1;
    return () => (state = (state * 48271) % 2147483647) / 2147483647;
}
const TRIES = 26;

/**
 * Packs the reasons without letting any two touch. It tries a few orders, heavy things first on the whole,
 * and keeps the one that lets everything be drawn largest.
 */
export function packBag(factors: ScoreFactor[], { shape: { inside } = LYING, area = AREA, label }: Options = {}): Packing {
    const boxes = [...factors]
        .sort((a, b) => Math.abs(b.value) - Math.abs(a.value))
        .map((factor, i): Box => {
            const { w, h, drawn } = sizeOf(factor, area);
            return { factor, w, h, label: i < NAMED && drawn >= NAMED_AREA ? label?.(factor.feature) : undefined };
        });
    let best: Packing = { scale: 0, things: [] };
    for (let n = 0; n < TRIES; n++) {
        const roll = dice(n);
        const order = n === 0 ? boxes : boxes.map((box, i) => ({ box, at: i + roll() * 9 })).sort((a, b) => a.at - b.at).map(({ box }) => box);
        let low = best.scale;
        let high = 1.15;
        // Not better than the best so far: on to the next order
        const first = fill(order, inside, low + 0.02);
        if (!first) continue;
        best = { scale: low += 0.02, things: first };
        while (high - low > 0.02) {
            const middle = (low + high) / 2;
            const placed = fill(order, inside, middle);
            if (placed) best = { scale: low = middle, things: placed };
            else high = middle;
        }
    }
    best.things.sort((a, b) => Math.abs(b.factor.value) - Math.abs(a.factor.value));
    // The strongest reason lies in the half that goes through first
    const middle = (inside.left + inside.right) / 2;
    if (best.things[0]?.x > middle) best.things = best.things.map((thing) => ({ ...thing, x: 2 * middle - thing.x }));
    return best;
}

/** After a change every thing stays where it lies and only swells or shrinks. The changed one may cover others, as in a real X-ray. */
export function swell({ scale, things }: Packing, factors: ScoreFactor[], changed: string[], { shape: { inside } = LYING, area = AREA, label }: Options = {}): Placed[] {
    const next = things.map(({ x, y, h, label: named, factor: old }): Placed => {
        const factor = factors.find((f) => f.feature === old.feature)!;
        const size = sizeOf(factor, area);
        const w = size.w * scale;
        const tall = size.h * scale;
        const text = named || changed.includes(old.feature) ? label?.(old.feature) : undefined;
        const half = Math.max(w, text ? widthOf(text) : 0) / 2;
        return {
            factor, w, h: tall, label: text,
            x: Math.min(inside.right - half, Math.max(inside.left + half, x)),
            y: Math.max(inside.top + tall / 2, y + h / 2 - tall / 2),
        };
    });
    return next.sort((a, b) => Number(changed.includes(a.factor.feature)) - Number(changed.includes(b.factor.feature)));
}
