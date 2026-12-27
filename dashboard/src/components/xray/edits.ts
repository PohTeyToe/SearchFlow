import type { BookingValues } from '../../model';

/** What someone changed. Weekend nights are kept as whole nights, because the model's share of them is not a thing to turn. */
export type Edit = Partial<Omit<BookingValues, 'weekend_stay_ratio'>> & { weekendNights?: number };

export const weekendNights = ({ total_stay_nights, weekend_stay_ratio }: BookingValues) => Math.round(total_stay_nights * weekend_stay_ratio);

/** The booking with its changes. Anything set back to what it was gives back the original number, to the last digit. */
export function applyEdit(original: BookingValues, { weekendNights: chosen, ...edit }: Edit): BookingValues {
    const nights = edit.total_stay_nights ?? original.total_stay_nights;
    const before = weekendNights(original);
    // A longer or shorter stay keeps about the same share of weekend nights, in whole nights
    const usual = nights === original.total_stay_nights ? before : Math.round(original.weekend_stay_ratio * nights);
    const weekend = Math.min(nights, chosen ?? usual);
    const same = nights === original.total_stay_nights && weekend === before;
    return {
        ...original,
        ...edit,
        weekend_stay_ratio: same ? original.weekend_stay_ratio : nights > 0 ? weekend / nights : 0,
    };
}

export const changedFacts = (original: BookingValues, now: BookingValues) =>
    (Object.keys(original) as (keyof BookingValues)[]).filter((f) => now[f] !== original[f]);
