import React from 'react';
import { Button } from '../ui';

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
            <div
                role="alert"
                className="min-h-screen flex flex-col items-center justify-center gap-4 p-6 text-center"
                style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
            >
                <h1 className="text-lg font-semibold">This page could not be loaded</h1>
                <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
                    If you are offline, reconnect first. Then try again.
                </p>
                <Button onClick={() => window.location.reload()}>Try again</Button>
            </div>
        );
    }
}
