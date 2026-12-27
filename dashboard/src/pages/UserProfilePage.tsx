import React from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { MainLayout } from '../components/layout';
import { RiskGauge } from '../components/charts/RiskGauge';
import { ScoreBreakdown } from '../components/users/ScoreBreakdown';
import { ScoreExplanation } from '../components/users/ScoreExplanation';
import { SearchHistory } from '../components/users/SearchHistory';
import { RecommendationsList } from '../components/users/RecommendationsList';
import { ActivityTimeline } from '../components/users/ActivityTimeline';
import { SEGMENT_LABELS } from '../components/users/segments';
import { MetricNumber } from '../components/motion/MetricNumber';
import { LoadingRows, Notice } from '../components/ui/Notice';
import { mockApi } from '../services';
import { formatRelativeTime, formatShare } from '../utils';

const back = <Link to="/users" className="button"><ArrowLeft size={18} /> All users</Link>;

export const UserProfilePage: React.FC = () => {
    const { userId } = useParams<{ userId: string }>();

    const { data: profile, isError, refetch } = useQuery({
        queryKey: ['user-profile', userId],
        queryFn: () => mockApi.getUserProfile(userId!),
        enabled: !!userId,
    });

    // Only a null profile means "no such user". Undefined means we have no answer yet.
    if (profile === undefined) {
        return (
            <MainLayout title="User Profile" picture="people">
                {isError
                    ? <Notice alert text="This profile could not be loaded." action={<button type="button" className="button" onClick={() => refetch()}>Try again</button>} />
                    : <LoadingRows label="Loading profile" />}
            </MainLayout>
        );
    }

    if (!profile) {
        return (
            <MainLayout title="User Not Found" picture="lost">
                <Notice text={`User ${userId} not found`} action={back} />
            </MainLayout>
        );
    }

    const { searches, clicks, bookings, daysIdle } = profile.totals;
    const { score, baseValue, topFactors } = profile.riskScore;

    return (
        <MainLayout
            title={profile.userId}
            subtitle={`${SEGMENT_LABELS[profile.segment]} segment, last active ${formatRelativeTime(profile.lastActive)}`}
            picture="people"
            figures={
                <section className="figures-box" aria-label="Activity over the last 60 days">
                    <h2>Last 60 days · UTC</h2>
                    <div className="figures">
                        <p><span className="label">Searches</span><strong><MetricNumber value={searches} /></strong></p>
                        <p><span className="label">Click Rate</span><strong><MetricNumber value={clicks} format={(n) => formatShare(n, searches, 0)} /></strong></p>
                        <p><span className="label">Days Since Active</span><strong><MetricNumber value={daysIdle} /></strong></p>
                        <p><span className="label">Bookings</span><strong><MetricNumber value={bookings} /></strong></p>
                    </div>
                </section>
            }
        >
            <p className="back">{back}</p>
            <div className="profile">
                <div className="panel">
                    <div className="dial-box"><RiskGauge probability={score} size={190} /></div>
                    <ScoreBreakdown factors={topFactors} baseValue={baseValue} finalScore={score} userId={profile.userId} />
                    <ScoreExplanation factors={topFactors} />
                </div>
                <div className="profile-side">
                    <SearchHistory searches={profile.searchHistory} />
                    <RecommendationsList recommendations={profile.recommendations} />
                </div>
            </div>
            <ActivityTimeline events={profile.activityEvents} />
        </MainLayout>
    );
};
