import { usePreferencesStore } from '../stores';

/** The viewer's chosen polling interval, or `defaultMs` if they have not chosen one */
export function useRefreshInterval(defaultMs: number): number | false {
    const chosen = usePreferencesStore((state) => state.refreshInterval);
    return (chosen ?? defaultMs) || false;
}
