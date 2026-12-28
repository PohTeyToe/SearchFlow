import { bookings, type Booking } from '../../model';

/** The belt, in the order of the names */
const placeOf = (b: Booking) => Number(b.id.replace(/\D/g, ''));
export const BELT: readonly Booking[] = [...bookings].sort((a, b) => placeOf(a) - placeOf(b));

/**
 * Six bookings were picked by hand: two pairs to compare and the model's worst miss in each direction.
 * A note about a miss would give the outcome away, so that one is only said after the guess.
 */
const PICKED: Record<number, { before?: string; after?: string; partner?: number }> = {
    69723: { before: 'Up next: to the model, only the calendar differs.', partner: 25334 },
    25334: { before: 'To the model, only the calendar differs from the last one.', partner: 69723 },
    1149: { before: 'The next one holds exactly the same.', partner: 1260 },
    1260: { before: 'Exactly the same as the last one.', partner: 1149 },
    27468: { after: 'The model’s worst miss among guests who stayed.' },
    4784: { after: 'The model’s worst miss among guests who canceled.' },
};
export const isPicked = (b: Booking) => b.line in PICKED;

export function noteOn(b: Booking, { guessed, changed }: { guessed: boolean; changed: (b: Booking) => boolean }) {
    const { before, after, partner } = PICKED[b.line] ?? {};
    // A comparison only holds while both are what was booked
    if (changed(b) || BELT.some((other) => other.line === partner && changed(other))) return undefined;
    return (guessed && after) || before;
}
