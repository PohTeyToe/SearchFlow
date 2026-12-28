import type { BookingValues } from '../../model';
import manifest from '../../model/data/manifest.json';
import averages from './data/averages.json';
import first from './data/first-night.json';

/**
 * One real booking, drawn as one figure and in need of one room. It can be for several people, so a number of these is a
 * number of bookings and never of people. `risk` is the model's chance of canceling, `came` is what really happened.
 */
export interface Guest {
    /** "night-place", and "x-place" for a twin from outside the thirty nights */
    id: string;
    night: number;
    /** In the order of booking */
    place: number;
    risk: number;
    came: boolean;
    values: BookingValues;
}

export const ROOMS = 100;
/** As far as the roof goes up */
export const MOST = 180;
/** The number that brings about 98 bookings when nobody looks at who booked */
export const USUAL = 159;
export const TARGET = 98;
export const FIRST_NIGHT = averages.first;
/** Of 100 bookings the model never saw, this share came */
export const SHARE = averages.came;

/** Over all tries: rooms dark, bookings outside, and in how many of the nights there was at least one outside */
export interface Average { dark: number; outside: number; nights: number }
const average = ([dark, outside, nights]: number[]): Average => ({ dark, outside, nights });
export const TRIES = averages.nights;
/** What selling the same number does, measured on 20,000 nights */
export const averageOf = (sold: number) => average(averages.sameNumber[sold - ROOMS]);
export const modelAverage = average(averages.model[TARGET].slice(1));

const choices = (name: keyof typeof manifest.categories) => Object.keys(manifest.categories[name]);
const DEPOSIT = choices('deposit_type');
const SEGMENT = choices('market_segment');
const CUSTOMER = choices('customer_type');

/** The order of the columns is set by scripts/export_nights.py */
export const unpack = (row: number[], night: number, place: number): Guest => {
    const [, risk, came, lead, nights, weekend, adr, repeated, canceled, kept, changes, requests, waiting, guests, deposit, segment, customer] = row;
    return {
        id: `${night < 0 ? 'x' : night}-${place}`, night, place, risk, came: came === 1,
        values: {
            lead_time: lead, total_stay_nights: nights, adr, is_repeated_guest: repeated, previous_cancellations: canceled,
            previous_bookings_not_canceled: kept, booking_changes: changes, total_of_special_requests: requests,
            days_in_waiting_list: waiting, guests_total: guests, deposit_type_encoded: DEPOSIT[deposit],
            market_segment_encoded: SEGMENT[segment], customer_type_encoded: CUSTOMER[customer],
            weekend_stay_ratio: nights ? weekend / nights : 0,
        },
    };
};

const night = (rows: number[][], n: number) => rows.map((row, i) => unpack(row, n, i));
export const firstNight = night(first, FIRST_NIGHT);

export interface Nights { nights: Guest[][]; rare: Guest[] }
let all: Promise<Nights> | undefined;
/** The other 29 nights. The film starts without them. */
export function loadNights(): Promise<Nights> {
    return all ??= import('./data/nights.json').then(({ default: data }) => ({
        nights: data.nights.map((rows, n) => (rows ? night(rows, n) : firstNight)),
        rare: data.rare.map((row, i) => unpack(row, -1, i)),
    })).catch((error) => { all = undefined; throw error; });
}

export interface Ending { came: number; never: number; dark: number; outside: number }
export function endOf(guests: Guest[], sold: number): Ending {
    let came = 0;
    for (let i = 0; i < sold; i++) if (guests[i].came) came++;
    return { came, never: sold - came, dark: Math.max(0, ROOMS - came), outside: Math.max(0, came - ROOMS) };
}

/** Sells for as long as no more than 98 bookings are expected to come. Nobody knows yet who will come. */
export function modelSells(guests: Guest[]): number {
    let expected = 0;
    let sold = 0;
    while (sold < MOST && expected + 1 - guests[sold].risk <= TARGET) expected += 1 - guests[sold++].risk;
    return Math.max(ROOMS, sold);
}

export const expectedOf = (guests: Guest[], sold: number) => guests.slice(0, sold).reduce((sum, g) => sum + 1 - g.risk, 0);

export type Place = { at: 'room'; room: number } | { at: 'stack'; slot: number } | { at: 'street'; spot: number } | { at: 'nowhere' };

export const COLS = 10;
/**
 * Where everybody is at the end of the night. The first hundred have a room each. Those sold on top of that get the
 * rooms that stayed empty, in the order they booked, top floor first. Whoever is left stands outside.
 */
export function settle(guests: Guest[], sold: number): Place[] {
    const free: number[] = [];
    for (let room = 0; room < ROOMS; room++) if (!guests[room].came) free.push(room);
    free.sort((a, b) => Math.floor(b / COLS) - Math.floor(a / COLS) || a - b);
    let spot = 0;
    let next = 0;
    return guests.slice(0, sold).map((guest, i): Place => {
        if (!guest.came) return { at: 'nowhere' };
        if (i < ROOMS) return { at: 'room', room: i };
        return next < free.length ? { at: 'room', room: free[next++] } : { at: 'street', spot: spot++ };
    });
}

/** The booking with the other ending whose risk is closest */
export function twinOf(guest: Guest, { nights, rare }: Nights): Guest {
    let best: Guest | undefined;
    for (const list of [...nights, rare]) for (const other of list) {
        if (other.came !== guest.came && (!best || Math.abs(other.risk - guest.risk) < Math.abs(best.risk - guest.risk))) best = other;
    }
    return best!;
}
export const guestById = (id: string, { nights, rare }: Nights): Guest | undefined => {
    const [n, i] = id.split('-');
    return (n === 'x' ? rare : nights[Number(n)])?.[Number(i)];
};
