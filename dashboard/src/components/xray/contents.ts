import { bookings, type Booking, type BookingValues } from '../../model';
import type { ScoreFactor } from '../../types';
import { shortFact } from './reading';

const placeOf = (b: Booking) => Number(b.id.replace(/\D/g, ''));
/** In the order of the names. The first six are picked examples, the rest a random draw. */
export const SUITCASES: readonly Booking[] = [...bookings].sort((a, b) => placeOf(a) - placeOf(b));

/** Two of the picked ones hold the same as the one before them. By their line in the source file. */
export const LIKE_THE_LAST: Record<number, string> = {
    25334: 'To the computer, the same trip, but booked 15 days ahead, not 315.',
    1260: 'To the computer, exactly the same as the last one.',
};

/** A suitcase in its own units: lying on a wide screen, standing on a phone */
export interface Shape {
    w: number;
    h: number;
    body: { x: number; y: number; width: number; height: number };
    /** Middle of each of the four facts, in the order they come through. No two come together. */
    slots: { x: number; y: number }[];
    /** Every drawing gets the same room, because its size means nothing */
    box: { w: number; h: number };
    /** Names in two lines, for want of width */
    narrow: boolean;
    /** Size of the names */
    label: number;
}
const bodyOf = (w: number, h: number, x: number) => ({ x, y: 46, width: w - 2 * x, height: h - 62 });
export const LYING: Shape = {
    w: 460, h: 312, body: bodyOf(460, 312, 20), box: { w: 78, h: 66 }, narrow: false, label: 15.5,
    slots: [{ x: 98, y: 222 }, { x: 178, y: 110 }, { x: 274, y: 222 }, { x: 354, y: 110 }],
};
export const STANDING: Shape = {
    w: 340, h: 440, body: bodyOf(340, 440, 12), box: { w: 88, h: 78 }, narrow: true, label: 20,
    slots: [{ x: 84, y: 300 }, { x: 112, y: 116 }, { x: 226, y: 300 }, { x: 254, y: 116 }],
};

/** In a small picture the names keep a size that can be read */
const READABLE = 12.5;
export const drawnAt = (shape: Shape, unit: number): Shape => {
    if (shape.label * unit >= READABLE - 0.5) return shape;
    if (shape.narrow) return { ...shape, label: READABLE / unit };
    return { ...shape, narrow: true, label: READABLE / unit, box: { w: 72, h: 54 }, slots: shape.slots.map(({ x, y }) => ({ x, y: y - 11 })) };
};

export interface Fact {
    id: string;
    label: string;
    /** Makes canceling more likely */
    up: boolean;
}

/** Besides the days booked ahead */
const OTHERS = 3;

/**
 * What the X-ray shows: the days booked ahead and the three other facts that count most, out of all the model looks at.
 * They keep the model's own order, so bookings that are alike are packed alike.
 */
export function factsOf(factors: ScoreFactor[], values: BookingValues): Fact[] {
    const [days, ...rest] = factors;
    const most = new Set([days, ...[...rest].sort((a, b) => Math.abs(b.value) - Math.abs(a.value)).slice(0, OTHERS)]);
    return factors.filter((f) => most.has(f)).map(({ feature, value }) => ({ id: feature, label: shortFact(feature, values), up: value >= 0 }));
}

/** How many facts have come through, each once its drawing has */
export const throughAt = ({ slots, box }: Shape, passed: number) => slots.filter(({ x }) => x + box.w / 2 <= passed).length;
