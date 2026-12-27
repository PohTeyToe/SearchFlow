import React from 'react';
import { AnimatedFunnel } from '../charts/AnimatedFunnel';
import { formatShare } from '../../utils';
import { useMediaQuery } from '../../hooks/useCustomHooks';

interface SearchCrowdProps {
    searches: number;
    clicks: number;
    bookings: number;
}

const CELL = { w: 17, h: 16 };
/** One small suitcase with its corner at x, y */
const suitcase = (x: number, y: number) =>
    `M${x + 1} ${y + 4.5}q0-1.5 1.5-1.5h2.5v-1.2q0-1.3 1.3-1.3h1.9q1.3 0 1.3 1.3v1.2h2.5q1.5 0 1.5 1.5v7q0 1.5-1.5 1.5h-9.5q-1.5 0-1.5-1.5z`;

/** Every search of the week as one suitcase, so the few that end in a booking can be seen as well as read */
export const SearchCrowd: React.FC<SearchCrowdProps> = ({ searches, clicks, bookings }) => {
    const phone = useMediaQuery('(max-width: 639px)');
    const tablet = useMediaQuery('(max-width: 1023px)');
    const columns = phone ? 26 : tablet ? 44 : 72;

    // One search can have several clicks in a real feed. Then they are not parts of one crowd.
    if (clicks > searches || bookings > clicks) {
        return (
            <AnimatedFunnel
                steps={[
                    { label: 'Searches', value: searches, color: 'var(--crowd-left)' },
                    { label: 'Clicks', value: clicks, color: 'var(--crowd-clicked)' },
                    { label: 'Bookings', value: bookings, color: 'var(--crowd-booked)' },
                ]}
            />
        );
    }

    const rows = Math.ceil(searches / columns);
    const draw = (from: number, to: number) =>
        Array.from({ length: to - from }, (_, i) => {
            const n = from + i;
            return suitcase(Math.floor(n / rows) * CELL.w, (n % rows) * CELL.h);
        }).join('');

    return (
        <div className="crowd">
            <ul>
                <li className="left">
                    <span>Searches</span><strong>{searches.toLocaleString()}</strong>
                </li>
                <li className="clicked">
                    <span>Clicks</span><strong>{clicks.toLocaleString()}</strong>
                    <small>{formatShare(searches - clicks, searches, 0)} drop-off</small>
                </li>
                <li className="booked">
                    <span>Bookings</span><strong>{bookings.toLocaleString()}</strong>
                    {clicks > 0 && <small>{formatShare(clicks - bookings, clicks, 0)} drop-off</small>}
                </li>
            </ul>
            <svg viewBox={`0 0 ${columns * CELL.w} ${rows * CELL.h}`} aria-hidden="true">
                <path fill="var(--crowd-booked)" d={draw(0, bookings)} />
                <path fill="var(--crowd-clicked)" d={draw(bookings, clicks)} />
                <path fill="var(--crowd-left)" d={draw(clicks, searches)} />
            </svg>
        </div>
    );
};
