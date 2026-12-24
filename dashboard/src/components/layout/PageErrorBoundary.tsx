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
export class PageErrorBoundary extends React.Component<PageErrorBoundaryProps, { failed: boolean; stillOffline: boolean }> {
    state = { failed: false, stillOffline: false };

    static getDerivedStateFromError() {
        return { failed: true };
    }

    tryAgain = () => {
        // Reloading while offline would replace the app with the browser's own error page
        if (navigator.onLine) window.location.reload();
        else this.setState({ stillOffline: true });
    };

    render() {
        if (!this.state.failed) return this.props.children;

        // Set by React Router: above 0 when an earlier page of this app is in the history
        const canGoBack = window.history.state?.idx > 0;

        return (
            <div
                role="alert"
                className="min-h-screen flex flex-col items-center justify-center gap-4 p-6 text-center"
                style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
            >
                <h1 className="text-lg font-semibold">This page could not be loaded</h1>
                <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
                    {this.state.stillOffline
                        ? 'You are still offline. Reconnect, then try again.'
                        : 'If you are offline, reconnect first. Then try again.'}
                </p>
                <div className="flex gap-2">
                    {canGoBack && <Button variant="secondary" onClick={() => window.history.back()}>Go back</Button>}
                    <Button onClick={this.tryAgain}>Try again</Button>
                </div>
            </div>
        );
    }
}
