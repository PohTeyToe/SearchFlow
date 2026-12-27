import type { ScoreFactor } from '../types';

/**
 * PLACEHOLDER. These bookings and every number computed from them are made up, to design with.
 * The real thing replaces this file: held-out hotel bookings and the trained XGBoost model running in the browser.
 * What stays is the shape: 14 feature values in, a chance and 14 signed contributions in log-odds out.
 */

export interface NumberFeature { feature: string; label: string; min: number; max: number; step: number; show: (v: number) => string }
export interface ChoiceFeature { feature: string; label: string; options: string[] }
export type BookingFeature = NumberFeature | ChoiceFeature;
export type BookingValues = Record<string, number>;

export interface Booking {
    id: string;
    hotel: string;
    values: BookingValues;
}

const count = (one: string, many: string) => (v: number) => (v === 0 ? `No ${many}` : `${v} ${v === 1 ? one : many}`);

/** The model's 14 features. A choice is stored as its position, as the model does. */
export const FEATURES: BookingFeature[] = [
    { feature: 'lead_time', label: 'Lead time', min: 0, max: 400, step: 2, show: (v) => (v === 0 ? 'Booked on the day' : `Booked ${v} days ahead`) },
    { feature: 'total_stay_nights', label: 'Total stay nights', min: 1, max: 28, step: 1, show: count('night', 'nights') },
    { feature: 'adr', label: 'Avg daily rate', min: 30, max: 300, step: 5, show: (v) => `$${v} a night` },
    { feature: 'is_repeated_guest', label: 'Repeated guest', options: ['First visit', 'Has stayed before'] },
    { feature: 'previous_cancellations', label: 'Previous cancellations', min: 0, max: 5, step: 1, show: count('canceled before', 'earlier cancellations') },
    { feature: 'previous_bookings_not_canceled', label: 'Previous completed', min: 0, max: 12, step: 1, show: count('completed stay', 'completed stays') },
    { feature: 'booking_changes', label: 'Booking changes', min: 0, max: 5, step: 1, show: count('change', 'changes') },
    { feature: 'total_of_special_requests', label: 'Special requests', min: 0, max: 5, step: 1, show: count('request', 'requests') },
    { feature: 'days_in_waiting_list', label: 'Waiting list days', min: 0, max: 120, step: 5, show: count('day on the list', 'days on the list') },
    { feature: 'guests_total', label: 'Total guests', min: 1, max: 5, step: 1, show: count('guest', 'guests') },
    { feature: 'deposit_type_encoded', label: 'Deposit type', options: ['No deposit', 'Non-refundable', 'Refundable'] },
    { feature: 'market_segment_encoded', label: 'Market segment', options: ['Direct', 'Corporate', 'Online agency', 'Offline agency', 'Groups'] },
    { feature: 'customer_type_encoded', label: 'Customer type', options: ['Contract', 'Group', 'Transient', 'Transient party'] },
    { feature: 'weekend_stay_ratio', label: 'Weekend ratio', min: 0, max: 1, step: 0.05, show: (v) => `${Math.round(v * 100)}% weekend nights` },
];

export const featureOf = (feature: string) => FEATURES.find((f) => f.feature === feature)!;
export const showValue = (feature: string, value: number) => {
    const f = featureOf(feature);
    return 'options' in f ? f.options[value] : f.show(value);
};

const booking = (n: number, hotel: string, list: number[]): Booking => ({
    id: `Booking ${n}`,
    hotel,
    values: Object.fromEntries(FEATURES.map((f, i) => [f.feature, list[i]])),
});

//                       lead nights rate again canc done chg req wait guests dep market type weekend
export const BOOKINGS: Booking[] = [
    booking(1, 'Lisbon', [214, 3, 75, 0, 0, 0, 0, 0, 40, 2, 1, 4, 2, 0.35]),
    booking(2, 'Algarve', [18, 7, 110, 0, 0, 0, 1, 3, 0, 4, 0, 0, 2, 0.3]),
    booking(3, 'Lisbon', [130, 5, 165, 0, 1, 0, 0, 0, 0, 2, 0, 2, 2, 0.4]),
    booking(4, 'Lisbon', [4, 1, 70, 1, 0, 6, 0, 1, 0, 1, 0, 1, 2, 0]),
    booking(5, 'Algarve', [286, 14, 90, 0, 0, 0, 2, 1, 0, 2, 0, 3, 0, 0.3]),
    booking(6, 'Lisbon', [96, 2, 105, 0, 3, 1, 0, 0, 0, 1, 1, 3, 2, 1]),
    booking(7, 'Algarve', [0, 2, 225, 0, 0, 0, 0, 0, 0, 3, 0, 2, 2, 1]),
    booking(8, 'Lisbon', [160, 4, 125, 0, 0, 0, 0, 0, 75, 2, 0, 4, 3, 0.25]),
];

/** Made-up effects in log-odds, chosen only to look plausible */
const EFFECTS: Record<string, (v: number) => number> = {
    lead_time: (v) => (Math.log1p(v) - Math.log1p(60)) * 0.42,
    total_stay_nights: (v) => (v - 3.4) * 0.05,
    adr: (v) => (v - 95) * 0.005,
    is_repeated_guest: (v) => [0.05, -0.8][v],
    previous_cancellations: (v) => (v === 0 ? -0.07 : Math.min(2.2, 0.7 + 0.35 * v)),
    previous_bookings_not_canceled: (v) => (v === 0 ? 0.06 : -Math.min(1.4, 0.24 * v)),
    booking_changes: (v) => (v === 0 ? 0.14 : -0.36 * Math.min(v, 3)),
    total_of_special_requests: (v) => (v === 0 ? 0.42 : -0.34 * v),
    days_in_waiting_list: (v) => (v === 0 ? -0.04 : Math.min(0.9, 0.2 + 0.008 * v)),
    guests_total: (v) => (v - 1.8) * 0.12,
    deposit_type_encoded: (v) => [-0.3, 2.1, -0.12][v],
    market_segment_encoded: (v) => [-0.45, -0.32, 0.38, -0.18, 0.3][v],
    customer_type_encoded: (v) => [-0.12, -0.3, 0.2, -0.34][v],
    weekend_stay_ratio: (v) => (v - 0.28) * 0.5,
};
const BASE = 0.35;

const logit = (p: number) => Math.log(p / (1 - p));
const chanceAt = (logOdds: number) => 1 / (1 + Math.exp(-logOdds));

/**
 * The model adds in log-odds, which nobody can read. Points are the same contributions scaled so that they add up
 * from the starting chance to the final one: signs and proportions stay exactly as the model gave them.
 */
export function toPoints(base: number, contributions: number[]) {
    const total = contributions.reduce((a, b) => a + b, 0);
    const chance = chanceAt(logit(base) + total);
    const scale = Math.abs(total) < 1e-6 ? base * (1 - base) : (chance - base) / total;
    return { chance, points: contributions.map((c) => c * scale) };
}

export function explain(values: BookingValues): { base: number; chance: number; factors: ScoreFactor[] } {
    const { chance, points } = toPoints(BASE, FEATURES.map((f) => EFFECTS[f.feature](values[f.feature])));
    return {
        base: BASE,
        chance,
        factors: FEATURES.map((f, i) => ({
            feature: f.feature,
            featureLabel: f.label,
            value: points[i],
            direction: points[i] >= 0 ? 'increases' : 'decreases',
        })),
    };
}
