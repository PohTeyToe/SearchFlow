import type { ActivityEvent, SearchFunnelData, SearchQuery, UserSearchEvent, UserSegment2 } from '../types';
import { AVERAGE_BOOKING_VALUE } from '../utils/funnel';

/**
 * The demo's simulated traffic: a fixed set of travelers and everything they did in the last 60 days.
 * Every figure in the dashboard is counted from this one list, so the pages cannot disagree.
 * Each UTC date has its own seed. A finished day never changes, and events planned for
 * later today only appear when their time comes.
 */

export const DAY = 24 * 60 * 60 * 1000;
const MINUTE = 60 * 1000;
const MAX_CLICK_DELAY = 2.5 * MINUTE;
const TRAVELERS = 400;
const FIRST_ID = 1001;

/** mulberry32. Neighbouring seeds give unrelated numbers from the first draw on. */
export function seededRandom(seed: number): () => number {
    let s = Math.imul(seed, 0x9e3779b1);
    return () => {
        s = (s + 0x6d2b79f5) | 0;
        let t = Math.imul(s ^ (s >>> 15), 1 | s);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

export const utcMidnight = (time: number) => Math.floor(time / DAY) * DAY;

interface Destination {
    name: string;
    listing: string;
    booking: string;
    queries: string[];
}

const DESTINATIONS: Destination[] = [
    { name: 'Cancun, Mexico', listing: 'Cancun resort listing', booking: 'Booked a resort in Cancun', queries: ['flights to cancun', 'family resort mexico', 'cancun all inclusive'] },
    { name: 'Tokyo, Japan', listing: 'Tokyo hotel page', booking: 'Booked a hotel in Tokyo', queries: ['tokyo hotels march', 'flights to tokyo'] },
    { name: 'Barcelona, Spain', listing: 'Barcelona hotel page', booking: 'Booked a round trip to Barcelona', queries: ['barcelona city break', 'flights to barcelona'] },
    { name: 'Bali, Indonesia', listing: 'Bali villa deal', booking: 'Booked a villa in Bali for 5 nights', queries: ['bali resorts all inclusive', 'bali villa with pool'] },
    { name: 'Paris, France', listing: 'Paris hotel page', booking: 'Booked a weekend in Paris', queries: ['paris weekend deals', 'hotels near eiffel tower'] },
    { name: 'Lisbon, Portugal', listing: 'Lisbon apartment listing', booking: 'Booked an apartment in Lisbon', queries: ['lisbon apartments', 'flights to lisbon'] },
    { name: 'Reykjavik, Iceland', listing: 'Reykjavik tour package', booking: 'Booked a northern lights tour in Reykjavik', queries: ['northern lights tour iceland'] },
    { name: 'Santorini, Greece', listing: 'Santorini sea view hotel', booking: 'Booked a hotel in Santorini', queries: ['santorini sea view hotels'] },
    { name: 'Banff, Canada', listing: 'Banff ski lodge', booking: 'Booked a ski lodge in Banff', queries: ['banff ski lodge'] },
];

/** Searches that name no place. A click on their results still leads to one. */
const OPEN_QUERIES = ['cheap flights europe', 'last minute flights', 'beach vacation under 1000', 'weekend getaway deals'];

const CITIES = ['New York', 'London', 'Toronto', 'Chicago', 'Los Angeles', 'Dublin'];
const PLATFORMS = ['web', 'ios', 'android'];

export interface TrafficEvent extends ActivityEvent {
    userId: string;
    time: number;
    /** Only on searches */
    search?: { query: string; resultsCount: number; clickedPosition?: number; clickedAt?: number; destination?: string; clickedDestination?: string };
}

interface Traveler {
    userId: string;
    city: string;
    platform: string;
}

/** What a traveler is like. The segment is not set here: it follows from what they did. */
interface Habit {
    share: number;
    dailyChance: number;
    clickRate: number;
    bookingRate: number;
    bookingCycle?: number;
}

/** The last IDs are newcomers, active for a month after their first day. An ID starts over once that month has left the 60 days. */
const FIRST_NEWCOMER = FIRST_ID + 240;
const NEWCOMER_CYCLE = 90;
const NEWCOMER_STAY = 30;

const HABITS: Habit[] = [
    { share: 0.17, dailyChance: 0.18, clickRate: 0.46, bookingRate: 0.2 },
    { share: 0.17, dailyChance: 0.025, clickRate: 0.3, bookingRate: 0.07 },
    { share: 0.22, dailyChance: 0.04, clickRate: 0.22, bookingRate: 0, bookingCycle: 52 },
    { share: 0.44, dailyChance: 0.12, clickRate: 0.26, bookingRate: 0.05 },
];

function planTraffic(today: number) {
    const travelers = new Map<string, Traveler>();
    const events: TrafficEvent[] = [];

    for (let id = FIRST_ID; id < FIRST_ID + TRAVELERS; id++) {
        // Identity and preferences are stable even when the oldest date rolls off.
        const identity = seededRandom(id + 3000);
        const home = (items: string[]) => items[Math.floor(identity() * items.length)];
        const userId = `user_${id}`;
        travelers.set(userId, { userId, city: home(CITIES), platform: home(PLATFORMS) });
        let roll = identity();
        const habit = HABITS.find(h => (roll -= h.share) < 0) ?? HABITS[HABITS.length - 1];
        const favorites = Array.from({ length: 1 + Math.floor(identity() * 3) },
            () => DESTINATIONS[Math.floor(identity() ** 1.6 * DESTINATIONS.length)]);

        for (let day = today - 59 * DAY; day <= today; day += DAY) {
            const date = day / DAY;
            const daysSinceSignup = id >= FIRST_NEWCOMER ? (date + id) % NEWCOMER_CYCLE : undefined;
            if (daysSinceSignup !== undefined && daysSinceSignup >= NEWCOMER_STAY) continue;
            const rng = seededRandom(date * TRAVELERS + id);
            const bookingDay = habit.bookingCycle !== undefined && (date + id) % habit.bookingCycle === 0;
            if (!bookingDay && daysSinceSignup !== 0 && rng() >= habit.dailyChance) continue;

            // One session per traveler per date. Reserve time to finish before midnight.
            const whole = (low: number, high: number) => low + Math.floor(rng() * (high - low + 1));
            const pick = <T,>(items: T[]) => items[Math.floor(rng() * items.length)];
            let time = day + whole(0, DAY - 60 * MINUTE);
            const add = (type: ActivityEvent['type'], description: string, search?: TrafficEvent['search']) => {
                events.push({ userId, type, description, time, timestamp: new Date(time).toISOString(), search });
                return search;
            };

            const searches = whole(1, 5);
            let clicks = 0;
            let booked = false;
            for (let i = 0; i < searches && !booked; i++) {
                const mustBook = bookingDay && i === searches - 1;
                const destination = rng() < 0.8 ? pick(favorites) : undefined;
                const query = destination ? pick(destination.queries) : pick(OPEN_QUERIES);
                const clicked = mustBook || rng() < habit.clickRate;
                const target = clicked ? destination ?? pick(favorites) : undefined;
                const search = add('search', `Searched for "${query}"`, {
                    query,
                    resultsCount: whole(8, 160),
                    clickedPosition: clicked ? 1 + Math.floor(rng() ** 2 * 7) : undefined,
                    destination: destination?.name,
                    clickedDestination: target?.name,
                });
                time += whole(0.5 * MINUTE, MAX_CLICK_DELAY);
                if (!target || !search) continue;
                search.clickedAt = time;

                clicks++;
                add('click', `Opened the ${target.listing}`);
                time += whole(2 * MINUTE, 7 * MINUTE);
                if (mustBook || rng() < habit.bookingRate) {
                    add('booking', target.booking);
                    booked = true;
                }
            }
            if (!booked) add('abandonment', clicks === 0 ? 'Left the search results without clicking' : 'Left without booking');
        }
    }

    events.sort((a, b) => a.time - b.time);
    return { travelers, events };
}

let plan: { today: number; traffic: ReturnType<typeof planTraffic> } | undefined;

/** Everything that has happened by now, oldest first */
function traffic(now = Date.now()) {
    const today = utcMidnight(now);
    if (plan?.today !== today) plan = { today, traffic: planTraffic(today) };
    const { travelers, events } = plan.traffic;
    const future = events.findIndex((e) => e.time > now);
    if (future === -1) return { travelers, events };

    // The planner knows the next click. Hide its position and destination
    // from every reader until the click is visible in the same snapshot.
    const visible = events.slice(0, future);
    for (let i = visible.length - 1; i >= 0 && visible[i].time >= now - MAX_CLICK_DELAY; i--) {
        const event = visible[i];
        if (event.search?.clickedAt && event.search.clickedAt > now) {
            const { query, resultsCount, destination } = event.search;
            visible[i] = { ...event, search: { query, resultsCount, destination } };
        }
    }
    return { travelers, events: visible };
}

const countBy = <T,>(items: T[], key: (item: T) => string | undefined) => {
    const counts = new Map<string, number>();
    for (const item of items) {
        const k = key(item);
        if (k !== undefined) counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
};

const ofType = (events: TrafficEvent[], type: ActivityEvent['type']) => events.filter((e) => e.type === type);
const percent = (part: number, total: number) => (total > 0 ? Math.round((part / total) * 10000) / 100 : 0);

/** The last 7 UTC days, today included: the window every weekly figure uses */
const weekStart = (now: number) => utcMidnight(now) - 6 * DAY;
const thisWeek = (now: number) => traffic(now).events.filter((e) => e.time >= weekStart(now));

export function funnelByDay(now = Date.now()): SearchFunnelData[] {
    const events = thisWeek(now);
    return Array.from({ length: 7 }, (_, i) => {
        const start = weekStart(now) + i * DAY;
        const day = events.filter((e) => e.time >= start && e.time < start + DAY);
        const searches = ofType(day, 'search').length;
        const clicks = ofType(day, 'click').length;
        const conversions = ofType(day, 'booking').length;
        return {
            date: new Date(start).toISOString().split('T')[0],
            searches,
            clicks,
            conversions,
            clickThroughRate: percent(clicks, searches),
            conversionRate: percent(conversions, searches),
        };
    });
}

export function topQueries(now = Date.now()): SearchQuery[] {
    const searches = ofType(thisWeek(now), 'search');
    return countBy(searches, (e) => e.search!.query).slice(0, 8).map(([query, count]) => {
        const positions = searches.flatMap((e) => (e.search!.query === query ? e.search!.clickedPosition ?? [] : []));
        return {
            query,
            count,
            avgPosition: positions.reduce((sum, p) => sum + p, 0) / positions.length,
            clickRate: positions.length / count,
        };
    });
}

/** Searches per destination this week, against the same days and hours one week earlier */
export function topDestinations(now = Date.now()) {
    const { events } = traffic(now);
    const count = (from: number, to: number) => new Map(countBy(
        ofType(events, 'search').filter((e) => e.time >= from && e.time <= to), (e) => e.search!.destination,
    ));
    const before = count(weekStart(now) - 7 * DAY, now - 7 * DAY);
    return [...count(weekStart(now), now)].slice(0, 5).map(([destination, searches]) => {
        const previous = before.get(destination) ?? 0;
        return { destination, searches, change: previous > 0 ? Math.round((searches / previous - 1) * 100) : undefined };
    });
}

/** Where this week's searchers are and where they want to go */
export function topRoutes(now = Date.now()) {
    const { travelers } = traffic(now);
    return countBy(ofType(thisWeek(now), 'search'), (e) =>
        e.search!.destination && `${travelers.get(e.userId)!.city}|${e.search!.destination.split(',')[0]}`,
    ).slice(0, 3).map(([route, searches]) => {
        const [from, to] = route.split('|');
        return { from, to, searches };
    });
}

export function latestEvents(count: number, now = Date.now()): TrafficEvent[] {
    return traffic(now).events.slice(-count).reverse();
}

export interface TravelerActivity extends Traveler {
    segment: UserSegment2;
    /** Oldest first, never empty */
    events: TrafficEvent[];
    searches: number;
    clicks: number;
    bookings: number;
    lastActive: number;
}

/** The rules of dbt_transform/models/marts/marketing/mart_user_segments.sql, in the same order */
function segmentOf(events: TrafficEvent[], now: number): UserSegment2 {
    const bookings = ofType(events, 'booking');
    const recent = (e: TrafficEvent) => now - e.time <= 2 * DAY;
    if (bookings.length * AVERAGE_BOOKING_VALUE > 500) return 'high_value';
    if (now - events[0].time <= 7 * DAY) return 'new_user';
    if (now - events[events.length - 1].time > 30 * DAY && bookings.length > 0) return 'at_risk';
    if (ofType(events, 'search').some(recent) && !bookings.some(recent)) return 'abandoned_search';
    return 'regular';
}

export function travelerActivity(now = Date.now()): TravelerActivity[] {
    const { travelers, events } = traffic(now);
    const byUser = new Map<string, TrafficEvent[]>();
    for (const event of events) {
        const own = byUser.get(event.userId);
        if (own) own.push(event);
        else byUser.set(event.userId, [event]);
    }
    // A traveler whose first visit is still to come today is not known yet
    return [...travelers.values()].flatMap((traveler) => {
        const own = byUser.get(traveler.userId);
        return own ? [{
            ...traveler,
            segment: segmentOf(own, now),
            events: own,
            searches: ofType(own, 'search').length,
            clicks: ofType(own, 'click').length,
            bookings: ofType(own, 'booking').length,
            lastActive: own[own.length - 1].time,
        }] : [];
    });
}

/** A traveler's last searches and everything they did since the oldest of them */
export function recentHistory({ events }: TravelerActivity, limit = 8) {
    const searches = ofType(events, 'search').slice(-limit);
    return {
        searchHistory: searches.map((e): UserSearchEvent => ({
            query: e.search!.query,
            timestamp: e.timestamp,
            resultsCount: e.search!.resultsCount,
            clicked: e.search!.clickedPosition !== undefined,
            destination: e.search!.clickedDestination,
        })).reverse(),
        activityEvents: events.filter((e) => e.time >= searches[0].time)
            .map(({ type, description, timestamp }): ActivityEvent => ({ type, description, timestamp })).reverse(),
    };
}

/** Rows per warehouse table now, and how many of them there were when the UTC day began */
export function tableRows(now = Date.now()) {
    const { travelers, events } = traffic(now);
    const before = events.filter((e) => e.time < utcMidnight(now));
    const rows = (count: (events: TrafficEvent[]) => number) => ({ count: count(events), previousCount: count(before) });

    const searches = rows((all) => ofType(all, 'search').length);
    const clicks = rows((all) => ofType(all, 'click').length);
    const bookings = rows((all) => ofType(all, 'booking').length);
    const users = rows((all) => new Set(all.map((e) => e.userId)).size);
    return [
        { table: 'raw.search_events', ...searches },
        { table: 'raw.click_events', ...clicks },
        { table: 'raw.conversion_events', ...bookings },
        { table: 'stg_search_events', ...searches },
        { table: 'stg_click_events', ...clicks },
        { table: 'stg_conversion_events', ...bookings },
        { table: 'dim_users', ...users },
        { table: 'mart_user_segments', ...users },
        // One row per day and platform
        { table: 'fct_search_funnel', ...rows((all) => new Set(all.map((e) => `${utcMidnight(e.time)} ${travelers.get(e.userId)!.platform}`)).size) },
    ];
}
