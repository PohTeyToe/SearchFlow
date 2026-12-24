import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { mockApi } from '../services/mockApi';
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
    it('gives the figures documented for a fixed clock', async () => {
        expect(await funnelAt('2026-12-24T12:00:00Z')).toMatchObject({
            searches: 4891, clicks: 1554, conversions: 192, bookingShortfall: 200, revenueAtRisk: 90000,
        });
    });

    it('never lets the 7-day total fall within a UTC day', async () => {
        const totals: number[] = [];
        for (const hour of [0, 6, 12, 18, 23]) {
            totals.push((await funnelAt(`2026-12-24T${String(hour).padStart(2, '0')}:30:00Z`)).searches);
        }
        expect(totals).toEqual([...totals].sort((a, b) => a - b));
    });

    it('keeps every profile consistent with its segment and last activity', async () => {
        for (const user of await call(mockApi.getUsers())) {
            const profile = (await call(mockApi.getUserProfile(user.userId)))!;
            const lastActive = Date.parse(user.lastActive);
            const idleHours = (Date.now() - lastActive) / HOUR;
            if (user.segment === 'at_risk') expect(idleHours).toBeGreaterThan(30 * 24);
            if (user.segment === 'abandoned_search') {
                expect(idleHours).toBeLessThan(48);
                expect(profile.activityEvents.map((e) => e.type)).not.toContain('booking');
            }
            for (const event of [...profile.searchHistory, ...profile.activityEvents]) {
                expect(Date.parse(event.timestamp)).toBeLessThanOrEqual(Date.parse(profile.lastActive));
            }
            const total = profile.shapValues.reduce((sum, s) => sum + s.value, 0);
            expect(total).toBeCloseTo(profile.churnPrediction.probability - 0.35, 2);
            expect(Math.max(...profile.shapValues.map((s) => Math.abs(s.value)))).toBeLessThan(0.35);
        }
    });

    it('returns the same profile content on every request', async () => {
        const content = async () => {
            const { searchHistory, recommendations } = (await call(mockApi.getUserProfile('user_1008')))!;
            return [searchHistory.map((s) => [s.query, s.destination]), recommendations];
        };
        expect(await content()).toEqual(await content());
    });

    it('counts the same users and segments everywhere', async () => {
        const users = await call(mockApi.getUsers());
        const segments = await call(mockApi.getUserSegments());
        expect(segments.map((s) => [s.segmentId, s.userCount])).toEqual([
            ['high_value', 6], ['regular', 6], ['new_user', 5], ['at_risk', 7], ['abandoned_search', 6],
        ]);
        expect(segments.reduce((sum, s) => sum + s.userCount, 0)).toBe(users.length);
        const rows = await call(mockApi.getRecordCounts());
        for (const table of ['dim_users', 'mart_user_segments']) {
            expect(rows.find((r) => r.table === table)).toMatchObject({ count: users.length, deltaPercent: 0 });
        }
    });

    it('answers with the figures the pages show', async () => {
        vi.setSystemTime(new Date('2026-12-24T12:00:00Z'));
        const ask = async (q: string) => (await call(mockApi.askAssistant(q))).answer;
        const segments = await ask('Break down user segments');
        for (const line of ['**High Value:** 6 users (avg churn 14%)', '**At Risk:** 7 users (avg churn 73%)', '**Abandoned:** 6 users (avg churn 78%)']) {
            expect(segments).toContain(line);
        }
        expect(await ask('Which users have high churn risk')).toContain('**13 users**');
        expect(await ask('Why is user_9999 at risk?')).toContain("couldn't find **user_9999**");
        const funnel = await ask('Show conversion funnel');
        expect(funnel).toMatch(/Search-to-booking rate:\*\* (3\.9|4\.0)%/);
        expect(funnel).toContain('between click and booking: 88%');
    });
});
