import React, { Suspense, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { MainLayout } from '../components/layout';
import { MetricNumber } from '../components/motion/MetricNumber';
import { AnimatedSparkline } from '../components/charts/AnimatedSparkline';
import { BagTag } from '../components/dashboard/BagTag';
import { LiveEventsFeed } from '../components/dashboard/LiveEventsFeed';
import { SearchCrowd } from '../components/dashboard/SearchCrowd';
import { ObjectIcon } from '../components/xray/objects';
import { Scanner } from '../components/xray/Scanner';
import { usePipelineStatus, useSearchFunnel } from '../hooks';
import { useMediaQuery } from '../hooks/useCustomHooks';
import { mockApi } from '../services';
import { describeFactor, formatRelativeTime, formatShare } from '../utils';
import { AVERAGE_BOOKING_VALUE, TARGET_BOOKING_PERCENT, summarizeFunnel } from '../utils/funnel';

const CityGlobe = React.lazy(() => import('../components/globe/CityGlobe'));

const STATE_COLORS: Record<string, string> = {
    success: 'var(--success)',
    running: 'var(--accent)',
    failed: 'var(--danger)',
    queued: 'var(--warning)',
    pending: 'var(--text-muted)',
};

export const DashboardPage: React.FC = () => {
    const { data: dags } = usePipelineStatus();
    const { data: funnelData } = useSearchFunnel();
    const { data: users } = useQuery({
        queryKey: ['users'],
        queryFn: () => mockApi.getUsers(),
    });
    const { data: routes } = useQuery({
        queryKey: ['top-routes'],
        queryFn: () => mockApi.getTopRoutes(),
    });
    const roomForGlobe = useMediaQuery('(min-width: 1024px)');

    // Stats. `funnel` stays undefined until data arrives so "not loaded" never reads as zero.
    const funnel = funnelData && summarizeFunnel(funnelData);

    let heroDetail: string;
    if (!funnel) {
        heroDetail = 'Loading search data…';
    } else if (funnel.searches === 0) {
        heroDetail = 'No searches recorded in the last 7 days';
    } else if (funnel.bookingShortfall === 0) {
        heroDetail = `Bookings met the assumed ${TARGET_BOOKING_PERCENT}% target over the last 7 days`;
    } else {
        heroDetail = `${funnel.bookingShortfall.toLocaleString()} booking${funnel.bookingShortfall === 1 ? '' : 's'} short of an assumed ${TARGET_BOOKING_PERCENT}% search-to-booking target over the last 7 days, at an assumed $${AVERAGE_BOOKING_VALUE} each`;
    }

    const atRisk = useMemo(() => users
        ?.filter((u) => u.riskScore.riskLevel === 'high')
        .sort((a, b) => b.riskScore.score - a.riskScore.score), [users]);

    // 7-day trends. Same definition as the headline rate: bookings per search.
    const searchTrend = funnelData?.map(d => d.searches) ?? [];
    // A day without searches has no rate, so leave it out instead of drawing 0%.
    const conversionTrend = (funnelData ?? [])
        .filter(d => d.searches > 0)
        .map(d => (d.conversions / d.searches) * 100);

    return (
        <MainLayout fullWidth title="Dashboard">
            <section className="hero">
                <h1>
                    <span>Some guests book, then cancel.</span>{' '}
                    <span>X-ray a bag to see why.</span>
                </h1>
                <p className="risk">
                    <MetricMoney value={funnel && funnel.searches > 0 ? funnel.revenueAtRisk : undefined} />
                    <b>gap to booking target</b><br />
                    <span>{heroDetail}</span>
                </p>
                <Scanner />
                <div className="figures wide">
                    <div>
                        <strong><MetricNumber value={funnel?.searches} /></strong>
                        <AnimatedSparkline data={searchTrend} color="var(--sign)" />
                        <span className="label">flight & hotel searches</span>
                    </div>
                    <div>
                        <strong><MetricNumber value={funnel?.bookingRate} format={(n) => formatShare(n, 100)} /></strong>
                        <AnimatedSparkline data={conversionTrend} color="var(--sign)" />
                        <span className="label">search-to-booking rate</span>
                    </div>
                    <Link to="/users">
                        <strong><MetricNumber value={atRisk?.length} /></strong>
                        <span className="label">users with a high demo score</span>
                    </Link>
                </div>
            </section>

            <div className="page sections">
                <section>
                    <h2>Most searches never become a trip</h2>
                    <p className="lead">One suitcase for every search. Search → Click → Book — last 7 days (UTC), including today so far</p>
                    {funnel && funnel.searches > 0
                        ? <SearchCrowd searches={funnel.searches} clicks={funnel.clicks} bookings={funnel.conversions} />
                        : <p className="lead">{heroDetail}</p>}
                </section>

                <div className="split">
                    <section>
                        <h2>Where travelers are searching from</h2>
                        <p className="lead">The most searched routes of the last 7 days.</p>
                        <div className="routes">
                            <ul>{(routes || []).map((route) => <BagTag key={`${route.from}-${route.to}`} {...route} />)}</ul>
                            {roomForGlobe && <Suspense fallback={null}><CityGlobe size={250} /></Suspense>}
                        </div>
                    </section>
                    <LiveEventsFeed />
                </div>

                <section>
                    <h2>Users with a high demo score</h2>
                    <p className="lead">A plain rule on search activity: segment, days idle and searches without a click. <Link to="/users">View all users</Link></p>
                    {!atRisk?.length && <p className="lead">{users ? 'Nobody has a high demo score' : 'Loading users…'}</p>}
                    <ul className="top-users">
                        {atRisk?.slice(0, 5).map((user) => {
                            const top = user.riskScore.topFactors[0];
                            return (
                                <li key={user.userId}>
                                    <Link to={`/users?user=${user.userId}`}>
                                        <strong>{Math.round(user.riskScore.score * 100)}%</strong>
                                        <span className="font-mono">{user.userId}</span>
                                        <span className="why">{top && <ObjectIcon feature={top.feature} up={top.value >= 0} size={26} />}<span>{describeFactor(top)}</span></span>
                                        <small>Last active {formatRelativeTime(user.lastActive)}</small>
                                    </Link>
                                </li>
                            );
                        })}
                    </ul>
                </section>

                <section className="pipes">
                    <h2>Pipelines</h2>
                    <ul>
                        {(dags || []).filter((dag) => !dag.isPaused).map((dag) => {
                            const state = dag.lastRun?.state || 'pending';
                            return (
                                <li key={dag.dagId}>
                                    <i style={{ background: STATE_COLORS[state] }} />
                                    {dag.dagId.replace('searchflow_', '').replace(/_/g, ' ')} <small>{state}</small>
                                </li>
                            );
                        })}
                    </ul>
                    <Link to="/pipelines">Details →</Link>
                </section>
            </div>
        </MainLayout>
    );
};

const MetricMoney: React.FC<{ value: number | undefined }> = ({ value }) => (
    <strong><MetricNumber value={value} format={(n) => `$${Math.round(n).toLocaleString()}`} /></strong>
);
