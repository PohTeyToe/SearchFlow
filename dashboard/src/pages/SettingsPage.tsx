import React from 'react';
import { motion } from 'framer-motion';
import { MainLayout } from '../components/layout';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Select } from '../components/ui/Select';
import { usePreferencesStore, useThemeStore } from '../stores';
import { Moon, Sun, Monitor } from 'lucide-react';

export const SettingsPage: React.FC = () => {
    const { theme, setTheme, resolvedTheme } = useThemeStore();
    const { refreshInterval, setRefreshInterval } = usePreferencesStore();

    return (
        <MainLayout
            title="Settings"
            subtitle="Configure your dashboard preferences"
        >
            <motion.div
                className="max-w-2xl space-y-6"
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.4, ease: [0.05, 0.7, 0.1, 1] }}
            >
                {/* Appearance */}
                <Card>
                    <h3 className="font-semibold mb-4" style={{ color: 'var(--text-primary)' }}>Appearance</h3>

                    <div className="space-y-4">
                        <div>
                            <label className="block text-sm font-medium mb-2" style={{ color: 'var(--text-primary)' }}>
                                Theme
                            </label>
                            <div className="flex flex-wrap gap-2">
                                <Button
                                    variant={theme === 'light' ? 'primary' : 'secondary'}
                                    size="sm"
                                    onClick={() => setTheme('light')}
                                    leftIcon={<Sun className="w-4 h-4" />}
                                >
                                    Light
                                </Button>
                                <Button
                                    variant={theme === 'dark' ? 'primary' : 'secondary'}
                                    size="sm"
                                    onClick={() => setTheme('dark')}
                                    leftIcon={<Moon className="w-4 h-4" />}
                                >
                                    Dark
                                </Button>
                                <Button
                                    variant={theme === 'system' ? 'primary' : 'secondary'}
                                    size="sm"
                                    onClick={() => setTheme('system')}
                                    leftIcon={<Monitor className="w-4 h-4" />}
                                >
                                    System
                                </Button>
                            </div>
                            <p className="text-xs mt-2" style={{ color: 'var(--text-muted)' }}>
                                Current: {resolvedTheme} mode
                            </p>
                        </div>
                    </div>
                </Card>

                {/* Data Refresh */}
                <Card>
                    <h3 className="font-semibold mb-4" style={{ color: 'var(--text-primary)' }}>Data Refresh</h3>

                    <Select
                        label="Auto-refresh interval"
                        value={refreshInterval === null ? 'default' : String(refreshInterval)}
                        onChange={(value) => setRefreshInterval(value === 'default' ? null : Number(value))}
                        options={[
                            { value: 'default', label: 'Default (5 to 30 seconds by panel)' },
                            { value: '5000', label: '5 seconds' },
                            { value: '10000', label: '10 seconds' },
                            { value: '30000', label: '30 seconds' },
                            { value: '60000', label: '1 minute' },
                            { value: '0', label: 'Disabled' },
                        ]}
                        helperText="Applies to pipelines, record counts and the search funnel. Latest Events always updates."
                    />
                </Card>

                {/* About */}
                <Card>
                    <h3 className="font-semibold mb-4" style={{ color: 'var(--text-primary)' }}>About</h3>
                    <div className="space-y-2 text-sm" style={{ color: 'var(--text-secondary)' }}>
                        <p><strong>SearchFlow Dashboard</strong></p>
                        <p>Built with React, TypeScript, Zustand, and Tailwind CSS</p>
                        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                            The demo uses simulated traffic and saved dbt test results.
                        </p>
                    </div>
                </Card>
            </motion.div>
        </MainLayout>
    );
};
