import type { ScoreFactor } from '../../types';
import { features, type BookingValues, type Explanation, type FeatureId } from '../../model';

/**
 * What the scanner shows for one booking. `value` of a factor is the model's own contribution in log-odds.
 * It has a size and a direction, but it is not a share of the chance, so the screen never writes it as one.
 */
export interface Reading {
    base: number;
    chance: number;
    factors: ScoreFactor[];
}

/** Where the model starts before it looks at any fact. It is there before the model is, and a test holds it to the trees. */
export const START = 0.3658;

export const logit = (p: number) => Math.log(p / (1 - p));

const featureOf = (id: string) => features.find((f) => f.id === (id as FeatureId))!;

/**
 * Short, and in words nobody has to look up. The authors: transient means not part of a group
 * or contract, and a party is tied to at least one other booking.
 */
const SHORT: Record<string, string> = {
    'Online TA': 'Travel website', 'Offline TA/TO': 'Travel agency', Direct: 'Booked directly', Groups: 'Group booking',
    Corporate: 'Company booking', Complementary: 'Free stay', Aviation: 'Airline booking', Undefined: 'Unknown',
    Transient: 'Not in a group', 'Transient-Party': 'Linked booking', Contract: 'On a contract', Group: 'In a group',
    'No Deposit': 'No deposit', 'Non Refund': 'Non-refundable', Refundable: 'Refundable',
};
export const shortFact = (id: string, values: BookingValues) => {
    const value = values[id as FeatureId];
    if (typeof value === 'string') return SHORT[value] ?? value;
    const count = (noun: string, many = `${noun}s`) => `${value} ${value === 1 ? noun : many}`;
    switch (id) {
        case 'lead_time': return value === 0 ? 'Same day' : `${count('day')} ahead`;
        case 'total_stay_nights': return count('night');
        case 'adr': return `€${Math.round(value)} a night`;
        case 'is_repeated_guest': return value ? 'Been here before' : 'First visit';
        case 'previous_cancellations': return value ? 'Canceled before' : 'Never canceled';
        case 'previous_bookings_not_canceled': return value ? 'Stayed before' : 'No past stays';
        case 'booking_changes': return `Booking ${['never changed', 'changed once', 'changed twice'][value] ?? `changed ${value} times`}`;
        case 'total_of_special_requests': return count('special request');
        case 'days_in_waiting_list': return `${count('day')} waiting`;
        case 'guests_total': return count('guest');
        default: return `${Math.round(value * 100)}% weekend`;
    }
};

export const toReading = ({ base, chance, contributions }: Explanation): Reading => ({
    base,
    chance,
    factors: contributions.map(({ feature, logOdds }) => ({
        feature,
        featureLabel: featureOf(feature).label,
        value: logOdds,
        direction: logOdds >= 0 ? 'increases' : 'decreases',
    })),
});

/** Total push in each direction, both as positive numbers */
export function pushes(factors: ScoreFactor[]) {
    let up = 0;
    let down = 0;
    for (const { value } of factors) {
        if (value >= 0) up += value;
        else down -= value;
    }
    return { up, down };
}

/** A chance is never certain, however far it rounds */
export function showChance(chance: number): string {
    const whole = Math.round(chance * 100);
    return whole >= 100 ? '>99' : whole <= 0 ? '<1' : String(whole);
}
