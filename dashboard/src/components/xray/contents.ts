import { bookings, type Booking, type BookingValues } from '../../model';
import { logit, shortFact, type Reading } from './reading';

const placeOf = (b: Booking) => Number(b.id.replace(/\D/g, ''));
/** In the order of the names. The first six are picked examples, the rest a random draw. */
export const SUITCASES: readonly Booking[] = [...bookings].sort((a, b) => placeOf(a) - placeOf(b));

/** Two of the picked ones are the same to the model as the one before them, or nearly. By their line in the source file. */
export const LIKE_THE_LAST: Record<number, string> = {
    25334: 'Another real booking. To the computer, only the date is different: 15 days ahead, not 315.',
    1260: 'Another real booking. To the computer, exactly the same as the last one.',
};
/** The one that is shown as a comparison: what the model says about it is what it says about the last one, with this date */
export const comparedWith = (n: number) => (SUITCASES[n]?.line === 25334 ? SUITCASES[n - 1] : undefined);

export const DAYS = 'lead_time';
export interface Fact {
    id: string;
    label: string;
    /** What it does to the chance, in log-odds */
    value: number;
    /** The same as in the last case, so it has nothing to say */
    equal?: boolean;
    /** Said instead of what it does */
    instead?: string;
}

/** Besides the days booked ahead */
const OTHERS = 3;
export const REST = 'rest';

/**
 * What lies in a case: the days booked ahead, the three other facts that count most out of all the model looks at,
 * and everything else in one bag. Together they are exactly what the model adds up.
 * They keep the model's own order, so bookings that are alike are packed alike.
 */
export function factsOf({ factors }: Reading, values: BookingValues): Fact[] {
    const [days, ...others] = factors;
    const named = new Set([days, ...[...others].sort((a, b) => Math.abs(b.value) - Math.abs(a.value)).slice(0, OTHERS)]);
    return [
        ...factors.filter((f) => named.has(f)).map((f) => ({ id: f.feature, label: shortFact(f.feature, values), value: f.value })),
        { id: REST, label: 'Everything else', value: factors.filter((f) => !named.has(f)).reduce((sum, f) => sum + f.value, 0) },
    ];
}

/** In words, what it does to the chance of canceling. One unit of log-odds is a lot: it takes an even chance to 73%. */
export const HARDLY = 0.02;
export function effectOf(value: number): string {
    const size = Math.abs(value);
    if (size < HARDLY) return 'hardly changes it';
    return `${value > 0 ? 'raises' : 'lowers'} it${size >= 0.8 ? ' a lot' : size < 0.3 ? ' a little' : ''}`;
}

/** What stands under a name */
export const saysOf = ({ value, equal, instead }: Fact) => (equal ? '' : instead ?? effectOf(value));

/** The model's sum over what has come through so far. With all of it, that is the model's answer. */
export const chanceSoFar = ({ base, chance }: Reading, facts: Fact[], through: number) =>
    (through >= facts.length ? chance : 1 / (1 + Math.exp(-facts.slice(0, through).reduce((sum, f) => sum + f.value, logit(base)))));

/** The calendar is as large as the time is long, up to a year */
export const calendarSize = (days: number) => 0.3 + 0.7 * Math.min(1, (days / 365) ** 0.7);
