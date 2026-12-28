import { calendarSize, DAYS, effectOf, type Fact } from './contents';
import { objectFor } from './objects';

/** Where one thing stands: its middle, the line it stands on, and the room for its drawing */
export interface Slot { x: number; foot: number; w: number; h: number; letters: number }
/** A suitcase in its own units, and what fits where */
export interface Shape {
    w: number;
    h: number;
    body: { x: number; y: number; width: number; height: number };
    /** The calendar, three facts and everything else, in the order they come through */
    slots: Slot[];
    /** Text size */
    text: number;
}

/** In pixels. Nothing in a case is written smaller. */
const READABLE = 13;
export const LINE = 1.09;
/** The tags with the answers hang over the rim down to here */
export const RIM = 17;
/** Average width of a letter, for a text of size 1 */
export const LETTER = 0.54;

/** `unit` is how many pixels one of the units will be. A standing case has three rows, a lying one two. */
export function shapeOf(w: number, h: number, unit: number, standing: boolean): Shape {
    const x = standing ? 12 : 20;
    const body = { x, y: 46, width: w - 2 * x, height: h - 62 };
    const text = Math.max(standing ? Math.min(21, h / 27) : 15, READABLE / unit);
    const top = body.y + RIM + 5;
    const room = body.y + body.height - 9 - top;
    const line = text * LINE;
    const letters = (width: number) => Math.floor(width / (text * LETTER));
    if (standing) {
        // Names and effects may take two lines each, the middle one stands alone
        const words = [4, 2, 4].map((n) => n * line + 4);
        const left = Math.max(80, room - words[0] - words[1] - words[2] - 10);
        const small = Math.min(64, left * 0.24);
        const large = Math.min(122, left * 0.52);
        const upper = top + small;
        const middle = upper + words[0] + 5 + small;
        const lower = middle + words[1] + 5 + large;
        return {
            w, h, body, text,
            slots: [
                { x: 84, foot: lower, w: 106, h: large, letters: letters(128) },
                { x: 122, foot: upper, w: 66, h: small, letters: letters(130) },
                { x: 170, foot: middle, w: 74, h: small, letters: letters(280) },
                { x: 218, foot: lower, w: 66, h: small * 1.15, letters: letters(128) },
                { x: 258, foot: upper, w: 70, h: small, letters: letters(130) },
            ],
        };
    }
    const words = 2 * line + 5;
    const left = Math.max(70, room - 2 * words - 8);
    const small = Math.min(48, left * 0.31);
    const large = Math.min(108, left * 0.69);
    const upper = top + small;
    const lower = upper + words + 8 + large;
    const start = body.x + 6;
    const cell = (body.width - 12) / 3;
    const slot = (n: number, foot: number, width: number, height: number) => ({ x: start + cell * n, foot, w: width, h: height, letters: letters(cell - 4) });
    return {
        w, h, body, text,
        slots: [slot(0.5, lower, 124, large), slot(1, upper, 76, small), slot(1.5, lower, 76, small * 1.15), slot(2, upper, 76, small), slot(2.5, lower, 76, small * 1.15)],
    };
}
export const LYING = shapeOf(500, 312, 1, false);

const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n));
/** The largest case for this much room */
export function shapeFor(room: { w: number; h: number }, phone: boolean) {
    if (phone || room.h > room.w * 1.05) {
        const unit = Math.min(room.w / 340, room.h / 400, 1.5);
        return { unit, shape: shapeOf(340, clamp(room.h / unit, 400, 640), unit, true) };
    }
    const unit = Math.min(room.w / 500, room.h / 312, 2);
    // In a small one the text is larger, and so the case is wider
    const wide = 56 + 18.5 * 3 * LETTER * Math.max(15, READABLE / unit);
    return { unit, shape: shapeOf(clamp(wide, 500, Math.max(500, room.w / unit)), 312, unit, false) };
}

export const drawnAt = ({ id }: Pick<Fact, 'id'>, { w, h }: Slot, days: number) => {
    const object = objectFor(id);
    const scale = Math.min(w / object.w, h / object.h) * (id === DAYS ? calendarSize(days) : 1);
    return { scale, w: object.w * scale, h: object.h * scale };
};
/** Up to where each thing reaches across the case, with its words. Only then can it be read, and only then it counts. */
export function reachOf(facts: Fact[], { slots, text }: Shape, days: number): number[] {
    let last = 0;
    return facts.map((fact, i) => {
        const { x, letters } = slots[i];
        const words = [...inLines(fact.label, letters), ...inLines(effectOf(fact.value), letters)];
        const half = Math.max(drawnAt(fact, slots[i], days).w, Math.max(...words.map((w) => w.length)) * text * LETTER) / 2;
        // One after the other, also where a short one stands above a long one
        return last = Math.max(last + 12, x + half);
    });
}

/** Text in two lines, if it has more letters than there is room for */
export function inLines(text: string, letters: number): string[] {
    if (text.length <= letters) return [text];
    // "raises it a lot" breaks before how much
    const how = text.indexOf(' it a ');
    if (how > 0) return [text.slice(0, how + 3), text.slice(how + 4)];
    const cuts = [...text.matchAll(/[ -]/g)].map((m) => m.index + 1);
    if (!cuts.length) return [text];
    const best = cuts.reduce((a, b) => (Math.abs(b - text.length / 2) < Math.abs(a - text.length / 2) ? b : a));
    return [text.slice(0, best).trim(), text.slice(best)];
}
