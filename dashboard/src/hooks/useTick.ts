import { useEffect, useReducer } from 'react';

/** Re-renders every `ms`, so ages like "5m ago" keep counting when no new data arrives */
export function useTick(ms: number): void {
    const [, tick] = useReducer((n: number) => n + 1, 0);

    useEffect(() => {
        const timer = setInterval(tick, ms);
        return () => clearInterval(timer);
    }, [ms]);
}
