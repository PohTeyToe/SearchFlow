import type { Explanation } from '../../model';
import { clamp } from '../../utils';
import { shortFact } from '../xray/reading';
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

/** What became of bookings with this risk. Where it is nearly all of them, the numbers say it without rounding. */
export const howMany = ({ count, canceled }: { count: number; canceled: number }) => (canceled / count >= 0.985
    ? `${canceled.toLocaleString('en-US')} of ${count.toLocaleString('en-US')} bookings like these were canceled.`
    : `Of 100 bookings like these, about ${Math.round(canceled / count * 100)} were canceled.`);

/** One unit of log-odds is a lot: it takes an even chance to 73% */
const HARDLY = 0.02;
const effect = (logOdds: number) => {
    const size = Math.abs(logOdds);
    return `${size >= 0.8 ? 'much ' : size < 0.3 ? 'a little ' : ''}${logOdds > 0 ? 'more' : 'less'} likely to cancel`;
};
/**
 * The two facts that count most, in words. The deposit is the odd one: the label was worked out later from payments, so
 * "no deposit" would seem to calm the model. It is explained where it raises the risk and left out where it says nothing.
 */
export function whyOf({ contributions }: Explanation, guest: Guest): string[] {
    const { [DEPOSIT]: deposit } = guest.values;
    return [...contributions].filter((c) => Math.abs(c.logOdds) >= HARDLY && !(c.feature === DEPOSIT && deposit !== 'Non Refund'))
        .sort((a, b) => Math.abs(b.logOdds) - Math.abs(a.logOdds)).slice(0, 2)
        .map((c) => (c.feature === DEPOSIT ? 'Marked non-refundable. In these records, nearly all such bookings were canceled.' : `${shortFact(c.feature, guest.values)}: ${effect(c.logOdds)}.`));
}
