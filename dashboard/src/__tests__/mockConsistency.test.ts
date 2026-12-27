import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { DAY, funnelByDay, latestEvents, travelerActivity, recentHistory } from '../services/sampleData';
import { demoScore, mockApi } from '../services/mockApi';
import { summarizeFunnel } from '../utils/funnel';

const HOUR = 3600000;

async function call<T>(request: Promise<T>): Promise<T> {
    await vi.runAllTimersAsync();
    return request;
}
const funnelAt = async (iso: string) => {
    vi.setSystemTime(new Date(iso));
    return summarizeFunnel(await call(mockApi.getSearchFunnelData()));
};

beforeAll(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-24T12:00:00Z'));
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
});
afterAll(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe('demo data', () => {
    it('never reveals a planned click before it happens', () => {
        const midnight = Date.parse('2026-12-24T00:00:00Z');
        const clicks = latestEvents(1000, midnight + DAY - 1)
            .filter(e => e.time > midnight && e.type === 'click');
        expect(clicks.length).toBeGreaterThan(0);
        for (const click of clicks.slice(0, 8)) {
            for (const time of [click.time - 1, click.time]) {
                const traveler = travelerActivity(time).find(t => t.userId === click.userId)!;
                const { activityEvents, searchHistory } = recentHistory(traveler);
                expect(searchHistory.filter(s => s.clicked)).toHaveLength(activityEvents.filter(e => e.type === 'click').length);
            }
        }
    });

    it('shows the actual demo calculation without implying a model or tool ran', async () => {
        const profile = (await call(mockApi.getUserProfile('user_1008')))!;
        const factors = profile.riskScore.topFactors;
        expect(factors.map(f => f.feature).sort()).toEqual(['inactivity', 'unclicked']);
        expect(factors.reduce((total, f) => total + f.value, profile.riskScore.baseValue)).toBeCloseTo(profile.riskScore.score, 8);
        expect(profile.recommendations.every(r => !('score' in r))).toBe(true);
        const reply = await call(mockApi.askAssistant('Why is user_1008 at risk?'));
        expect(reply.toolsUsed).toEqual([]);
        expect(reply.answer).toMatch(/demo score/i);
        expect(reply.answer).not.toMatch(/probability|campaign/i);
    });

    it('shows only the past, and the past does not change', async () => {
        const morning = await funnelAt('2026-12-24T06:30:00Z');
        const evening = await funnelAt('2026-12-24T18:30:00Z');
        expect(evening.searches).toBeGreaterThan(morning.searches);

        vi.setSystemTime(new Date('2026-12-24T06:30:00Z'));
        const early = await call(mockApi.getSearchFunnelData());
        vi.setSystemTime(new Date('2026-12-24T18:30:00Z'));
        expect((await call(mockApi.getSearchFunnelData())).slice(0, 6)).toEqual(early.slice(0, 6));
        for (const event of await call(mockApi.getRealtimeEvents())) {
            expect(Date.parse(event.timestamp)).toBeLessThanOrEqual(Date.now());
        }
    });

    it('keeps every finished UTC date unchanged across midnight', () => {
        const next = Date.parse('2027-01-01T00:00:00Z');
        expect(funnelByDay(next).slice(0, 6)).toEqual(funnelByDay(next - 1).slice(1));
        expect(latestEvents(100, next)).toEqual(latestEvents(100, next - 1));
    });

    it('answers from the displayed snapshot even when a booking arrives during the delay', async () => {
        const end = Date.parse('2026-12-27T23:59:59Z');
        const booking = latestEvents(500, end).find(e => e.type === 'booking' && e.time > end - DAY)!;
        vi.setSystemTime(booking.time - 500);
        const first = summarizeFunnel(await call(mockApi.getSearchFunnelData()));
        const asOf = new Date().toISOString().slice(0, 19).replace('T', ' ');
        vi.setSystemTime(booking.time + 2500);
        const ask = async () => (await call(mockApi.askAssistant('Show conversion funnel'))).answer;
        const reply = await ask();
        expect(reply).toContain(asOf);
        expect(reply).toContain('$' + first.revenueAtRisk.toLocaleString());
        expect(reply).toContain(first.bookingRate!.toFixed(1) + '%');
        const second = summarizeFunnel(await call(mockApi.getSearchFunnelData()));
        expect(second.conversions).toBeGreaterThan(first.conversions);
        expect(await ask()).toContain(second.bookingRate!.toFixed(1) + '%');
        vi.setSystemTime(new Date('2026-12-24T12:00:00Z'));
    });

    // A segment without members shows as a row of zeros and a filter with no results
    it.each(['2026-12-27T16:00:00Z', '2027-02-28T09:00:00Z', '2027-07-01T00:01:00Z'])('has travelers in every segment on %s', async (date) => {
        vi.setSystemTime(new Date(date));
        for (const { name, userCount } of await call(mockApi.getUserSegments())) {
            expect(userCount, name).toBeGreaterThanOrEqual(5);
        }
        // The assistant suggests asking about this one
        expect(await call(mockApi.getUserProfile('user_1008'))).toBeTruthy();
        vi.setSystemTime(new Date('2026-12-24T12:00:00Z'));
    });

    it('orders clear cases without a second adjustment for the segment', () => {
        const active = demoScore(0, 10, 10);
        const missed = demoScore(0, 10, 0);
        const away = demoScore(40, 10, 0);
        expect(active.score).toBeLessThan(missed.score);
        expect(missed.score).toBeLessThan(away.score);
        expect(away.riskLevel).toBe('high');
        expect(demoScore(59, 10, 0).score).toBeLessThanOrEqual(1);
        expect(away.topFactors.map(f => f.feature)).not.toContain('segment');
    });

    it('keeps every profile consistent with its segment, its history and its last activity', async () => {
        const start = Date.parse('2026-12-24T12:00:00Z');
        vi.setSystemTime(start);
        const users = await call(mockApi.getUsers());
        const now = Date.now();
        const activity = new Map(travelerActivity(now).map(t => [t.userId, t]));
        expect(users).toHaveLength(activity.size);
        expect(users.some(u => u.riskScore.riskLevel === 'high' && u.segment !== 'at_risk')).toBe(true);
        for (const user of users) {
            vi.setSystemTime(start);
            const profile = (await call(mockApi.getUserProfile(user.userId)))!;
            const { searchHistory, activityEvents, totals, riskScore } = profile;
            const t = activity.get(user.userId)!;
            const clicks = t.events.filter(e => e.type === 'click').length;
            expect(totals).toMatchObject({ searches: t.searches, clicks, bookings: t.bookings });
            expect(riskScore.topFactors.find(f => f.feature === 'unclicked')?.featureLabel)
                .toContain(`${t.searches - clicks} of ${t.searches}`);
            expect(riskScore.score).toBeGreaterThanOrEqual(0);
            expect(riskScore.score).toBeLessThanOrEqual(1);
            const idleHours = (now - Date.parse(user.lastActive)) / HOUR;
            expect(totals.daysIdle).toBe(Math.floor(idleHours / 24));
            expect(riskScore.topFactors.find(f => f.feature === 'inactivity')?.featureLabel)
                .toBe(totals.daysIdle + ' days idle');
            expect(profile.segment).toBe(user.segment);
            expect(profile.riskScore).toEqual(user.riskScore);
            const recent = t.events.filter(e => now - e.time <= 2 * DAY);
            if (user.segment === 'high_value') expect(totals.bookings).toBeGreaterThanOrEqual(2);
            if (user.segment === 'new_user') expect(now - t.events[0].time).toBeLessThanOrEqual(7 * DAY);
            if (user.segment === 'at_risk') {
                expect(totals.bookings).toBeGreaterThan(0);
                expect(idleHours).toBeGreaterThan(30 * 24);
            }
            if (user.segment === 'abandoned_search') {
                expect(recent.some(e => e.type === 'search')).toBe(true);
                expect(recent.some(e => e.type === 'booking')).toBe(false);
            }
            if (user.segment === 'regular') {
                expect(totals.bookings).toBeLessThan(2);
                expect(totals.bookings === 0 || idleHours <= 30 * 24).toBe(true);
            }

            // The timeline tells the same searches and clicks as the search table, and ends at "last active"
            expect(activityEvents[0].timestamp).toBe(profile.lastActive);
            expect(activityEvents.filter((e) => e.type === 'search').map((e) => [e.timestamp, e.description]))
                .toEqual(searchHistory.map((s) => [s.timestamp, `Searched for "${s.query}"`]));
            expect(activityEvents.filter((e) => e.type === 'click')).toHaveLength(searchHistory.filter((s) => s.clicked).length);
            for (const search of searchHistory) expect(search.clicked).toBe(search.destination !== undefined);

            const total = profile.riskScore.topFactors.reduce((sum, s) => sum + s.value, 0);
            expect(total).toBeCloseTo(profile.riskScore.score - profile.riskScore.baseValue, 8);
        }
    });

    it('counts the same users, searches and bookings everywhere', async () => {
        const users = await call(mockApi.getUsers());
        const segments = await call(mockApi.getUserSegments());
        const rows = await call(mockApi.getRecordCounts());
        const count = (table: string) => rows.find((r) => r.table === table)!.count;

        for (const segment of segments) {
            expect(users.filter((u) => u.segment === segment.segmentId)).toHaveLength(segment.userCount);
        }
        expect(count('dim_users')).toBe(users.length);
        expect(count('mart_user_segments')).toBe(users.length);

        const searches = segments.reduce((sum, s) => sum + s.userCount * s.avgSearches, 0);
        const bookings = segments.reduce((sum, s) => sum + (s.userCount * s.avgSearches * s.conversionRate) / 100, 0);
        expect(searches).toBeCloseTo(count('raw.search_events'), 3);
        expect(bookings).toBeCloseTo(count('raw.conversion_events'), 3);

        // The week is part of the 60 days, and a query is part of the week
        const week = summarizeFunnel(await call(mockApi.getSearchFunnelData()));
        expect(week.searches).toBeLessThan(count('raw.search_events'));
        const queries = await call(mockApi.getTopQueries());
        expect(queries.reduce((sum, q) => sum + q.count, 0)).toBeLessThan(week.searches);
    });

    it('answers with the figures the pages show', async () => {
        const ask = async (q: string) => (await call(mockApi.askAssistant(q))).answer;
        const users = await call(mockApi.getUsers());
        const segments = await ask('Break down user segments');
        for (const { name, userCount } of await call(mockApi.getUserSegments())) {
            expect(segments).toContain(`**${name}:** ${userCount} users`);
        }
        const highRisk = users.filter((u) => u.riskScore.riskLevel === 'high').length;
        const high = await ask('Which users have a high score?');
        expect(high).toContain(`**${highRisk} users**`);
        const daysAway = users.filter((u) => u.riskScore.riskLevel === 'high')
            .map((u) => Math.floor((Date.now() - Date.parse(u.lastActive)) / DAY));
        expect(high).toContain(`inactive for ${Math.min(...daysAway)} days or more`);
        expect(await ask('Why is user_9999 at risk?')).toContain("couldn't find **user_9999**");
        const { searches, revenueAtRisk } = summarizeFunnel(await call(mockApi.getSearchFunnelData()));
        const funnel = await ask('Show conversion funnel');
        expect(funnel).toContain(`**Total searches:** ${searches.toLocaleString()}`);
        expect(funnel).toContain(`$${revenueAtRisk.toLocaleString()}`);
    });

});

describe('demo pipelines', () => {
    it('runs each pipeline on its schedule and counts the tiles from those runs', async () => {
        vi.setSystemTime(new Date('2026-12-24T12:03:00Z'));
        const runs = await call(mockApi.getDagRuns());
        const minutes = (dagId: string) => runs.filter((r) => r.dagId === dagId).map((r) => new Date(r.startDate).toISOString().slice(11, 16));
        expect(minutes('searchflow_ingestion').slice(0, 2)).toEqual(['12:00', '11:55']);
        expect(minutes('searchflow_transformation').slice(0, 2)).toEqual(['12:00', '11:00']);
        expect(minutes('searchflow_reverse_etl').slice(0, 2)).toEqual(['12:00', '06:00']);
        expect(new Set(minutes('searchflow_model_monitoring'))).toEqual(new Set(['06:00']));
        expect(minutes('searchflow_training')).toEqual([]);

        const metrics = await call(mockApi.getPipelineMetrics());
        expect(metrics.totalRuns).toBe(runs.filter((r) => r.endDate).length);
        expect(metrics.successfulRuns + metrics.failedRuns).toBe(metrics.totalRuns);
        expect(metrics.failedRuns).toBe(runs.filter((r) => r.state === 'failed').length);
        for (const dag of await call(mockApi.getDags())) {
            expect(dag.lastRun).toEqual(runs.find((r) => r.dagId === dag.dagId));
        }
    });

    it('shows a run as running until its end', async () => {
        vi.setSystemTime(new Date('2026-12-24T12:00:01Z'));
        const [ingestion] = await call(mockApi.getDags());
        expect(ingestion.lastRun).toMatchObject({ state: 'running', startDate: '2026-12-24T12:00:00.000Z' });
        expect(ingestion.lastRun!.endDate).toBeUndefined();
    });
});

describe('dbt test results', () => {
    it('lists tests that exist in dbt_transform, without filler', async () => {
        const tests = await call(mockApi.getQualityMetrics());
        expect(new Set(tests.map((t) => t.testName)).size).toBe(tests.length);
        const models = readdirSync('../dbt_transform/models', { recursive: true, encoding: 'utf8' })
            .filter((path) => path.endsWith('.sql')).map((path) => basename(path, '.sql'));
        for (const { model } of tests) expect(model.startsWith('raw.') || models.includes(model), model).toBe(true);
        for (const readme of ['../README.md', 'README.md']) {
            expect(readFileSync(readme, 'utf8')).toContain(`${tests.length} dbt tests`);
        }
    });
});
