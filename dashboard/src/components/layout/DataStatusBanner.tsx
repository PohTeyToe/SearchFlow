import React, { useCallback, useSyncExternalStore } from 'react';
import { onlineManager, useQueryClient } from '@tanstack/react-query';

/**
 * Warns when anything on the current page failed to load or refresh, since older figures stay on screen.
 * Being offline counts by itself: a page that never polls has no request that could fail.
 */
export const DataStatusBanner: React.FC = () => {
    const cache = useQueryClient().getQueryCache();
    const problem = useSyncExternalStore(
        useCallback((onChange) => {
            const unsubscribes = [cache.subscribe(onChange), onlineManager.subscribe(onChange)];
            return () => unsubscribes.forEach((unsubscribe) => unsubscribe());
        }, [cache]),
        () => {
            const active = cache.getAll().filter((query) => query.isActive());
            if (active.length > 0 && !onlineManager.isOnline()) return 'You are offline.';
            const hasFailure = active.some(({ state }) => state.status === 'error'
                || state.fetchStatus === 'paused'
                // A query that never succeeded returns to 'pending' on each retry, which would flicker
                || (state.data === undefined && state.errorUpdateCount > 0));
            return hasFailure ? 'Some data could not be refreshed.' : null;
        }
    );

    if (!problem) return null;

    return (
        <div
            role="status"
            className="sticky top-14 z-20 px-6 py-2 text-xs border-b border-[var(--border-subtle)]"
            style={{ color: 'var(--warning)', backgroundColor: 'var(--bg-card)' }}
        >
            {problem} Figures may be missing or out of date.
        </div>
    );
};
