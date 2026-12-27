import React from 'react';
import { MainLayout } from '../components/layout';
import { usePreferencesStore, useThemeStore } from '../stores';

const THEMES = [
    { id: 'light', name: 'Light', text: 'The picture as the scanner shows it' },
    { id: 'dark', name: 'Dark', text: 'The negative, as operators can switch to' },
    { id: 'system', name: 'System', text: 'Whatever this device uses' },
] as const;

const INTERVALS = [
    { value: 'default', label: 'Default (5 to 30 seconds by panel)' },
    { value: '5000', label: '5 seconds' },
    { value: '10000', label: '10 seconds' },
    { value: '30000', label: '30 seconds' },
    { value: '60000', label: '1 minute' },
    { value: '0', label: 'Disabled' },
];

/** A small scanner screen in the colours of its theme */
const Preview: React.FC<{ id: string }> = ({ id }) => {
    const half = (dark: boolean) => (
        <g>
            <rect width="120" height="74" fill={dark ? '#07090c' : '#fcfdfd'} />
            <g fill="none" stroke={dark ? '#9fc0b8' : '#64807a'} strokeWidth="2"><path d="M48 18v-7h24v7" /><rect x="18" y="18" width="84" height="46" rx="7" /></g>
            <circle cx="42" cy="43" r="13" fill={dark ? '#ff8a3c' : '#e8540a'} /><rect x="68" y="34" width="20" height="20" rx="3" fill={dark ? '#5c9dff' : '#155fe0'} />
        </g>
    );
    return (
        <svg viewBox="0 0 120 74" aria-hidden="true">
            {half(id === 'dark')}
            {id === 'system' && <g clipPath="inset(0 0 0 50%)">{half(true)}</g>}
        </svg>
    );
};

export const SettingsPage: React.FC = () => {
    const { theme, setTheme, resolvedTheme } = useThemeStore();
    const { refreshInterval, setRefreshInterval } = usePreferencesStore();

    return (
        <MainLayout title="Settings" subtitle="Configure your dashboard preferences" picture="switch">
            <div className="settings">
                <section>
                    <h2>Appearance</h2>
                    <p className="lead">Theme</p>
                    <div className="themes" role="group" aria-label="Theme">
                        {THEMES.map(({ id, name, text }) => (
                            <button key={id} type="button" aria-pressed={theme === id} onClick={() => setTheme(id)}>
                                <Preview id={id} />
                                <b>{name}</b>
                                <span>{text}</span>
                            </button>
                        ))}
                    </div>
                    <p className="lead">Current: {resolvedTheme} mode</p>
                </section>

                <section>
                    <h2>Data Refresh</h2>
                    <label htmlFor="refresh-interval">Auto-refresh interval</label>
                    <select
                        id="refresh-interval"
                        value={refreshInterval === null ? 'default' : String(refreshInterval)}
                        onChange={(e) => setRefreshInterval(e.target.value === 'default' ? null : Number(e.target.value))}
                    >
                        {INTERVALS.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
                    </select>
                    <p className="lead">Applies to pipelines, record counts and the search funnel. Latest Events always updates.</p>
                </section>

                <section>
                    <h2>About</h2>
                    <p><strong>SearchFlow Dashboard</strong></p>
                    <p>Built with React, TypeScript, Zustand, and Tailwind CSS</p>
                    <p className="lead">The scanner on the dashboard shows 40 real past hotel bookings. Everything else is simulated traffic, plus the results of a saved dbt test run.</p>
                </section>
            </div>
        </MainLayout>
    );
};
