import React from 'react';
import { Logo } from './Logo';

interface HeaderProps {
    onOpenMenu: () => void;
    /** What this page is made of. Said on every page that is not the real bookings. */
    origin?: React.ReactNode;
    /** Lies over the page instead of above it */
    over?: boolean;
}

export const Header: React.FC<HeaderProps> = ({ onOpenMenu, origin, over }) => (
    <header className={over ? 'bar over' : 'bar'}>
        <Logo />
        {origin && <p>{origin}</p>}
        <button type="button" onClick={onOpenMenu} aria-haspopup="dialog">Menu</button>
    </header>
);
