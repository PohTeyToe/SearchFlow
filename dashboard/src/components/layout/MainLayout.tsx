import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Sidebar } from './Sidebar';
import { Header } from './Header';
import { CommandPalette } from '../assistant/CommandPalette';

interface MainLayoutProps {
    children: React.ReactNode;
    title?: string;
    subtitle?: string;
    /** Hang beside the sign */
    figures?: React.ReactNode;
    /** Said in the bar instead of "Simulated data" */
    origin?: React.ReactNode;
    /** The page brings its own heading and starts at the very top, under the bar */
    over?: boolean;
}

export const MainLayout: React.FC<MainLayoutProps> = ({ children, title, subtitle, figures, origin, over }) => {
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
            ? `SearchFlow: ${title}`
            : 'SearchFlow: why hotels sell more rooms than they have';
    }, [title]);

    return (
        <div className="shell">
            {menuOpen && <Sidebar onClose={closeMenu} />}
            <Header onOpenMenu={openMenu} origin={origin === undefined ? 'Simulated data' : origin} over={over} />
            <main>
                {!over && title && (
                    <div className="band">
                        <div className="band-row">
                            <div>
                                <h1>{title}</h1>
                                {subtitle && <p>{subtitle}</p>}
                            </div>
                            {figures}
                        </div>
                    </div>
                )}
                {over ? children : <div className="page">{children}</div>}
            </main>
            <CommandPalette />
        </div>
    );
};
