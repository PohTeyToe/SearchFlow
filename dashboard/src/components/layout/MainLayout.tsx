import React, { useCallback, useEffect, useState } from 'react';
import { Sidebar } from './Sidebar';
import { Header } from './Header';
import { CommandPalette } from '../assistant/CommandPalette';
import { useMediaQuery } from '../../hooks/useCustomHooks';

interface MainLayoutProps {
    children: React.ReactNode;
    title?: string;
    subtitle?: string;
    /** Sits on the yellow beside the title */
    figures?: React.ReactNode;
    /** The page brings its own heading and uses the full width */
    fullWidth?: boolean;
}

export const MainLayout: React.FC<MainLayoutProps> = ({ children, title, subtitle, figures, fullWidth }) => {
    // On phones and small tablets the navigation is a panel that opens over the page
    const isNarrow = useMediaQuery('(max-width: 1023px)');
    const [menuOpen, setMenuOpen] = useState(false);
    const closeMenu = useCallback(() => setMenuOpen(false), []);

    useEffect(() => {
        document.title = title
            ? `SearchFlow — ${title}`
            : 'SearchFlow — Travel Search Analytics Platform';
    }, [title]);

    return (
        <div className="shell">
            {isNarrow && menuOpen && <Sidebar onClose={closeMenu} />}
            <Header onOpenMenu={isNarrow ? () => setMenuOpen(true) : undefined} />
            {!fullWidth && title && (
                <div className="band">
                    <div>
                        <h1>{title}</h1>
                        {subtitle && <p>{subtitle}</p>}
                    </div>
                    {figures}
                </div>
            )}
            <main className={fullWidth ? '' : 'page'}>{children}</main>
            <CommandPalette />
        </div>
    );
};
