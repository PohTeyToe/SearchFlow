import { bookings, type Booking, type BookingValues } from '../../model';
import type { ScoreFactor } from '../../types';
import { logit, shortFact, type Reading } from './reading';

const placeOf = (b: Booking) => Number(b.id.replace(/\D/g, ''));
/** In the order of the names. The first six are picked examples, the rest a random draw. */
export const SUITCASES: readonly Booking[] = [...bookings].sort((a, b) => placeOf(a) - placeOf(b));

/** Two of the picked ones hold the same as the one before them. By their line in the source file. */
export const LIKE_THE_LAST: Record<number, string> = {
    25334: 'To the computer, the same trip, but booked 15 days ahead, not 315.',
    1260: 'To the computer, exactly the same as the last one.',
};

export const DAYS = 'lead_time';
export interface Fact {
    id: string;
    label: string;
    /** What it does to the chance, in log-odds */
    value: number;
}

/** Besides the days booked ahead */
const OTHERS = 3;

/**
 * The days booked ahead and the three other facts that count most, out of all the model looks at.
 * They keep the model's own order, so bookings that are alike are packed alike.
 */
export function namesOf(factors: ScoreFactor[]): string[] {
    const [days, ...rest] = factors;
    const most = new Set([days, ...[...rest].sort((a, b) => Math.abs(b.value) - Math.abs(a.value)).slice(0, OTHERS)]);
    return factors.filter((f) => most.has(f)).map((f) => f.feature);
}
/** These facts, as the model weighs them now. With another date all of them may weigh something else. */
export const factsOf = (names: string[], { factors }: Reading, values: BookingValues): Fact[] =>
    names.map((id) => ({ id, label: shortFact(id, values), value: factors.find((f) => f.feature === id)!.value }));

/** In words, what it does to the chance of canceling. One unit of log-odds is a lot: it takes an even chance to 73%. */
export const HARDLY = 0.02;
export function effectOf(value: number): string {
    const size = Math.abs(value);
    if (size < HARDLY) return 'hardly changes it';
    return `${value > 0 ? 'raises' : 'lowers'} it${size >= 0.8 ? ' a lot' : size < 0.3 ? ' a little' : ''}`;
}

/** The model's sum over the facts that have come through so far */
export const chanceSoFar = (base: number, facts: Fact[], through: number) =>
    1 / (1 + Math.exp(-facts.slice(0, through).reduce((sum, f) => sum + f.value, logit(base))));

/** The calendar is as large as the time is long */
export const calendarSize = (days: number) => 0.55 + 0.45 * Math.min(1.1, Math.sqrt(days / 365));
