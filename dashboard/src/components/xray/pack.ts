import type { ScoreFactor } from '../../types';
import { seededRandom } from '../../services/sampleData';
import { objectFor } from './objects';

/** The drawing board of one suitcase, in its own units */
export const BAG = { w: 460, h: 312 };
/** Where things can lie inside it */
const INSIDE = { left: 40, right: 420, top: 64, bottom: 282 };

/** Area per unit of contribution. The same for every bag, so a thing twice the size always counts twice as much. */
const AREA = 94000;
/** The smallest reasons would be specks, so they stop shrinking here */
const MIN_AREA = 420;

export interface Placed {
    factor: ScoreFactor;
    /** Middle of the object */
    x: number;
    y: number;
    w: number;
    h: number;
    angle: number;
    /** How far it slides when the belt jerks */
    loose: number;
}

export const idNumber = (id: string) => parseInt(id.replace(/\D/g, ''), 10) || 1;

function sizeOf(factor: ScoreFactor) {
    const { w, h } = objectFor(factor.feature);
    const scale = Math.sqrt(Math.max(MIN_AREA, Math.abs(factor.value) * AREA) / (w * h));
    return { w: w * scale, h: h * scale };
}

/** The same things in the same places, at the sizes of a changed booking */
export function resize(packed: Placed[], factors: ScoreFactor[]): Placed[] {
    return factors
        .map((factor) => ({ ...packed.find((p) => p.factor.feature === factor.feature)!, factor, ...sizeOf(factor) }))
        .sort((a, b) => Math.abs(b.factor.value) - Math.abs(a.factor.value));
}

/** Lets the reasons settle inside the case. The same person always gets the same bag. */
export function packBag(id: string, factors: ScoreFactor[]): Placed[] {
    const rng = seededRandom(idNumber(id) * 104729);
    const items = [...factors]
        .sort((a, b) => Math.abs(b.value) - Math.abs(a.value))
        .map((factor) => {
            const angle = (rng() - 0.5) * 30;
            const tilt = Math.abs(Math.sin((angle * Math.PI) / 180));
            const item = { factor, ...sizeOf(factor), angle, loose: 0.4 + rng() * 0.8 };
            return {
                ...item,
                // Room it needs once tilted
                rw: item.w + item.h * tilt * 0.6,
                rh: item.h + item.w * tilt * 0.6,
                x: INSIDE.left + 50 + rng() * (INSIDE.right - INSIDE.left - 100),
                y: INSIDE.top + 40 + rng() * (INSIDE.bottom - INSIDE.top - 80),
            };
        });

    for (let step = 0; step < 420; step++) {
        const settle = step > 300 ? 0 : 0.5;
        for (const a of items) a.y += settle;
        for (let i = 0; i < items.length; i++) {
            for (let j = i + 1; j < items.length; j++) {
                const a = items[i];
                const b = items[j];
                // Things in a real bag overlap a little on the screen
                const dx = (a.rw + b.rw) * 0.5 - Math.abs(a.x - b.x);
                const dy = (a.rh + b.rh) * 0.5 - Math.abs(a.y - b.y);
                if (dx <= 0 || dy <= 0) continue;
                const heavier = (a.w * a.h) / (a.w * a.h + b.w * b.h);
                if (dx < dy) {
                    const push = (a.x < b.x ? -dx : dx) * 0.4;
                    a.x += push * (1 - heavier);
                    b.x -= push * heavier;
                } else {
                    const push = (a.y < b.y ? -dy : dy) * 0.4;
                    a.y += push * (1 - heavier);
                    b.y -= push * heavier;
                }
            }
        }
        for (const a of items) {
            a.x = Math.min(INSIDE.right - a.rw / 2, Math.max(INSIDE.left + a.rw / 2, a.x));
            a.y = Math.min(INSIDE.bottom - a.rh / 2, Math.max(INSIDE.top + a.rh / 2, a.y));
        }
    }
    return items.map(({ factor, x, y, w, h, angle, loose }) => ({ factor, x, y, w, h, angle, loose }));
}
