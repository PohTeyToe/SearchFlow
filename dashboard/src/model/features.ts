import manifest from './data/manifest.json'

// The scanner uses the training column names as stable drawing IDs. Even for
// *_encoded, the editable value is the original CSV text, never a class index.
export interface BookingValues {
  lead_time: number
  total_stay_nights: number
  adr: number
  is_repeated_guest: number
  previous_cancellations: number
  previous_bookings_not_canceled: number
  booking_changes: number
  total_of_special_requests: number
  days_in_waiting_list: number
  guests_total: number
  deposit_type_encoded: string
  market_segment_encoded: string
  customer_type_encoded: string
  weekend_stay_ratio: number
}

export type FeatureId = keyof BookingValues
export type RawBooking = Omit<BookingValues,
  'total_stay_nights' | 'guests_total' | 'weekend_stay_ratio' |
  'deposit_type_encoded' | 'market_segment_encoded' | 'customer_type_encoded'> & {
  stays_in_week_nights: number
  stays_in_weekend_nights: number
  adults: number
  children: number | null
  babies: number
  deposit_type: string
  market_segment: string
  customer_type: string
}

export function fromRow(row: RawBooking): BookingValues {
  const nights = Math.trunc(row.stays_in_week_nights + row.stays_in_weekend_nights)
  return {
    lead_time: row.lead_time, total_stay_nights: nights, adr: row.adr,
    is_repeated_guest: row.is_repeated_guest,
    previous_cancellations: row.previous_cancellations,
    previous_bookings_not_canceled: row.previous_bookings_not_canceled,
    booking_changes: row.booking_changes,
    total_of_special_requests: row.total_of_special_requests,
    days_in_waiting_list: row.days_in_waiting_list,
    guests_total: Math.trunc(row.adults + (row.children ?? 0) + row.babies),
    deposit_type_encoded: row.deposit_type,
    market_segment_encoded: row.market_segment,
    customer_type_encoded: row.customer_type,
    weekend_stay_ratio: nights > 0 ? row.stays_in_weekend_nights / nights : 0,
  }
}

export type BookingFeature = {
  id: FeatureId
  label: string
  unit: string
  show: (value: number | string) => string
} & ({ min: number; max: number; step: number } | { options: string[] })

function numeric(id: FeatureId, label: string, unit: string, max: number,
  show: (v: number) => string = v => String(v), step = 1, min = 0): BookingFeature {
  return { id, label, unit, min, max, step, show: v => show(Number(v)) }
}

function choice(name: keyof typeof manifest.categories, label: string): BookingFeature {
  return {
    id: `${name}_encoded`, label, unit: '', options: Object.keys(manifest.categories[name]),
    show: v => v === 'Non Refund' ? 'Non-refundable' : String(v),
  }
}

const count = (noun: string) => (v: number) => `${v} ${noun}${v === 1 ? '' : 's'}`

export const features: BookingFeature[] = [
  numeric('lead_time', 'Booked ahead', 'days', 737, v => v ? `${count('day')(v)} ahead` : 'Same day'),
  numeric('total_stay_nights', 'Stay length', 'nights', 69, count('night')),
  numeric('adr', 'Average nightly rate', 'EUR', 400, v => `€${v.toFixed(2)} a night`, 0.01),
  numeric('is_repeated_guest', 'Returning guest', '', 1, v => v ? 'Returning guest' : 'First visit'),
  numeric('previous_cancellations', 'Previous cancellations', 'bookings', 26, count('cancellation')),
  numeric('previous_bookings_not_canceled', 'Previous bookings kept', 'bookings', 72, count('booking')),
  numeric('booking_changes', 'Booking changes', 'changes', 21, count('change')),
  numeric('total_of_special_requests', 'Special requests', 'requests', 5, count('request')),
  numeric('days_in_waiting_list', 'Time on waiting list', 'days', 391, count('day')),
  numeric('guests_total', 'Guests', 'people', 55, count('guest'), 1, 1),
  choice('deposit_type', 'Deposit type'),
  choice('market_segment', 'Market segment'),
  choice('customer_type', 'Customer type'),
  numeric('weekend_stay_ratio', 'Weekend share', 'fraction', 1, v => `${Math.round(v * 100)}% weekend nights`, 0.01),
]
