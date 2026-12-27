import React, { useEffect, useRef } from 'react';
import { NavLink } from 'react-router-dom';
import { Sparkles, X } from 'lucide-react';
import { useAssistantStore } from '../../stores/assistantStore';
import { NAV_ITEMS } from './nav';

/** The navigation on screens too narrow for the bar: a panel over the page */
export const Sidebar: React.FC<{ onClose: () => void }> = ({ onClose }) => {
    const { toggleCommand } = useAssistantStore();
    const panelRef = useRef<HTMLElement>(null);

    useEffect(() => {
        const opener = document.activeElement as HTMLElement | null;
        panelRef.current?.querySelector('button')?.focus();
        const onKeyDown = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
        document.addEventListener('keydown', onKeyDown);
        return () => {
            document.removeEventListener('keydown', onKeyDown);
            opener?.focus();
        };
    }, [onClose]);

    return (
        <>
            <div data-testid="menu-backdrop" className="menu-backdrop" onClick={onClose} />
            <aside
                ref={panelRef}
                className="menu"
                // Tabbing past the last item leaves the panel, so close it instead of moving on behind it
                onBlur={(e) => {
                    if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) onClose();
                }}
            >
                <button type="button" className="bar-icon" onClick={onClose} aria-label="Close menu"><X /></button>
                <nav>
                    {NAV_ITEMS.map(({ to, label }) => (
                        <NavLink key={to} to={to} end={to === '/'} onClick={onClose}>{label}</NavLink>
                    ))}
                </nav>
                <button type="button" className="bar-ask" onClick={() => { onClose(); toggleCommand(); }}>
                    <Sparkles /> AI Assistant
                </button>
            </aside>
        </>
    );
};
