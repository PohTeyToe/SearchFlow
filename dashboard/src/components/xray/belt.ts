import { bookings, type Booking } from '../../model';

const placeOf = (b: Booking) => Number(b.id.replace(/\D/g, ''));
/** The belt, in the order of the names. The first six are picked examples, the rest a random draw. */
export const BELT: readonly Booking[] = [...bookings].sort((a, b) => placeOf(a) - placeOf(b));

/** Two of the picked ones are packed like the one before them. By their line in the source file. */
export const LIKE_THE_LAST: Record<number, string> = {
    25334: 'Just like the last one, but booked 15 days ahead, not 315.',
    1260: 'Packed exactly like the last one.',
};
