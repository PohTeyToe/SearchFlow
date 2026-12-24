import { create } from 'zustand';
import { persist } from 'zustand/middleware';

interface PreferencesState {
    /** Polling interval in ms. null keeps each panel's own default, 0 turns polling off. */
    refreshInterval: number | null;
    setRefreshInterval: (interval: number | null) => void;
}

export const usePreferencesStore = create<PreferencesState>()(
    persist(
        (set) => ({
            refreshInterval: null,
            setRefreshInterval: (refreshInterval) => set({ refreshInterval }),
        }),
        { name: 'searchflow-preferences' }
    )
);
