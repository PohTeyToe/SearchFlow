import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useQuery } from '@tanstack/react-query';
import { mockApi } from '../../services';
import { formatRelativeTime } from '../../utils';

interface RealtimeEvent {
    type: string;
    message: string;
    timestamp: string;
}

function timeAgo(timestamp: string): string {
    const diff = Math.floor((Date.now() - new Date(timestamp).getTime()) / 1000);
    if (diff < 5) return 'just now';
    if (diff < 60) return `${diff}s ago`;
    return formatRelativeTime(timestamp);
}

/** Consecutive polls can return the same event */
const eventId = (e: RealtimeEvent) => `${e.timestamp}|${e.type}|${e.message}`;

export const LiveEventsFeed: React.FC = () => {
    const [displayedEvents, setDisplayedEvents] = useState<RealtimeEvent[]>([]);

    const { data } = useQuery({
        queryKey: ['realtimeEvents'],
        queryFn: () => mockApi.getRealtimeEvents(),
        refetchInterval: 5000,
    });

    // Accumulate distinct events, keeping the 5 most recent, newest first
    useEffect(() => {
        if (!data || data.length === 0) return;

        setDisplayedEvents((prev) => {
            const byId = new Map([...data, ...prev].map((e) => [eventId(e), e]));
            return [...byId.values()]
                .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
                .slice(0, 5);
        });
    }, [data]);

    return (
        <section className="events">
            <h2>Latest Events</h2>
            {/* Event list */}
            <div className="overflow-hidden">
                <AnimatePresence initial={false}>
                    {displayedEvents.map((event) => (
                        <motion.div
                            key={eventId(event)}
                            initial={{ opacity: 0, y: -12 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, height: 0, marginBottom: 0 }}
                            transition={{ duration: 0.3, ease: 'easeOut' }}
                            className="event"
                        >
                            <i className={event.type} />
                            <span>{event.message}</span>
                            <time dateTime={event.timestamp}>{timeAgo(event.timestamp)}</time>
                        </motion.div>
                    ))}
                </AnimatePresence>
            </div>
        </section>
    );
};
