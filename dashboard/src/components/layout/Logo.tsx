import React from 'react';
import { Link } from 'react-router-dom';

/** A case half way through the scanner */
export const Logo: React.FC = () => (
    <Link to="/" className="logo" aria-label="SearchFlow home">
        <svg viewBox="0 0 36 30" width="36" height="30" aria-hidden="true">
            <path d="M12 7V4.5A2.5 2.5 0 0 1 14.5 2h7A2.5 2.5 0 0 1 24 4.5V7" fill="none" stroke="currentColor" strokeWidth="3" />
            <path d="M18 7H6a4 4 0 0 0-4 4v13a4 4 0 0 0 4 4h12z" fill="currentColor" />
            <path d="M18 8.2h12a2.8 2.8 0 0 1 2.8 2.8v13a2.8 2.8 0 0 1-2.8 2.8H18z" fill="var(--screen)" stroke="currentColor" strokeWidth="2.4" />
            <circle cx="24.5" cy="19.5" r="4" fill="var(--xr-up)" />
            <rect x="21" y="11.5" width="8" height="3" rx="1" fill="var(--xr-down)" />
        </svg>
        <span>SearchFlow</span>
    </Link>
);
