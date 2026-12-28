export interface Advice { sell: number; full: number; dark: number; outside: number; nights: number }
export const SMALLEST = 40;
export const LARGEST = 130;

/** The smallest number that fills the house this far on average. Every number was measured on 20,000 nights of a house this size. */
export function advise(table: number[][], rooms: number, full: number): Advice {
    const at = table.findIndex(([dark]) => 1 - dark / rooms >= full);
    const i = at < 0 ? table.length - 1 : at;
    const [dark, outside, nights] = table[i];
    return { sell: rooms + i, full: 1 - dark / rooms, dark, outside, nights };
}

/** As an owner would say it. `nights` had at least one booking outside, out of all `tries`. */
export function howOften(nights: number, tries: number): string {
    const share = nights / tries, all = tries.toLocaleString('en-US');
    if (nights === 0) return `Nobody was left outside: none in ${all} tries.`;
    if (share < 0.01) return `Somebody was left outside in ${nights.toLocaleString('en-US')} of ${all} tries.`;
    if (share > 0.95) return 'Somebody is left outside nearly every night.';
    if (share >= 0.4) return `Somebody is left outside ${Math.round(share * 10)} nights in 10.`;
    return `Somebody is left outside one night in ${Math.round(1 / share)}.`;
}
