import type { Explanation } from '../../model';
import { clamp } from '../../utils';
import { effectOf, HARDLY, shortFact } from '../xray/reading';
import type { Guest, Place } from './night';

const DEPOSIT = 'deposit_type_encoded';
/** Never certain, however far it rounds */
export const inHundred = (risk: number) => clamp(Math.round(risk * 100), 1, 99);

const THROUGH: Record<string, string> = {
    'Online TA': 'on a travel website', 'Offline TA/TO': 'through a travel agency', Direct: 'with the hotel itself', Groups: 'as part of a group',
    Corporate: 'through a company', Complementary: 'as a free stay', Aviation: 'by an airline',
};
export function aboutGuest({ values: v }: Guest) {
    const who = v.guests_total === 1 ? '1 guest' : `${v.guests_total} guests`;
    const when = v.lead_time === 0 ? 'on the day itself' : v.lead_time === 1 ? 'one day ahead' : `${v.lead_time} days ahead`;
    return `${who}, booked ${when} ${THROUGH[v.market_segment_encoded] ?? ''}`.trim() + '.';
}
export const whatHappened = (guest: Guest, place?: Place) => (!guest.came ? 'They never came.' : place?.at === 'street' ? 'They came, but every room was taken.' : 'They came.');

/** The two facts that count most, in words. A deposit label that looks wrong is explained instead of hidden. */
export function whyOf({ contributions }: Explanation, guest: Guest): string[] {
    return [...contributions].sort((a, b) => Math.abs(b.logOdds) - Math.abs(a.logOdds)).slice(0, 2).filter((c) => Math.abs(c.logOdds) >= HARDLY).map((c) => {
        if (c.feature === DEPOSIT && guest.values[DEPOSIT] === 'Non Refund') return 'Marked non-refundable. In these records, nearly all such bookings were canceled.';
        return `${shortFact(c.feature, guest.values)}: ${effectOf(c.logOdds)}.`;
    });
}
