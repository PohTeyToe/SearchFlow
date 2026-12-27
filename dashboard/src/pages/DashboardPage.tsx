import React, { Suspense, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { MainLayout } from '../components/layout';
import { SignMark } from '../components/layout/pictograms';
import { MetricNumber } from '../components/motion/MetricNumber';
import { BagTag } from '../components/dashboard/BagTag';
import { LiveEventsFeed } from '../components/dashboard/LiveEventsFeed';
import { WeekFunnel } from '../components/dashboard/WeekFunnel';
import { ObjectIcon } from '../components/xray/objects';
import { Credit } from '../components/xray/Credit';
import { Scanner } from '../components/xray/Scanner';
import { usePipelineStatus, useSearchFunnel } from '../hooks';
import { useMediaQuery } from '../hooks/useCustomHooks';
import { mockApi } from '../services';
import { describeFactor, formatRelativeTime } from '../utils';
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

    return (
        <MainLayout
            fullWidth
            title="Dashboard"
            origin={<><strong>On the belt: real bookings</strong> from two hotels in Portugal. <strong>Below it: simulated</strong> search traffic.</>}
        >
            <section className="hero">
                <div className="hero-sign">
                    <div className="sign">
                        <SignMark picture="bag" />
                        <h1><span>Some guests book, then cancel.</span> <span>See what the model sees.</span></h1>
                    </div>
                    <div className="sign where">
                        <p><strong>These bookings are real</strong> 40 past bookings at a resort in the Algarve and a city hotel in Lisbon</p>
                    </div>
                </div>
                <Scanner />
                <Credit />
            </section>

            <div className="crossing">
                <div className="sign">
                    <SignMark picture="search" />
                    <div>
                        <p className="crossing-title">From here on: simulated travelers</p>
                        <p>The bookings above were real people’s. Every search, click and user below is made up by this demo.</p>
                    </div>
                </div>
            </div>

            <div className="page sections">
                <section>
                    <h2>Most searches never become a trip</h2>
                    <p className="lead">One suitcase for every search. Search → Click → Book — last 7 days (UTC), including today so far</p>
                    {funnel && funnelData && funnel.searches > 0
                        ? <WeekFunnel days={funnelData} funnel={funnel} gap={heroDetail} />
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
                    <h2 className="counted"><MetricNumber value={atRisk?.length} /> <span>users with a high demo score</span></h2>
                    <p className="lead">70 pts or more. The score is a plain rule on two things: days idle and searches without a click. <Link to="/users">View all users</Link></p>
                    {!atRisk?.length && <p className="lead">{users ? 'Nobody has a high demo score' : 'Loading users…'}</p>}
                    <ul className="top-users">
                        {atRisk?.slice(0, 5).map((user) => {
                            const top = user.riskScore.topFactors[0];
                            return (
                                <li key={user.userId}>
                                    <Link to={`/users?user=${user.userId}`}>
                                        <strong>{Math.round(user.riskScore.score * 100)} pts</strong>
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
