import React from 'react';
import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import { Search, MousePointerClick, CalendarDays, Plane } from 'lucide-react';
import { MainLayout } from '../components/layout';
import { UserHeader } from '../components/users/UserHeader';
import { ScoreBreakdown } from '../components/users/ScoreBreakdown';
import { ScoreExplanation } from '../components/users/ScoreExplanation';
import { SearchHistory } from '../components/users/SearchHistory';
import { RecommendationsList } from '../components/users/RecommendationsList';
import { ActivityTimeline } from '../components/users/ActivityTimeline';
import { MetricNumber } from '../components/motion/MetricNumber';
import { BlurFade } from '../components/effects/BlurFade';
import { mockApi } from '../services';
import { SkeletonCard } from '../components/ui';
import { formatShare } from '../utils';

interface StatCardProps {
    label: string;
    value: number;
    format?: (n: number) => string;
    icon: React.ReactNode;
    delay: number;
}

const StatCard: React.FC<StatCardProps> = ({ label, value, format, icon, delay }) => (
    <BlurFade delay={delay}>
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
            <div className="flex items-center gap-2 text-[var(--text-muted)] mb-2">
                {icon}
                <span className="text-xs font-medium uppercase tracking-wider">{label}</span>
            </div>
            <MetricNumber
                value={value}
                format={format || ((n) => Math.round(n).toLocaleString())}
                className="text-2xl font-bold text-[var(--text-primary)]"
            />
        </div>
    </BlurFade>
);

export const UserProfilePage: React.FC = () => {
    const { userId } = useParams<{ userId: string }>();

    const { data: profile } = useQuery({
        queryKey: ['user-profile', userId],
        queryFn: () => mockApi.getUserProfile(userId!),
        enabled: !!userId,
    });

    // Only a null profile means "no such user". Undefined means we have no answer yet.
    if (profile === undefined) {
        return (
            <MainLayout title="User Profile">
                <div className="space-y-6">
                    <SkeletonCard lines={3} />
                    <SkeletonCard lines={8} />
                    <SkeletonCard lines={6} />
                </div>
            </MainLayout>
        );
    }

    if (!profile) {
        return (
            <MainLayout title="User Not Found">
                <div className="text-center py-12 text-[var(--text-muted)]">
                    User {userId} not found
                </div>
            </MainLayout>
        );
    }

    const { searches, clicks, bookings, daysIdle } = profile.totals;

    return (
        <MainLayout title={profile.userId}>
            <motion.div
                className="space-y-6"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.25, ease: [0.2, 0, 0, 1] }}
            >
                {/* Header with RiskGauge */}
                <UserHeader user={profile} />

                {/* Stat strip */}
                <section aria-label="Activity over the last 60 days">
                    <h3 className="mb-2 text-sm text-[var(--text-secondary)]">Last 60 days · UTC</h3>
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                        <StatCard
                            label="Searches"
                            value={searches}
                            icon={<Search className="w-3.5 h-3.5" />}
                            delay={0.05}
                        />
                        <StatCard
                            label="Click Rate"
                            value={clicks}
                            format={(n) => formatShare(n, searches, 0)}
                            icon={<MousePointerClick className="w-3.5 h-3.5" />}
                            delay={0.15}
                        />
                        <StatCard
                            label="Days Since Active"
                            value={daysIdle}
                            icon={<CalendarDays className="w-3.5 h-3.5" />}
                            delay={0.2}
                        />
                        <StatCard
                            label="Bookings"
                            value={bookings}
                            icon={<Plane className="w-3.5 h-3.5" />}
                            delay={0.25}
                        />
                    </div>
                </section>

                {/* Activity score */}
                <div>
                    <ScoreBreakdown
                        factors={profile.riskScore.topFactors}
                        baseValue={profile.riskScore.baseValue}
                        finalScore={profile.riskScore.score}
                    />
                    <ScoreExplanation factors={profile.riskScore.topFactors} />
                </div>

                {/* Two-column: Search History + Recommendations */}
                <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-6">
                    <SearchHistory searches={profile.searchHistory} />
                    <RecommendationsList recommendations={profile.recommendations} />
                </div>

                {/* Activity Timeline */}
                <ActivityTimeline events={profile.activityEvents} />
            </motion.div>
        </MainLayout>
    );
};
