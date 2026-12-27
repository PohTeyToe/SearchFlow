import React from 'react';
import { formatRelativeTime } from '../../utils';
import type { ActivityEvent } from '../../types';

interface ActivityTimelineProps {
    events: ActivityEvent[];
}

const TYPE_LABELS: Record<ActivityEvent['type'], string> = {
    search: 'Search',
    click: 'Click',
    abandonment: 'Abandonment',
    booking: 'Booking',
};

export const ActivityTimeline: React.FC<ActivityTimelineProps> = ({ events }) => {
    const newestFirst = [...events].sort(
        (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
    );

    return (
        <section className="events">
            <h2>Activity Timeline</h2>
            <ol>
                {newestFirst.map((event, i) => (
                    <li key={i} className="event">
                        <i className={event.type} />
                        <span><small>{TYPE_LABELS[event.type]}</small> <span>{event.description}</span></span>
                        <time dateTime={event.timestamp}>{formatRelativeTime(event.timestamp)}</time>
                    </li>
                ))}
            </ol>
        </section>
    );
};
