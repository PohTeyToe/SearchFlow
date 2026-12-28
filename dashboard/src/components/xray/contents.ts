import type { BookingValues } from '../../model';
import type { ScoreFactor } from '../../types';
import { objectFor } from './objects';
import { shortFact } from './reading';

/** A suitcase in its own units: lying on a wide screen, standing on a phone */
export interface Shape {
    w: number;
    h: number;
    body: { x: number; y: number; width: number; height: number };
    /** Middle of each of the five things, in the order they reach the light. No two reach it together. */
    slots: { x: number; y: number }[];
    /** Room for one thing, without its name */
    box: { w: number; h: number };
}
const bodyOf = (w: number, h: number, x: number) => ({ x, y: 46, width: w - 2 * x, height: h - 62 });
export const LYING: Shape = {
    w: 460, h: 312, body: bodyOf(460, 312, 20), box: { w: 108, h: 84 },
    slots: [{ x: 97, y: 221 }, { x: 163, y: 114 }, { x: 230, y: 221 }, { x: 297, y: 114 }, { x: 363, y: 221 }],
};
export const STANDING: Shape = {
    w: 340, h: 440, body: bodyOf(340, 440, 12), box: { w: 114, h: 92 },
    slots: [{ x: 83, y: 344 }, { x: 124, y: 122 }, { x: 170, y: 233 }, { x: 214, y: 344 }, { x: 259, y: 122 }],
};
export const LABEL = { size: 14.5, gap: 16 };

export interface Thing {
    id: string;
    label: string;
    /** What it does to the number, in log-odds */
    value: number;
}
export interface Placed extends Thing { x: number; y: number; w: number; h: number }

const REST = 'rest';
/** Besides the calendar */
const NAMED = 3;

/**
 * What lies in a case: the calendar, the three other facts that move the number most,
 * and one bag with the sum of all that is left. Together they are exactly what the model adds up.
 * They keep the model's own order, so bookings that are alike are packed alike. The calendar goes first.
 */
export function contentsOf(factors: ScoreFactor[], values: BookingValues): Thing[] {
    const [calendar, ...others] = factors;
    const most = [...others].sort((a, b) => Math.abs(b.value) - Math.abs(a.value)).slice(0, NAMED);
    const names = [calendar, ...most].map((f) => f.feature);
    const inside = factors.filter((f) => names.includes(f.feature));
    const left = factors.filter((f) => !names.includes(f.feature));
    return [
        ...inside.map(({ feature, value }) => ({ id: feature, label: shortFact(feature, values), value })),
        { id: REST, label: 'everything else', value: left.reduce((sum, f) => sum + f.value, 0) },
    ];
}

/** Three sizes, for a lot, some and a little. More would only be guessed at. */
const sizeOf = (value: number): number => (Math.abs(value) >= 0.9 ? 1 : Math.abs(value) >= 0.25 ? 0.84 : 0.5);

export function lay(things: Thing[], { slots, box }: Shape, size = sizeOf): Placed[] {
    return things.map((thing, i) => {
        const { w, h } = objectFor(thing.id);
        const scale = Math.min(box.w / w, box.h / h) * size(thing.value);
        const { x, y } = slots[i];
        // Everything in a row stands on the same line
        return { ...thing, x, y: y + (box.h - h * scale) / 2, w: w * scale, h: h * scale };
    });
}

export interface Load { base: number; chance: number; things: readonly Placed[] }
const logistic = (margin: number) => 1 / (1 + Math.exp(-margin));

/** How many things have crossed the light. Each counts at once, with its middle. */
export const countedAt = (things: readonly Placed[], passed: number) => things.filter((t) => t.x <= passed).length;

/** The model's sum over the things that have crossed so far */
export function chanceAfter({ base, chance, things }: Load, counted: number) {
    if (counted >= things.length) return chance;
    return logistic(things.slice(0, counted).reduce((sum, t) => sum + t.value, Math.log(base / (1 - base))));
}
