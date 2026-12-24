import { create } from 'zustand';
import { persist } from 'zustand/middleware';

type Theme = 'light' | 'dark' | 'system';

interface ThemeState {
    theme: Theme;
    resolvedTheme: 'light' | 'dark';
    sidebarCollapsed: boolean;

    // Actions
    setTheme: (theme: Theme) => void;
    toggleTheme: () => void;
    toggleSidebar: () => void;
    setSidebarCollapsed: (collapsed: boolean) => void;
}

const getSystemTheme = (): 'light' | 'dark' => {
    if (typeof window !== 'undefined') {
        return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }
    return 'light';
};

const resolveTheme = (theme: Theme): 'light' | 'dark' => {
    if (theme === 'system') {
        return getSystemTheme();
    }
    return theme;
};

export const useThemeStore = create<ThemeState>()(
    persist(
        (set, get) => ({
            theme: 'dark',
            resolvedTheme: 'dark',
            sidebarCollapsed: false,

            setTheme: (theme) => {
                const resolvedTheme = resolveTheme(theme);
                set({ theme, resolvedTheme });

                // Apply theme to document
                if (typeof document !== 'undefined') {
                    document.documentElement.classList.toggle('dark', resolvedTheme === 'dark');
                }
            },

            toggleTheme: () => {
                const { resolvedTheme } = get();
                const newTheme = resolvedTheme === 'dark' ? 'light' : 'dark';
                get().setTheme(newTheme);
            },

            toggleSidebar: () => {
                set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed }));
            },

            setSidebarCollapsed: (collapsed) => {
                set({ sidebarCollapsed: collapsed });
            },
        }),
        {
            name: 'searchflow-theme',
            partialize: (state) => ({ theme: state.theme, sidebarCollapsed: state.sidebarCollapsed }),
            // resolvedTheme is not stored, so derive it from the restored choice
            merge: (persisted, current) => {
                const restored = { ...current, ...(persisted as Partial<ThemeState> | undefined) };
                return { ...restored, resolvedTheme: resolveTheme(restored.theme) };
            },
        }
    )
);

// Apply the restored theme before the first render
if (typeof document !== 'undefined') {
    document.documentElement.classList.toggle('dark', useThemeStore.getState().resolvedTheme === 'dark');

    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
        const { theme, setTheme } = useThemeStore.getState();
        if (theme === 'system') setTheme(theme);
    });
}
