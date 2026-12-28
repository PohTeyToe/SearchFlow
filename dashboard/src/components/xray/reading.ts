import type { ScoreFactor } from '../../types';
import type { BookingValues, FeatureId } from '../../model';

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

/** In words, what a fact does to the chance of canceling. One unit of log-odds is a lot: it takes an even chance to 73%. */
export const HARDLY = 0.02;
export function effectOf(value: number): string {
    const size = Math.abs(value);
    if (size < HARDLY) return 'hardly changes it';
    return `${value > 0 ? 'raises' : 'lowers'} it${size >= 0.8 ? ' a lot' : size < 0.3 ? ' a little' : ''}`;
}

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
