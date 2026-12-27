import React from 'react';
import { AnimatedFunnel } from '../charts/AnimatedFunnel';
import { AnimatedSparkline } from '../charts/AnimatedSparkline';
import { Crowd } from '../charts/Crowd';
import { MetricNumber } from '../motion/MetricNumber';
import { useMediaQuery } from '../../hooks/useCustomHooks';
import type { SearchFunnelData } from '../../types';
import { formatShare } from '../../utils';
import type { summarizeFunnel } from '../../utils/funnel';

interface WeekFunnelProps {
    days: SearchFunnelData[];
    funnel: ReturnType<typeof summarizeFunnel>;
    /** How the gap is worked out, in a sentence */
    gap: string;
}

/** The week as one line of figures over one crowd: searches, clicks, bookings, and the bookings that are missing */
export const WeekFunnel: React.FC<WeekFunnelProps> = ({ days, funnel, gap }) => {
    const { searches, clicks, conversions, bookingRate, bookingShortfall, revenueAtRisk } = funnel;
    const phone = useMediaQuery('(max-width: 639px)');
    const tablet = useMediaQuery('(max-width: 1023px)');
    // One search can have several clicks in a real feed. Then they are not parts of one crowd.
    const nested = clicks <= searches && conversions <= clicks && conversions + bookingShortfall <= clicks;

    return (
        <div className="week">
            <ol className="week-steps">
                <li className="k-left">
                    <span>Searches</span><strong>{searches.toLocaleString()}</strong>
                    <small>flights and hotels</small>
                    {/* Same definition as the headline rate below: a day without searches has no rate */}
                    <AnimatedSparkline data={days.map((d) => d.searches)} color="currentColor" width={110} />
                </li>
                <li className="k-clicked">
                    <span>Clicks</span><strong>{clicks.toLocaleString()}</strong>
                    <small>{clicks <= searches ? `${formatShare(searches - clicks, searches, 0)} drop-off` : 'more than one per search'}</small>
                </li>
                <li className="k-booked">
                    <span>Bookings</span><strong>{conversions.toLocaleString()}</strong>
                    {clicks > 0 && conversions <= clicks && <small>{formatShare(clicks - conversions, clicks, 0)} drop-off</small>}
                    <small><MetricNumber value={bookingRate} format={(n) => formatShare(n, 100)} /> search-to-booking rate</small>
                    <AnimatedSparkline data={days.filter((d) => d.searches > 0).map((d) => (d.conversions / d.searches) * 100)} color="currentColor" width={110} />
                </li>
                <li className="k-missing">
                    <span>gap to booking target</span><strong>${revenueAtRisk.toLocaleString()}</strong>
                    <small>{gap}</small>
                </li>
            </ol>
            {nested ? (
                <Crowd
                    columns={phone ? 26 : tablet ? 44 : 72}
                    groups={[
                        { count: conversions, className: 'k-booked' },
                        { count: bookingShortfall, className: 'k-missing' },
                        { count: clicks - conversions - bookingShortfall, className: 'k-clicked' },
                        { count: searches - clicks, className: 'k-left' },
                    ]}
                />
            ) : (
                <AnimatedFunnel
                    steps={[
                        { label: 'All searches', value: searches, color: 'var(--k-left)' },
                        { label: 'All clicks', value: clicks, color: 'var(--k-clicked)' },
                        { label: 'All bookings', value: conversions, color: 'var(--k-booked)' },
                    ]}
                />
            )}
        </div>
    );
};
