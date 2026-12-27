import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Sidebar } from './Sidebar';
import { Header } from './Header';
import { useThemeStore } from '../../stores';
import { CommandPalette } from '../assistant/CommandPalette';
import { useMediaQuery } from '../../hooks/useCustomHooks';

interface MainLayoutProps {
    children: React.ReactNode;
    title?: string;
    subtitle?: string;
    headerActions?: React.ReactNode;
    breadcrumbs?: { label: string; href?: string }[];
    fullWidth?: boolean;
}

export const MainLayout: React.FC<MainLayoutProps> = ({
    children,
    title,
    subtitle,
    headerActions,
    breadcrumbs,
    fullWidth,
}) => {
    const { sidebarCollapsed } = useThemeStore();
    // On phones and small tablets the navigation is a panel that opens over the page
    const isNarrow = useMediaQuery('(max-width: 1023px)');
    const [menuOpen, setMenuOpen] = useState(false);
    const opener = useRef<HTMLElement | null>(null);
    const openMenu = () => {
        opener.current = document.activeElement as HTMLElement | null;
        setMenuOpen(true);
    };
    const closeMenu = useCallback(() => {
        setMenuOpen(false);
        // A Strict Mode effect cleanup is not a close. Restore focus once.
        const button = opener.current;
        opener.current = null;
        button?.focus();
    }, []);

    useEffect(() => {
        document.title = title
            ? `SearchFlow — ${title}`
            : 'SearchFlow — Travel Search Analytics Platform';
    }, [title]);

    return (
        <div className="min-h-screen" style={{ backgroundColor: 'var(--bg-canvas)' }}>
            {/* Dot grid background */}
            <div
                className="fixed inset-0 pointer-events-none z-0"
                style={{
                    backgroundImage: 'radial-gradient(circle, rgba(255,255,255,0.04) 1px, transparent 1px)',
                    backgroundSize: '24px 24px',
                }}
            />

            {(!isNarrow || menuOpen) && <Sidebar overlay={isNarrow} onClose={closeMenu} />}
            <motion.div
                className="relative z-10"
                initial={false}
                animate={{ marginLeft: isNarrow ? 0 : sidebarCollapsed ? 56 : 240 }}
                transition={{ duration: 0.2, ease: [0.2, 0, 0, 1] }}
            >
                <Header
                    title={title}
                    subtitle={subtitle}
                    actions={headerActions}
                    breadcrumbs={breadcrumbs}
                    onOpenMenu={isNarrow ? openMenu : undefined}
                />
                <motion.main
                    className={fullWidth ? '' : 'p-4 sm:p-6'}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.2, ease: [0.2, 0, 0, 1] }}
                >
                    {children}
                </motion.main>
            </motion.div>
            <CommandPalette />
        </div>
    );
};
