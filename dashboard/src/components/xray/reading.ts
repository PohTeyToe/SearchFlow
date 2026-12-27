import type { ScoreFactor } from '../../types';
import { features, type Explanation, type FeatureId } from '../../model';

/** What the scanner shows for one booking. Values are shares, so 0.12 is 12 points. */
export interface Reading {
    base: number;
    chance: number;
    factors: ScoreFactor[];
}

const logit = (p: number) => Math.log(p / (1 - p));

/**
 * The model adds in log-odds, which nobody can read. Points are the same contributions scaled so that they add up
 * from the starting chance to the final one. Every sign and every proportion stays as the model gave it.
 */
export function toReading({ base, chance, contributions }: Explanation): Reading {
    const total = contributions.reduce((sum, c) => sum + c.logOdds, 0);
    // With no change in total, use the slope at the start instead of dividing nothing by nothing
    const scale = Math.abs(total) < 1e-6 ? base * (1 - base) : (chance - base) / total;
    return {
        base,
        // Float rounding inside the model can leave the parts a hair away from the whole
        chance: Math.abs(logit(base) + total - logit(chance)) < 0.01 ? chance : base + total * scale,
        factors: contributions.map(({ feature, logOdds }) => ({
            feature,
            featureLabel: labelOf(feature),
            value: logOdds * scale,
            direction: logOdds >= 0 ? 'increases' : 'decreases',
        })),
    };
}

export const featureOf = (id: string) => features.find((f) => f.id === (id as FeatureId))!;
const labelOf = (id: FeatureId) => featureOf(id).label;

const totalOf = (factors: ScoreFactor[], up: boolean) =>
    factors.filter((f) => f.value >= 0 === up).reduce((sum, f) => sum + Math.abs(f.value), 0);

/** Whole numbers for "start + raises − lowers = end" that really add up. The larger part absorbs the rounding. */
export function wholeSum(base: number, final: number, factors: ScoreFactor[]) {
    const start = Math.round(base * 100);
    const end = Math.round(final * 100);
    const raises = totalOf(factors, true) * 100;
    const lowers = totalOf(factors, false) * 100;
    if (raises >= lowers) {
        const down = Math.round(lowers);
        return { start, up: end - start + down, down, end };
    }
    const up = Math.round(raises);
    return { start, up, down: start + up - end, end };
}

/** A chance is never certain, however far it rounds */
export function showChance(chance: number): string {
    const whole = Math.round(chance * 100);
    return whole >= 100 ? '>99' : whole <= 0 ? '<1' : String(whole);
}

export const points = (value: number, digits = 1) => `${value >= 0 ? '+' : '−'}${Math.abs(value * 100).toFixed(digits)}`;
