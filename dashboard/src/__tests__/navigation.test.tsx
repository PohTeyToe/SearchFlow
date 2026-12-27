import { StrictMode } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import App from '../App';

vi.mock('../components/effects/ParticleField', () => ({ ParticleField: () => null }));
vi.mock('../components/globe/CityGlobe', () => ({ default: () => null }));
vi.mock('../hooks/useReducedMotion', () => ({ useReducedMotion: () => true }));

const originalMatchMedia = window.matchMedia;
const setWidth = (narrow: boolean) => {
    window.matchMedia = ((query: string) => ({
        ...originalMatchMedia(query), matches: query.includes('max-width') ? narrow : false,
    })) as typeof window.matchMedia;
};
const open = (path: string) => {
    window.history.pushState({}, '', path);
    render(<StrictMode><App /></StrictMode>);
};

beforeEach(() => { window.scrollTo = vi.fn() as unknown as typeof window.scrollTo; });
afterEach(() => { window.matchMedia = originalMatchMedia; });

describe('moving between pages', () => {
    it('starts every page at the top and says the data is simulated', async () => {
        setWidth(false);
        open('/settings');
        await screen.findByRole('heading', { name: 'Settings' });
        expect(screen.getByText('Demo: simulated data.')).toBeInTheDocument();
        vi.mocked(window.scrollTo).mockClear();

        fireEvent.click(screen.getByRole('link', { name: 'Users' }));
        await screen.findByRole('heading', { name: 'Users' });
        expect(window.scrollTo).toHaveBeenCalledWith(0, 0);
        expect(screen.getByText('Demo: simulated data.')).toBeInTheDocument();
    });

    it('explains an unknown address and leads back', async () => {
        open('/no-such-page');
        expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'Go to the dashboard' })).toHaveAttribute('href', '/');
    });
});

describe('phone menu', () => {
    it('opens with a name for every page and closes on Escape, outside and after choosing', async () => {
        setWidth(true);
        open('/settings');
        await screen.findByRole('heading', { name: 'Settings' });
        expect(screen.queryByRole('navigation')).not.toBeInTheDocument();

        const menuButton = screen.getByRole('button', { name: 'Open menu' });
        menuButton.focus();
        fireEvent.click(menuButton);
        for (const name of ['Dashboard', 'Search Analytics', 'Users', 'Pipelines', 'Metrics', 'Settings']) {
            expect(within(screen.getByRole('navigation')).getByRole('link', { name })).toHaveTextContent(name);
        }
        fireEvent.keyDown(document, { key: 'Escape' });
        expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
        expect(menuButton).toHaveFocus();

        fireEvent.click(menuButton);
        fireEvent.click(screen.getByTestId('menu-backdrop'));
        expect(screen.queryByRole('navigation')).not.toBeInTheDocument();

        fireEvent.click(menuButton);
        fireEvent.click(screen.getByRole('link', { name: 'Metrics' }));
        await screen.findByRole('heading', { name: 'Data Quality & Metrics' });
        await waitFor(() => expect(screen.queryByRole('navigation')).not.toBeInTheDocument());
    });
});
