import rows from './data/bookings.json'
import { fromRow, type BookingValues } from './features'

/** 40 held-out bookings to try the model on. The app does not load them. */
export interface Booking {
  readonly line: number
  readonly hotel: 'Resort Hotel, Algarve' | 'City Hotel, Lisbon'
  readonly values: Readonly<BookingValues>
  readonly canceled: boolean
}

export const bookings: readonly Booking[] = Object.freeze(rows.map(({ line, hotel, raw, canceled }): Booking =>
  Object.freeze({
    line, canceled,
    hotel: hotel === 'City Hotel' ? 'City Hotel, Lisbon' : 'Resort Hotel, Algarve',
    values: Object.freeze(fromRow(raw)),
  }),
))
