import React from 'react';

interface PageErrorBoundaryProps {
    children: React.ReactNode;
}

/**
 * Keeps a page that cannot be shown from blanking the whole app. The usual cause is opening a page for the
 * first time while offline: its code is only downloaded then. React remembers that failed download, so
 * trying again means reloading.
 */
export class PageErrorBoundary extends React.Component<PageErrorBoundaryProps, { failed: boolean }> {
    state = { failed: false };

    static getDerivedStateFromError() {
        return { failed: true };
    }

    render() {
        if (!this.state.failed) return this.props.children;

        return (
            <div role="alert" className="stopped">
                <svg viewBox="0 0 220 96" width="220" height="96" aria-hidden="true">
                    <rect x="0" y="70" width="220" height="16" rx="3" fill="#1b1e23" />
                    <g fill="none" stroke="currentColor" strokeWidth="4"><path d="M92 20v-8h36v8" /><rect x="60" y="20" width="100" height="50" rx="7" /></g>
                    <path d="M99 34v22M121 34v22" stroke="currentColor" strokeWidth="9" />
                </svg>
                <h1>This page could not be loaded</h1>
                <p>If you are offline, reconnect first. Then try again.</p>
                <button type="button" className="button main" onClick={() => window.location.reload()}>Try again</button>
            </div>
        );
    }
}
