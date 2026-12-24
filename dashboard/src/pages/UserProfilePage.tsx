import React from 'react';
import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import { Search, MousePointerClick, CalendarDays, Plane } from 'lucide-react';
import { MainLayout } from '../components/layout';
import { UserHeader } from '../components/users/UserHeader';
import { ShapWaterfall } from '../components/users/ShapWaterfall';
import { ShapExplainer } from '../components/users/ShapExplainer';
import { SearchHistory } from '../components/users/SearchHistory';
import { RecommendationsList } from '../components/users/RecommendationsList';
import { ActivityTimeline } from '../components/users/ActivityTimeline';
import { AnimatedNumber } from '../components/motion/AnimatedNumber';
import { BlurFade } from '../components/effects/BlurFade';
import { useTick } from '../hooks';
import { mockApi } from '../services';
import { Button, SkeletonCard } from '../components/ui';
import { formatShare, parseTimestamp } from '../utils';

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
            <AnimatedNumber
                value={value}
                format={format || ((n) => Math.round(n).toLocaleString())}
                className="text-2xl font-bold text-[var(--text-primary)]"
                duration={0.8}
            />
        </div>
    </BlurFade>
);

export const UserProfilePage: React.FC = () => {
    const { userId } = useParams<{ userId: string }>();

    useTick(60000);

    const { data: profile, isError, isPaused, refetch } = useQuery({
        queryKey: ['user-profile', userId],
        queryFn: () => mockApi.getUserProfile(userId!),
        enabled: !!userId,
    });

    // Only a null profile means "no such user". Undefined means we have no answer yet.
    if (profile === undefined && !isError && !isPaused) {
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

    if (profile === undefined) {
        return (
            <MainLayout title="User Profile">
                <div role="alert" className="text-center py-12 text-[var(--text-muted)]">
                    <p className="mb-3">{userId} could not be loaded</p>
                    <Button size="sm" variant="secondary" onClick={() => refetch()}>Try again</Button>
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

    // The profile carries only recent history, so these are recent counts, not lifetime totals
    const recentSearches = profile.searchHistory.length;
    const clickedCount = profile.searchHistory.filter(s => s.clicked).length;
    const daysSinceActive = Math.max(0, Math.floor(
        (Date.now() - parseTimestamp(profile.lastActive).getTime()) / (1000 * 60 * 60 * 24)
    ));
    const bookings = profile.activityEvents.filter(e => e.type === 'booking').length;

    return (
        <MainLayout
            title={profile.userId}
            subtitle={`${profile.segment.replace('_', ' ')} segment`}
        >
            <motion.div
                className="space-y-6"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.25, ease: [0.2, 0, 0, 1] }}
            >
                {/* Header with RiskGauge */}
                <UserHeader user={profile} />

                {/* Stat strip */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                    <StatCard
                        label="Recent Searches"
                        value={recentSearches}
                        icon={<Search className="w-3.5 h-3.5" />}
                        delay={0.05}
                    />
                    <StatCard
                        label="Click Rate"
                        value={clickedCount}
                        format={(n) => formatShare(n, recentSearches, 0)}
                        icon={<MousePointerClick className="w-3.5 h-3.5" />}
                        delay={0.15}
                    />
                    <StatCard
                        label="Days Since Active"
                        value={daysSinceActive}
                        icon={<CalendarDays className="w-3.5 h-3.5" />}
                        delay={0.2}
                    />
                    <StatCard
                        label="Recent Bookings"
                        value={bookings}
                        icon={<Plane className="w-3.5 h-3.5" />}
                        delay={0.25}
                    />
                </div>

                {/* SHAP Waterfall + Explainer */}
                <div>
                    <ShapWaterfall
                        shapValues={profile.shapValues}
                        baseValue={profile.churnPrediction.baseValue}
                        finalPrediction={profile.churnPrediction.probability}
                    />
                    <ShapExplainer
                        shapValues={profile.shapValues}
                        riskLevel={profile.churnPrediction.riskLevel}
                    />
                </div>

                {/* Two-column: Search History + Recommendations */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <SearchHistory searches={profile.searchHistory} />
                    <RecommendationsList recommendations={profile.recommendations} />
                </div>

                {/* Activity Timeline */}
                <ActivityTimeline events={profile.activityEvents} />
            </motion.div>
        </MainLayout>
    );
};
