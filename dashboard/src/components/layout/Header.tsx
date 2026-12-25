import React from 'react';
import { useThemeStore } from '../../stores';
import { Menu, Moon, Sun } from 'lucide-react';
import { motion } from 'framer-motion';

interface HeaderProps {
    title?: string;
    subtitle?: string;
    actions?: React.ReactNode;
    breadcrumbs?: { label: string; href?: string }[];
    /** Set when the navigation is hidden behind a menu button */
    onOpenMenu?: () => void;
}

export const Header: React.FC<HeaderProps> = ({ title, subtitle, actions, breadcrumbs, onOpenMenu }) => {
    const { resolvedTheme, toggleTheme } = useThemeStore();

    return (
        <header className="sticky top-0 z-30 border-b border-[var(--border-subtle)]" style={{ backgroundColor: 'var(--header-bg)', backdropFilter: 'blur(12px)' }}>
            <p
                className="px-4 py-1.5 text-center text-xs border-b border-[var(--border-subtle)]"
                style={{ backgroundColor: 'var(--accent-subtle)', color: 'var(--text-secondary)' }}
            >
                <strong className="font-semibold" style={{ color: 'var(--text-primary)' }}>Demo: simulated data.</strong>{' '}
                No real travelers or bookings.
            </p>
            <div className="h-14 flex items-center gap-3 px-4 sm:px-6">
            {onOpenMenu && (
                <button
                    onClick={onOpenMenu}
                    className="p-2 -ml-2 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-card-hover)] transition-colors"
                    aria-label="Open menu"
                >
                    <Menu className="w-5 h-5" />
                </button>
            )}
            <div className="min-w-0 flex-1">
                {breadcrumbs && breadcrumbs.length > 0 && (
                    <div className="flex items-center gap-1.5 text-xs text-[var(--text-muted)] mb-0.5">
                        {breadcrumbs.map((crumb, i) => (
                            <React.Fragment key={i}>
                                {i > 0 && <span>/</span>}
                                {crumb.href ? (
                                    <a href={crumb.href} className="hover:text-[var(--text-secondary)] transition-colors">{crumb.label}</a>
                                ) : (
                                    <span className="text-[var(--text-secondary)]">{crumb.label}</span>
                                )}
                            </React.Fragment>
                        ))}
                    </div>
                )}
                {title && (
                    <h1 className="text-lg font-semibold text-[var(--text-primary)] tracking-tight truncate" style={{ letterSpacing: '-0.02em' }}>
                        {title}
                    </h1>
                )}
                {subtitle && (
                    <p className="text-xs text-[var(--text-muted)] truncate">{subtitle}</p>
                )}
            </div>

            <div className="flex items-center gap-2">
                {actions}
                <button
                    onClick={toggleTheme}
                    className="p-2 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-secondary)] hover:bg-[var(--bg-card-hover)] transition-colors"
                    aria-label={resolvedTheme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
                >
                    <motion.div
                        key={resolvedTheme}
                        initial={{ rotate: -90 }}
                        animate={{ rotate: 0 }}
                        transition={{ duration: 0.3, ease: [0.2, 0, 0, 1] }}
                    >
                        {resolvedTheme === 'dark' ? (
                            <Sun className="w-4 h-4" />
                        ) : (
                            <Moon className="w-4 h-4" />
                        )}
                    </motion.div>
                </button>
            </div>
            </div>
        </header>
    );
};
