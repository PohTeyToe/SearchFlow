import type { ScoreFactor } from '../../types';
import { features, type BookingValues, type Explanation, type FeatureId } from '../../model';
import { weekendNights } from './edits';

/**
 * What the scanner shows for one booking. `value` of a factor is the model's own contribution in log-odds.
 * It has a size and a direction, but it is not a share of the chance, so the screen never writes it as one.
 */
export interface Reading {
    base: number;
    chance: number;
    factors: ScoreFactor[];
}

/** What the model says before it looks at anything. The number starts there while the model is still on its way. A test holds it to the trees. */
export const START = 0.3658;

export const logit = (p: number) => Math.log(p / (1 - p));

export const featureOf = (id: string) => features.find((f) => f.id === (id as FeatureId))!;

/** The data's own shorthand, spelled out */
const WORDS: Record<string, string> = {
    'Online TA': 'Online travel agent',
    'Offline TA/TO': 'Travel agent or tour operator',
    'No Deposit': 'No deposit',
    // The authors: transient means not part of a group or contract, and a party is tied to at least one other booking
    Transient: 'Not in a group',
    'Transient-Party': 'Linked to another booking',
    Contract: 'On a contract',
};
export const showFact = (id: string, values: BookingValues) => {
    if (id === 'weekend_stay_ratio') {
        const nights = values.total_stay_nights;
        return nights > 0 ? `${weekendNights(values)} of ${nights} night${nights === 1 ? '' : 's'}` : 'No nights';
    }
    const text = featureOf(id).show(values[id as FeatureId]);
    return WORDS[text] ?? text;
};

/** Short enough to stand under the thing itself */
const SHORT: Record<string, string> = {
    'Online travel agent': 'Online agent', 'Travel agent or tour operator': 'Tour operator', 'Linked to another booking': 'Linked booking',
};
export const shortFact = (id: string, values: BookingValues) => {
    if (id === 'adr') return `€${Math.round(values.adr)}`;
    if (id === 'previous_cancellations') return `${values.previous_cancellations} canceled`;
    if (id === 'previous_bookings_not_canceled') return `${values.previous_bookings_not_canceled} kept`;
    const text = showFact(id, values);
    return SHORT[text] ?? text;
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

/** Size in a word. One unit of log-odds is a lot: it takes an even chance to 73%. */
export function effect(value: number): string {
    const size = Math.abs(value);
    const how = size >= 1 ? 'a lot' : size >= 0.35 ? 'clearly' : size >= 0.1 ? 'a little' : 'hardly';
    const verb = value >= 0 ? 'aises it' : 'owers it';
    return how === 'hardly' ? `Hardly ${value >= 0 ? 'r' : 'l'}${verb}` : `${value >= 0 ? 'R' : 'L'}${verb} ${how}`;
}

/** A chance is never certain, however far it rounds */
export function showChance(chance: number): string {
    const whole = Math.round(chance * 100);
    return whole >= 100 ? '>99' : whole <= 0 ? '<1' : String(whole);
}
