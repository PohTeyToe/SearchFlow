import React, { useState } from 'react';
import { MainLayout } from '../components/layout';
import { MetricNumber } from '../components/motion/MetricNumber';
import { AnimatedFunnel } from '../components/charts/AnimatedFunnel';
import { Crowd } from '../components/charts/Crowd';
import { LoadingRows, Notice } from '../components/ui/Notice';
import { useSearchFunnel, useTopQueries, useUserSegments } from '../hooks';
import type { SearchFunnelData } from '../types';
import { formatShare } from '../utils';
import { summarizeFunnel } from '../utils/funnel';

type TabId = 'funnel' | 'queries' | 'segments';

const tabs: { id: TabId; label: string }[] = [
    { id: 'funnel', label: 'Funnel' },
    { id: 'queries', label: 'Top Queries' },
    { id: 'segments', label: 'Segments' },
];

const dayName = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', day: 'numeric', timeZone: 'UTC' });

/** The same crowd as on the dashboard, sorted into the days it arrived on */
const Days: React.FC<{ days: SearchFunnelData[] }> = ({ days }) => {
    const most = Math.max(1, ...days.map((d) => d.searches));
    return (
        <ol className="days">
            {days.map(({ date, searches, clicks, conversions }) => (
                <li key={date}>
                    <div style={{ height: `${Math.ceil(most / 7) * 16}px` }}>
                        {searches > 0 && clicks <= searches && conversions <= clicks && (
                            <Crowd
                                byRow
                                columns={7}
                                groups={[
                                    { count: searches - clicks, className: 'k-left' },
                                    { count: clicks - conversions, className: 'k-clicked' },
                                    { count: conversions, className: 'k-booked' },
                                ]}
                            />
                        )}
                    </div>
                    <b>{dayName(date)}</b>
                    <span>{searches} searched</span>
                    <span>{clicks} clicked</span>
                    <span>{conversions} booked</span>
                </li>
            ))}
        </ol>
    );
};

export const SearchAnalyticsPage: React.FC = () => {
    const [activeTab, setActiveTab] = useState<TabId>('funnel');
    const [byDay, setByDay] = useState(false);

    const { data: funnelData } = useSearchFunnel();
    const { data: topQueries } = useTopQueries();
    const { data: userSegments } = useUserSegments();

    // Funnel totals
    const funnel = funnelData && summarizeFunnel(funnelData);
    const mostSearched = Math.max(1, ...(topQueries ?? []).map((q) => q.count));

    return (
        <MainLayout
            title="Search Analytics"
            subtitle="Searches, clicks and bookings"
            picture="search"
            figures={
                <div className="figures">
                    <p><span className="label">Total Searches</span><strong><MetricNumber value={funnel?.searches} /></strong></p>
                    <p><span className="label">Click-Through Rate</span><strong><MetricNumber value={funnel?.clickRate} format={(n) => formatShare(n, 100)} /></strong></p>
                    <p><span className="label">Search-to-Booking Rate</span><strong><MetricNumber value={funnel?.bookingRate} format={(n) => formatShare(n, 100)} /></strong></p>
                </div>
            }
        >
            <div className="segments tabs" role="group" aria-label="View">
                {tabs.map((tab) => (
                    <button key={tab.id} type="button" aria-pressed={activeTab === tab.id} onClick={() => setActiveTab(tab.id)}>{tab.label}</button>
                ))}
            </div>

            {activeTab === 'funnel' && (
                <section>
                    <h2>Booking Funnel</h2>
                    <p className="lead">Search → Click → Book, last 7 days (UTC), including today so far</p>
                    {funnel && funnelData && funnel.searches > 0 ? (
                        <>
                            <AnimatedFunnel
                                steps={[
                                    { label: 'Searches', value: funnel.searches, color: 'var(--k-left)' },
                                    { label: 'Clicks', value: funnel.clicks, color: 'var(--k-clicked)' },
                                    { label: 'Conversions', value: funnel.conversions, color: 'var(--k-booked)' },
                                ]}
                            />
                            <button type="button" className="button days-button" aria-expanded={byDay} onClick={() => setByDay(!byDay)}>
                                {byDay ? 'Hide the days' : 'Sort them by day'}
                            </button>
                            {byDay && <Days days={funnelData} />}
                        </>
                    ) : funnel
                        ? <Notice text="No searches recorded in the last 7 days" />
                        : <><p className="lead">Loading search data…</p><LoadingRows label="Loading" rows={3} /></>}
                </section>
            )}

            {activeTab === 'queries' && (
                <section>
                    <h2>Top Search Queries</h2>
                    <p className="lead">Most searched in the last 7 days (UTC). Position is that of the clicked result. Dark cases are searches that led to a click.</p>
                    {topQueries?.length ? (
                        <table className="list queries">
                            <thead><tr><th>Query</th><th className="num">Count</th><th className="num">Avg Position</th><th className="num">Click Rate</th></tr></thead>
                            <tbody>
                                {topQueries.map((query) => {
                                    const clicked = Math.min(query.count, Math.round(query.count * query.clickRate));
                                    return (
                                        <tr key={query.query}>
                                            <td>
                                                <b>{query.query}</b>
                                                <div style={{ width: `${(query.count / mostSearched) * 100}%` }}>
                                                    <Crowd columns={query.count} groups={[{ count: clicked, className: 'k-booked' }, { count: query.count - clicked, className: 'k-left' }]} />
                                                </div>
                                            </td>
                                            <td className="num">{query.count.toLocaleString()}</td>
                                            <td className="num">{query.avgPosition.toFixed(1)}</td>
                                            <td className="num"><strong>{(query.clickRate * 100).toFixed(0)}%</strong></td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    ) : topQueries ? <Notice text="No queries in this period" /> : <LoadingRows label="Loading queries…" />}
                </section>
            )}

            {activeTab === 'segments' && (
                <section>
                    <h2>Who is searching</h2>
                    <p className="lead">
                        Last 60 days. Booked is the share of searches that ended in a booking. Inactive travelers booked before and have been away for over 30 days. One case per user.
                    </p>
                    {userSegments?.length ? (
                        <ul className="trolleys">
                            {userSegments.map((segment) => (
                                <li key={segment.segmentId}>
                                    <h3>{segment.name}</h3>
                                    <div className="trolley"><Crowd byRow columns={30} groups={[{ count: segment.userCount, className: 'k-clicked' }]} /></div>
                                    <div className="figures">
                                        <p><span className="label">Users</span><strong>{segment.userCount.toLocaleString()}</strong></p>
                                        <p><span className="label">Searches each</span><strong>{segment.avgSearches.toFixed(1)}</strong></p>
                                        <p><span className="label">Booked</span><strong>{segment.conversionRate.toFixed(1)}%</strong></p>
                                    </div>
                                </li>
                            ))}
                        </ul>
                    ) : userSegments ? <Notice text="No segments in this period" /> : <LoadingRows label="Loading segments…" />}
                </section>
            )}
        </MainLayout>
    );
};
