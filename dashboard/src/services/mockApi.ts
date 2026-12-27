import type { DAG, DAGRun, DataQualityMetric, RecordCount, PipelineMetrics, SearchFunnelData, SearchQuery, UserSegment, User, UserProfile, UserRecommendation, ShapFactor, UserSegment2 } from '../types';
import { churnRiskLevel, sleep } from '../utils';
import { AVERAGE_BOOKING_VALUE, summarizeFunnel, TARGET_BOOKING_PERCENT } from '../utils/funnel';
import { runsLocally } from './runsLocally';
import dbtTests from './dbtTests.json';
import { dagRuns, dags, pipelineMetrics } from './samplePipelines';
import {
    DAY, funnelByDay, latestEvents, recentHistory, seededRandom, tableRows, topDestinations, topQueries, topRoutes,
    travelerActivity, type TravelerActivity,
} from './sampleData';

// Simulated delay for API calls
const API_DELAY = 300;

const SEGMENT_NAMES: Record<UserSegment2, string> = {
    high_value: 'High Value',
    regular: 'Regular',
    new_user: 'New User',
    at_risk: 'At Risk',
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

// Feature definitions for SHAP values
const FEATURE_LABELS: Record<string, string> = {
    lead_time: 'Lead time (days)',
    total_stay_nights: 'Total stay nights',
    adr: 'Avg daily rate ($)',
    is_repeated_guest: 'Repeated guest',
    previous_cancellations: 'Previous cancellations',
    previous_bookings_not_canceled: 'Previous completed',
    booking_changes: 'Booking changes',
    total_of_special_requests: 'Special requests',
    days_in_waiting_list: 'Waiting list days',
    guests_total: 'Total guests',
    deposit_type_encoded: 'Deposit type',
    market_segment_encoded: 'Market segment',
    customer_type_encoded: 'Customer type',
    weekend_stay_ratio: 'Weekend ratio',
};

const FEATURES = Object.keys(FEATURE_LABELS);

// Segment-specific feature biases: which features matter most for each segment
const SEGMENT_BIASES: Record<string, number[]> = {
    high_value:       [0.5, 0.3, 0.8, 2.5, 1.2, 0.6, 1.5, 2.0, 0.4, 1.8, 0.7, 1.0, 1.3, 0.9],
    at_risk:          [1.8, 2.5, 1.2, 0.5, 0.8, 1.5, 0.6, 0.3, 2.0, 0.4, 1.1, 0.7, 0.9, 1.6],
    new_user:         [2.0, 0.8, 0.5, 0.3, 1.5, 2.2, 0.6, 0.4, 1.2, 1.8, 0.9, 1.4, 0.8, 1.0],
    regular:          [0.6, 1.5, 2.0, 1.8, 0.4, 0.8, 1.2, 0.5, 0.3, 2.2, 1.0, 0.6, 1.1, 0.7],
    abandoned_search: [1.2, 1.8, 2.5, 0.4, 0.6, 0.8, 0.3, 0.5, 2.2, 1.5, 1.3, 0.9, 0.7, 1.1],
};

function generateShapValues(probability: number, seed: number, segment?: string): ShapFactor[] {
    const rng = seededRandom(seed * 7919);  // larger prime for more spread
    const baseValue = 0.35;
    const diff = probability - baseValue;
    const biases = segment && SEGMENT_BIASES[segment] ? SEGMENT_BIASES[segment] : FEATURES.map(() => 1);

    // Generate raw values with segment-specific biases for variety
    const rawValues = FEATURES.map((_, i) => {
        const base = (rng() - 0.5) * 0.1;
        // Apply bias and per-user variation
        return base * biases[i] * (0.5 + rng());
    });
    // Spread the remainder evenly so contributions add up to probability - baseValue.
    // Rescaling by diff / sum instead blows up whenever the raw sum is near zero.
    const remainder = (diff - rawValues.reduce((a, b) => a + b, 0)) / FEATURES.length;
    const contributions = rawValues.map(v => v + remainder);

    return FEATURES.map((feature, i) => ({
        feature,
        featureLabel: FEATURE_LABELS[feature],
        value: Math.round(contributions[i] * 1000) / 1000,
        direction: (contributions[i] >= 0 ? 'increases' : 'decreases') as 'increases' | 'decreases',
    })).sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
}

/** Demo score: a base range per segment, higher the longer someone has been away */
const CHURN_RANGE: Record<UserSegment2, [number, number]> = {
    high_value: [0.06, 0.38],
    regular: [0.18, 0.62],
    new_user: [0.24, 0.55],
    at_risk: [0.6, 0.94],
    abandoned_search: [0.4, 0.78],
};

function toUser({ userId, segment, lastActive }: TravelerActivity): User {
    const id = parseInt(userId.split('_')[1]);
    const [low, high] = CHURN_RANGE[segment];
    const idleShare = Math.min(1, Math.floor((Date.now() - lastActive) / DAY) / 45);
    const position = 0.75 * seededRandom(id * 37)() + 0.25 * idleShare;
    const probability = Math.round((low + position * (high - low)) * 100) / 100;
    return {
        userId,
        segment,
        lastActive: new Date(lastActive).toISOString(),
        churnPrediction: {
            probability,
            riskLevel: churnRiskLevel(probability),
            topFactors: generateShapValues(probability, id, segment).slice(0, 3),
            baseValue: 0.35,
        },
    };
}

const currentUsers = (): User[] => travelerActivity().map(toUser);

/** Places the traveler searched for, then the week's most searched places they have not looked at */
function recommend(traveler: TravelerActivity): UserRecommendation[] {
    const searched = new Map<string, number>();
    for (const { search } of traveler.events) {
        if (search?.destination) searched.set(search.destination, (searched.get(search.destination) ?? 0) + 1);
    }
    const own = [...searched].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([destination, times]) => ({
        destination,
        score: 0.95 - 0.4 / (times + 1),
        reason: `Searched ${times === 1 ? 'once' : `${times} times`} in the last 60 days`,
    }));
    const popular = topDestinations().filter((d) => !searched.has(d.destination)).slice(0, 2).map((d, i) => ({
        destination: d.destination,
        score: 0.62 - i * 0.05,
        reason: `${d.searches} searches by all travelers this week`,
    }));
    return [...own, ...popular];
}

function generateUserProfile(userId: string): UserProfile | null {
    const traveler = travelerActivity().find(t => t.userId === userId);
    if (!traveler) return null;
    const user = toUser(traveler);
    return {
        ...user,
        shapValues: generateShapValues(user.churnPrediction.probability, parseInt(userId.split('_')[1]), user.segment),
        ...recentHistory(traveler),
        recommendations: recommend(traveler),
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

// Mock chat responses
function getMockChatResponse(question: string): { answer: string; toolsUsed: string[] } {
    const q = question.toLowerCase();

    if (q.includes('churn') || q.includes('cancel') || q.includes('risk') || q.includes('user_')) {
        const userMatch = q.match(/user_(\d+)/);
        if (userMatch) {
            const user = currentUsers().find(u => u.userId === `user_${userMatch[1]}`);
            if (!user) {
                return { answer: `I couldn't find **user_${userMatch[1]}**. Check the ID on the Users page.`, toolsUsed: ['sql_query'] };
            }
            const factors = user.churnPrediction.topFactors
                .map(f => `• **${f.featureLabel}**: ${f.value > 0 ? '+' : ''}${f.value.toFixed(3)} (${f.direction} risk)`)
                .join('\n');
            return {
                answer: `**${user.userId}** has a cancellation probability of **${(user.churnPrediction.probability * 100).toFixed(0)}%** (${user.churnPrediction.riskLevel} risk).\n\nSegment: ${user.segment.replace('_', ' ')}\n\nTop contributing factors:\n${factors}\n\nRecommendation: ${user.churnPrediction.riskLevel === 'high' ? 'Trigger a personalized re-engagement campaign with destination deals matching their search history.' : 'Continue monitoring — no immediate action needed.'}`,
                toolsUsed: ['churn_prediction', 'shap_explainer'],
            };
        }
        const highRisk = currentUsers().filter(u => u.churnPrediction.riskLevel === 'high');
        const leadingFactors = highRisk.flatMap(u => u.churnPrediction.topFactors.find(f => f.direction === 'increases')?.featureLabel ?? []);
        const count = (label: string) => leadingFactors.filter(l => l === label).length;
        const [topFactor] = [...new Set(leadingFactors)].sort((a, b) => count(b) - count(a));
        return {
            answer: `Currently **${highRisk.length} users** are classified as high cancellation risk (70% probability or more).${topFactor ? ` The most common leading factor is **${topFactor}**, for ${count(topFactor)} of them.` : ''} Check the Users page for the full breakdown.`,
            toolsUsed: ['churn_prediction', 'sql_query'],
        };
    }

    if (q.includes('conversion') || q.includes('funnel') || q.includes('rate')) {
        const { searches, clicks, conversions, revenueAtRisk } = summarizeFunnel(funnelByDay());
        const lostBeforeClick = 1 - clicks / searches;
        const lostBeforeBooking = 1 - conversions / clicks;
        const biggest = lostBeforeBooking > lostBeforeClick
            ? `between click and booking: ${(lostBeforeBooking * 100).toFixed(0)}% of clicks don't end in a booking`
            : `between search and click: ${(lostBeforeClick * 100).toFixed(0)}% of searches don't lead to a click`;
        return {
            answer: `Over the last 7 days:\n• **Total searches:** ${searches.toLocaleString()}\n• **Click-through rate:** ${(clicks / searches * 100).toFixed(1)}%\n• **Search-to-booking rate:** ${(conversions / searches * 100).toFixed(1)}%\n• **Revenue at risk:** $${revenueAtRisk.toLocaleString()} against an assumed ${TARGET_BOOKING_PERCENT}% booking target, at an assumed $${AVERAGE_BOOKING_VALUE} each\n\nThe biggest drop-off is ${biggest}.`,
            toolsUsed: ['sql_query', 'funnel_analysis'],
        };
    }

    if (q.includes('destination') || q.includes('trending') || q.includes('popular')) {
        const top = topDestinations();
        const lines = top.map(({ destination, searches, change }, i) =>
            `${i + 1}. **${destination}** — ${searches} searches${change === undefined ? '' : ` (${change > 0 ? '+' : ''}${change}%)`}`);
        const fastest = [...top].sort((a, b) => (b.change ?? -Infinity) - (a.change ?? -Infinity))[0];
        return {
            answer: `Most searched destinations this week, compared with the week before:\n${lines.join('\n')}${fastest?.change && fastest.change > 0 ? `\n\n${fastest.destination.split(',')[0]} is growing fastest of these.` : ''}`,
            toolsUsed: ['sql_query', 'recommendation_engine'],
        };
    }

    if (q.includes('segment') || q.includes('user')) {
        const users = currentUsers();
        const segments = SEGMENTS.map((segment) => {
            const members = users.filter(u => u.segment === segment);
            const avgChurn = members.reduce((sum, u) => sum + u.churnPrediction.probability, 0) / members.length;
            return { name: SEGMENT_NAMES[segment], count: members.length, avgChurn };
        }).filter(s => s.count > 0);
        const lines = segments.map(s => `• **${s.name}:** ${s.count} users (avg cancellation risk ${(s.avgChurn * 100).toFixed(0)}%)`);
        const [first, second] = [...segments].sort((a, b) => b.avgChurn - a.avgChurn);
        const urgent = first.count + second.count;
        return {
            answer: `User segment breakdown:\n${lines.join('\n')}\n\n${first.name} and ${second.name} have the highest average cancellation risk. Together they are ${(urgent / users.length * 100).toFixed(0)}% of users.`,
            toolsUsed: ['sql_query', 'churn_prediction'],
        };
    }

    return {
        answer: `I can help with cancellation risk, funnel metrics, destination trends, and user segments. Try asking:\n• "Why is user_1008 at risk of canceling?"\n• "What's the conversion rate this week?"\n• "Which destinations are trending?"\n• "Break down the user segments"`,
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
        return funnelByDay();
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
        // Try the real assistant first when it can be there, fall back to mock
        if (!runsLocally) {
            await sleep(800);
            return { ...getMockChatResponse(question), isDemo: true };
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
        return { ...getMockChatResponse(question), isDemo: true };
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
