import React, { useEffect, useRef } from 'react';
import { NavLink } from 'react-router-dom';
import { useAssistantStore } from '../../stores/assistantStore';
import { HOME, NAV_ITEMS, SETTINGS } from './nav';

/** The one menu: a panel over the page */
export const Sidebar: React.FC<{ onClose: () => void }> = ({ onClose }) => {
    const { toggleCommand } = useAssistantStore();
    const panelRef = useRef<HTMLElement>(null);

    useEffect(() => {
        panelRef.current?.querySelector('button')?.focus();
        const onKeyDown = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
        document.addEventListener('keydown', onKeyDown);
        return () => {
            document.removeEventListener('keydown', onKeyDown);
        };
    }, [onClose]);

    const link = ({ to, label }: { to: string; label: string }) => (
        <NavLink key={to} to={to} end={to === '/'} onClick={onClose}>{label}</NavLink>
    );

    return (
        <>
            <div data-testid="menu-backdrop" className="menu-backdrop" onClick={onClose} />
            <aside
                ref={panelRef}
                className="menu"
                role="dialog"
                aria-label="Menu"
                // Tabbing past the last item leaves the panel, so close it instead of moving on behind it
                onBlur={(e) => {
                    if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) onClose();
                }}
            >
                <button type="button" className="menu-close" onClick={onClose}>Close</button>
                <nav>
                    {link(HOME)}
                    <p>With simulated data</p>
                    {NAV_ITEMS.map(link)}
                </nav>
                <div className="menu-foot">
                    {link(SETTINGS)}
                    <button type="button" onClick={() => { onClose(); toggleCommand(); }}>Ask the assistant <kbd>⌘K</kbd></button>
                </div>
            </aside>
        </>
    );
};
