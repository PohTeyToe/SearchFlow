import type { DAG, DAGRun, DataQualityMetric, RecordCount, PipelineMetrics, SearchFunnelData, SearchQuery, UserSegment, User, UserProfile, UserRecommendation, ScoreFactor, UserSegment2 } from '../types';
import { churnRiskLevel, sleep } from '../utils';
import { AVERAGE_BOOKING_VALUE, summarizeFunnel, TARGET_BOOKING_PERCENT } from '../utils/funnel';
import { runsLocally } from './runsLocally';
import dbtTests from './dbtTests.json';
import { dagRuns, dags, pipelineMetrics } from './samplePipelines';
import {
    DAY, funnelByDay, latestEvents, recentHistory, tableRows, topDestinations, topQueries, topRoutes,
    travelerActivity, type TravelerActivity,
} from './sampleData';

// Simulated delay for API calls
const API_DELAY = 300;

const SEGMENT_NAMES: Record<UserSegment2, string> = {
    high_value: 'High Value',
    regular: 'Regular',
    new_user: 'New User',
    at_risk: 'Inactive',
    abandoned_search: 'Abandoned',
};
const SEGMENTS = Object.keys(SEGMENT_NAMES) as UserSegment2[];

function generateRecordCounts(): RecordCount[] {
    const updatedAt = new Date().toISOString();
    return tableRows().map(({ table, count, previousCount }) => ({
        table,
        count,
        previousCount,
        delta: count - previousCount,
        deltaPercent: previousCount > 0 ? Math.round(((count - previousCount) / previousCount) * 1000) / 10 : 0,
        updatedAt,
    }));
}

function generateUserSegments(): UserSegment[] {
    const travelers = travelerActivity();
    return SEGMENTS.map((segment) => {
        const members = travelers.filter((t) => t.segment === segment);
        const searches = members.reduce((sum, t) => sum + t.searches, 0);
        const bookings = members.reduce((sum, t) => sum + t.bookings, 0);
        return {
            segmentId: segment,
            name: SEGMENT_NAMES[segment],
            userCount: members.length,
            avgSearches: members.length > 0 ? searches / members.length : 0,
            conversionRate: searches > 0 ? (bookings / searches) * 100 : 0,
        };
    });
}

// Segment already depends on recency. Only count time away once.
export function demoScore(daysIdle: number, searches: number, clicks: number) {
    const missed = searches - clicks;
    const factor = (feature: string, featureLabel: string, points: number): ScoreFactor => ({
        feature, featureLabel, value: points / 100, direction: points >= 0 ? 'increases' : 'decreases',
    });
    const topFactors = [
        factor('inactivity', daysIdle + ' days idle', Math.min(45, daysIdle)),
        factor('unclicked', missed + ' of ' + searches + ' without a click', Math.round(30 * missed / searches) - 15),
    ].sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
    const baseValue = 0.40;
    const score = Math.round(100 * topFactors.reduce((sum, f) => sum + f.value, baseValue)) / 100;
    return { score, riskLevel: churnRiskLevel(score), topFactors, baseValue };
}

function activityTotals({ lastActive, searches, clicks, bookings }: TravelerActivity, now: number) {
    return { searches, clicks, bookings, daysIdle: Math.floor((now - lastActive) / DAY) };
}

function toUser(traveler: TravelerActivity, now: number): User {
    const { userId, segment, lastActive } = traveler;
    const { daysIdle, searches, clicks } = activityTotals(traveler, now);
    return {
        userId,
        segment,
        lastActive: new Date(lastActive).toISOString(),
        riskScore: demoScore(daysIdle, searches, clicks),
    };
}

const currentUsers = (now = Date.now()): User[] => travelerActivity(now).map(t => toUser(t, now));

/** Places the traveler searched for, then the week's most searched places they have not looked at */
function recommend(traveler: TravelerActivity, now: number): UserRecommendation[] {
    const searched = new Map<string, number>();
    for (const { search } of traveler.events) {
        if (search?.destination) searched.set(search.destination, (searched.get(search.destination) ?? 0) + 1);
    }
    const own = [...searched].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([destination, times]) => ({
        destination,
        reason: `Searched ${times === 1 ? 'once' : `${times} times`} in the last 60 days`,
    }));
    const popular = topDestinations(now).filter((d) => !searched.has(d.destination)).slice(0, 2).map(d => ({
        destination: d.destination,
        reason: `${d.searches} searches by all travelers this week`,
    }));
    return [...own, ...popular];
}

function generateUserProfile(userId: string): UserProfile | null {
    const now = Date.now();
    const traveler = travelerActivity(now).find(t => t.userId === userId);
    if (!traveler) return null;
    const user = toUser(traveler, now);
    return {
        ...user,
        totals: activityTotals(traveler, now),
        ...recentHistory(traveler),
        recommendations: recommend(traveler, now),
    };
}

/** The feed names no one, so it tells the same events in the third person */
function generateRealtimeEvents(): { type: string; message: string; timestamp: string }[] {
    return latestEvents(5).map(({ type, description, timestamp }) => ({
        type,
        message: `A traveler ${description[0].toLowerCase()}${description.slice(1)}`,
        timestamp,
    }));
}

// The dashboard and Search Analytics share a query. Keep the time and days
// together so a delayed answer can cite the exact snapshot visible at send.
function funnelSnapshot(asOf = Date.now()) {
    return { asOf, days: funnelByDay(asOf) };
}
let displayedFunnel: ReturnType<typeof funnelSnapshot> | undefined;

// Mock chat responses
function getMockChatResponse(question: string, snapshot: ReturnType<typeof funnelSnapshot>): { answer: string; toolsUsed: string[] } {
    const q = question.toLowerCase();

    if (q.includes('score') || q.includes('churn') || q.includes('cancel') || q.includes('risk') || q.includes('user_')) {
        const userMatch = q.match(/user_(\d+)/);
        if (userMatch) {
            const user = currentUsers().find(u => u.userId === `user_${userMatch[1]}`);
            if (!user) {
                return { answer: `I couldn't find **user_${userMatch[1]}**. Check the ID on the Users page.`, toolsUsed: [] };
            }
            const factors = user.riskScore.topFactors
                .map(f => `• **${f.featureLabel}** ${f.value > 0 ? '+' : ''}${Math.round(f.value * 100)} pts`)
                .join('\n');
            return {
                answer: `**${user.userId}** has a demo score of **${Math.round(user.riskScore.score * 100)} pts** (${user.riskScore.riskLevel}). The rules start at 40 pts and use the last 60 days of activity.\n\n${factors}\n\nThe booking model is separate and does not run in this demo.`,
                toolsUsed: [],
            };
        }
        const highRisk = currentUsers().filter(u => u.riskScore.riskLevel === 'high');
        const leadingFactors = highRisk.flatMap(u => u.riskScore.topFactors.find(f => f.direction === 'increases')?.featureLabel ?? []);
        const count = (label: string) => leadingFactors.filter(l => l === label).length;
        const [topFactor] = [...new Set(leadingFactors)].sort((a, b) => count(b) - count(a));
        return {
            answer: `Currently **${highRisk.length} users** have a high demo score (70 pts or more).${topFactor ? ` The most common leading factor is **${topFactor}**, for ${count(topFactor)} of them.` : ''} Check the Users page for the full breakdown.`,
            toolsUsed: [],
        };
    }

    if (q.includes('conversion') || q.includes('funnel') || q.includes('rate')) {
        const { searches, clicks, conversions, revenueAtRisk } = summarizeFunnel(snapshot.days);
        const lostBeforeClick = 1 - clicks / searches;
        const lostBeforeBooking = 1 - conversions / clicks;
        const biggest = lostBeforeBooking > lostBeforeClick
            ? `between click and booking: ${(lostBeforeBooking * 100).toFixed(0)}% of clicks don't end in a booking`
            : `between search and click: ${(lostBeforeClick * 100).toFixed(0)}% of searches don't lead to a click`;
        return {
            answer: `Last 7 days as of ${new Date(snapshot.asOf).toISOString().slice(0, 19).replace('T', ' ')} UTC:\n• **Total searches:** ${searches.toLocaleString()}\n• **Click-through rate:** ${(clicks / searches * 100).toFixed(1)}%\n• **Search-to-booking rate:** ${(conversions / searches * 100).toFixed(1)}%\n• **Gap to booking target:** $${revenueAtRisk.toLocaleString()} against an assumed ${TARGET_BOOKING_PERCENT}% booking target, at an assumed $${AVERAGE_BOOKING_VALUE} each\n\nThe biggest drop-off is ${biggest}.`,
            toolsUsed: [],
        };
    }

    if (q.includes('destination') || q.includes('trending') || q.includes('popular')) {
        const top = topDestinations();
        const lines = top.map(({ destination, searches, change }, i) =>
            `${i + 1}. **${destination}** — ${searches} searches${change === undefined ? '' : ` (${change > 0 ? '+' : ''}${change}%)`}`);
        const fastest = [...top].sort((a, b) => (b.change ?? -Infinity) - (a.change ?? -Infinity))[0];
        return {
            answer: `Most searched destinations this week, compared with the week before:\n${lines.join('\n')}${fastest?.change && fastest.change > 0 ? `\n\n${fastest.destination.split(',')[0]} is growing fastest of these.` : ''}`,
            toolsUsed: [],
        };
    }

    if (q.includes('segment') || q.includes('user')) {
        const users = currentUsers();
        const segments = SEGMENTS.map((segment) => {
            const members = users.filter(u => u.segment === segment);
            const avgChurn = members.reduce((sum, u) => sum + u.riskScore.score, 0) / members.length;
            return { name: SEGMENT_NAMES[segment], count: members.length, avgChurn };
        }).filter(s => s.count > 0);
        const lines = segments.map(s => `• **${s.name}:** ${s.count} users (avg demo score ${(s.avgChurn * 100).toFixed(0)} pts)`);
        const [first, second] = [...segments].sort((a, b) => b.avgChurn - a.avgChurn);
        const urgent = first.count + second.count;
        return {
            answer: `User segment breakdown:\n${lines.join('\n')}\n\n${first.name} and ${second.name} have the highest average demo scores. Together they are ${(urgent / users.length * 100).toFixed(0)}% of users.`,
            toolsUsed: [],
        };
    }

    return {
        answer: `I can help with demo scores, funnel metrics, destination trends, and user segments. Try asking:\n• "Explain the demo score for user_1008"\n• "What's the conversion rate this week?"\n• "Which destinations are trending?"\n• "Break down the user segments"`,
        toolsUsed: [],
    };
}

// API Functions
export const mockApi = {
    async getDags(): Promise<DAG[]> {
        await sleep(API_DELAY);
        return dags();
    },

    async getDagRuns(dagId?: string): Promise<DAGRun[]> {
        await sleep(API_DELAY);
        const runs = dagRuns();
        return dagId ? runs.filter(r => r.dagId === dagId) : runs;
    },

    async getQualityMetrics(): Promise<DataQualityMetric[]> {
        await sleep(API_DELAY);
        return dbtTests as DataQualityMetric[];
    },

    async getRecordCounts(): Promise<RecordCount[]> {
        await sleep(API_DELAY);
        return generateRecordCounts();
    },

    async getPipelineMetrics(): Promise<PipelineMetrics> {
        await sleep(API_DELAY);
        return pipelineMetrics();
    },

    async getSearchFunnelData(): Promise<SearchFunnelData[]> {
        await sleep(API_DELAY);
        displayedFunnel = funnelSnapshot();
        return displayedFunnel.days;
    },

    async getTopQueries(): Promise<SearchQuery[]> {
        await sleep(API_DELAY);
        return topQueries();
    },

    async getUserSegments(): Promise<UserSegment[]> {
        await sleep(API_DELAY);
        return generateUserSegments();
    },

    async search(query: string): Promise<SearchQuery[]> {
        await sleep(API_DELAY + 200);
        return topQueries().filter(q =>
            q.query.toLowerCase().includes(query.trim().toLowerCase())
        );
    },

    async getUsers(): Promise<User[]> {
        await sleep(API_DELAY);
        return currentUsers();
    },

    async getTopRoutes() {
        await sleep(API_DELAY);
        return topRoutes();
    },

    async getUserProfile(userId: string): Promise<UserProfile | null> {
        await sleep(API_DELAY);
        return generateUserProfile(userId);
    },

    async askAssistant(question: string): Promise<{ answer: string; toolsUsed: string[]; isDemo?: boolean }> {
        const snapshot = displayedFunnel ?? funnelSnapshot();
        // Try the real assistant first when it can be there, fall back to mock
        if (!runsLocally) {
            await sleep(800);
            return { ...getMockChatResponse(question, snapshot), isDemo: true };
        }
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 2000);
        try {
            const res = await fetch('http://localhost:8001/ask', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ question }),
                signal: controller.signal,
            });
            if (res.ok) {
                const { answer, tools_used } = await res.json();
                if (typeof answer === 'string' && answer.trim()) {
                    // The service lists a tool once per call
                    return { answer, toolsUsed: [...new Set<string>(tools_used ?? [])] };
                }
            }
        } catch {
            // Fall back to mock
        } finally {
            clearTimeout(timeout);
        }
        await sleep(800);
        return { ...getMockChatResponse(question, snapshot), isDemo: true };
    },

    async getRealtimeEvents(): Promise<{ type: string; message: string; timestamp: string }[]> {
        await sleep(100);
        return generateRealtimeEvents();
    },

    async getRawLargeDataset(): Promise<{ timestamp: number; value: number; type: 'search' | 'booking' | 'error' }[]> {
        // SCENARIO: Simulating a heavy payload that causes Main Thread freeze if not handled
        await sleep(600); // Slightly longer delay for "large" data

        const count = 15000; // 15k points to match the "10,000+" claim
        const data = new Array(count);
        const now = Date.now();
        const twoWeeks = 14 * 24 * 60 * 60 * 1000;

        for (let i = 0; i < count; i++) {
            // Generate clustered data to simulate real patterns (peaks during day vs night)
            const timeOffset = Math.floor((i / count) * twoWeeks);
            // Add some randomness to value
            const baseValue = 50 + Math.sin(i / 100) * 30 + Math.random() * 20;

            data[i] = {
                timestamp: now - twoWeeks + timeOffset,
                value: Math.max(0, baseValue),
                type: Math.random() > 0.95 ? 'error' : (Math.random() > 0.8 ? 'booking' : 'search')
            };
        }

        return data;
    }
};
