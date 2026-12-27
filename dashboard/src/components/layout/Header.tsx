import React from 'react';
import { NavLink } from 'react-router-dom';
import { Menu, Moon, Sparkles, Sun } from 'lucide-react';
import { useThemeStore } from '../../stores';
import { useAssistantStore } from '../../stores/assistantStore';
import { Logo } from './Logo';
import { NAV_ITEMS } from './nav';

interface HeaderProps {
    /** Set when the navigation is hidden behind a menu button */
    onOpenMenu?: () => void;
    /** Where this page's data comes from */
    origin?: React.ReactNode;
}

export const Header: React.FC<HeaderProps> = ({ onOpenMenu, origin }) => {
    const { resolvedTheme, toggleTheme } = useThemeStore();
    const { toggleCommand } = useAssistantStore();

    return (
        <>
            <p className="origin">{origin ?? <><strong>This page: simulated data.</strong> No real travelers or bookings on it.</>}</p>
            <header className="bar">
                {onOpenMenu && (
                    <button type="button" className="bar-icon" onClick={onOpenMenu} aria-label="Open menu"><Menu /></button>
                )}
                <Logo />
                {!onOpenMenu && (
                    <nav className="bar-nav">
                        {NAV_ITEMS.map(({ to, label }) => <NavLink key={to} to={to} end={to === '/'}>{label}</NavLink>)}
                    </nav>
                )}
                <span className="bar-gap" />
                {!onOpenMenu && (
                    <button type="button" className="bar-ask" onClick={toggleCommand}>
                        <Sparkles /> AI Assistant <kbd>⌘K</kbd>
                    </button>
                )}
                <button
                    type="button"
                    className="bar-icon"
                    onClick={toggleTheme}
                    aria-label={resolvedTheme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
                >
                    {resolvedTheme === 'dark' ? <Sun /> : <Moon />}
                </button>
            </header>
        </>
    );
};
