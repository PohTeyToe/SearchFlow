import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Sidebar } from './Sidebar';
import { Header } from './Header';
import { SignMark, type Pictogram } from './pictograms';
import { CommandPalette } from '../assistant/CommandPalette';
import { useMediaQuery } from '../../hooks/useCustomHooks';

interface MainLayoutProps {
    children: React.ReactNode;
    title?: string;
    subtitle?: string;
    picture?: Pictogram;
    /** Hang beside the sign */
    figures?: React.ReactNode;
    /** Said above the page instead of "simulated data" */
    origin?: React.ReactNode;
    /** The page brings its own heading and uses the full width */
    fullWidth?: boolean;
}

export const MainLayout: React.FC<MainLayoutProps> = ({ children, title, subtitle, picture = 'bag', figures, origin, fullWidth }) => {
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
        <div className="shell">
            {isNarrow && menuOpen && <Sidebar onClose={closeMenu} />}
            <Header onOpenMenu={isNarrow ? openMenu : undefined} origin={origin} />
            {!fullWidth && title && (
                <div className="band">
                    <div className="band-row">
                        <div className="sign">
                            <SignMark picture={picture} />
                            <div>
                                <h1>{title}</h1>
                                {subtitle && <p>{subtitle}</p>}
                            </div>
                        </div>
                        {figures}
                    </div>
                </div>
            )}
            <main className={fullWidth ? '' : 'page'}>{children}</main>
            <CommandPalette />
        </div>
    );
};
