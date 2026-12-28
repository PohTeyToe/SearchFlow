/** A suitcase in its own units, and where the four facts lie in it */
export interface Shape {
    w: number;
    h: number;
    body: { x: number; y: number; width: number; height: number };
    /** Middle of each drawing, in the order they come through. No two come together. */
    slots: { x: number; y: number }[];
    /** Room for one drawing */
    box: { w: number; h: number };
    /** Text in two lines, for want of width */
    narrow: boolean;
    /** Text sizes: the fact, and what it does */
    label: number;
    effect: number;
}

/** In pixels. Nothing in a case is written smaller. */
const READABLE = 12.5;
const LINE = 1.12;
export const linesOf = (narrow: boolean) => (narrow ? 2 : 1);

/** `unit` is how many pixels one of the units will be */
export function shapeOf(w: number, h: number, unit: number, narrow: boolean): Shape {
    const x = narrow ? 12 : 20;
    const body = { x, y: 46, width: w - 2 * x, height: h - 62 };
    const label = Math.max(narrow ? Math.min(21, h / 21) : 15.5, READABLE / unit);
    const effect = Math.max(narrow ? Math.min(20, h / 21) : 14, READABLE / unit);
    // Two rows of two, the upper one a little further right
    const top = body.y + 18;
    const row = (body.y + body.height - 10 - top) / 2;
    const text = (label + effect) * LINE * linesOf(narrow) + 4;
    const box = { w: narrow ? 92 : 84, h: Math.min(narrow ? 86 : 64, row - text - 4) };
    const shift = narrow ? 24 : 72;
    const left = body.x + (narrow ? 2 : 8);
    const cell = (body.width - (left - body.x) * 2 - shift) / 2;
    const y = (n: number) => top + row * n + (row - box.h - text) / 2 + box.h / 2;
    return {
        w, h, body, box, narrow, label, effect,
        slots: [
            { x: left + cell / 2, y: y(1) },
            { x: left + cell / 2 + shift, y: y(0) },
            { x: left + cell * 1.5, y: y(1) },
            { x: left + cell * 1.5 + shift, y: y(0) },
        ],
    };
}
export const LYING = shapeOf(460, 312, 1, false);

const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n));
/** The largest case for this much room */
export function shapeFor(room: { w: number; h: number }, phone: boolean) {
    if (phone || room.h > room.w * 1.05) {
        const unit = Math.min(room.w / 340, room.h / 340, 1.2);
        return { unit, shape: shapeOf(340, clamp(room.h / unit, 340, 500), unit, true) };
    }
    const unit = Math.min(room.w / 460, room.h / 312, 1.7);
    // In a small one the text is larger, and so the case is wider
    const wide = 136 + 20.4 * Math.max(15.5, READABLE / unit);
    return { unit, shape: shapeOf(clamp(wide, 460, Math.max(460, room.w / unit)), 312, unit, false) };
}

/** How many facts have come through, each once its drawing has */
export const throughAt = ({ slots, box }: Shape, passed: number) => slots.filter(({ x }) => x + box.w / 2 <= passed).length;

/** Text in as many lines as there may be */
export function inLines(text: string, narrow: boolean): string[] {
    if (!narrow || text.length <= 9) return [text];
    const cuts = [...text.matchAll(/[ -]/g)].map((m) => m.index + 1);
    if (!cuts.length) return [text];
    // "raises it a lot" breaks before how much
    const how = text.indexOf(' it a ');
    const best = how > 0 ? how + 4 : cuts.reduce((a, b) => (Math.abs(b - text.length / 2) < Math.abs(a - text.length / 2) ? b : a));
    return [text.slice(0, best).trim(), text.slice(best)];
}
