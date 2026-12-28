import { StrictMode } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import App from '../App';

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
        expect(within(screen.getByRole('banner')).getByText('Simulated data')).toBeInTheDocument();
        vi.mocked(window.scrollTo).mockClear();

        fireEvent.click(screen.getByRole('button', { name: 'Menu' }));
        fireEvent.click(screen.getByRole('link', { name: 'Users' }));
        await screen.findByRole('heading', { name: 'Users' });
        expect(window.scrollTo).toHaveBeenCalledWith(0, 0);
        expect(within(screen.getByRole('banner')).getByText('Simulated data')).toBeInTheDocument();
    });

    it('explains an unknown address and leads back', async () => {
        open('/no-such-page');
        expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'Back to the suitcases' })).toHaveAttribute('href', '/');
    });
});

describe('the menu', () => {
    it.each([true, false])('opens with a name for every page and closes on Escape, outside and after choosing (narrow: %s)', async (narrow) => {
        setWidth(narrow);
        open('/settings');
        await screen.findByRole('heading', { name: 'Settings' });
        expect(screen.queryByRole('navigation')).not.toBeInTheDocument();

        const menuButton = screen.getByRole('button', { name: 'Menu' });
        menuButton.focus();
        fireEvent.click(menuButton);
        for (const name of ['Suitcases', 'Dashboard', 'Search Analytics', 'Users', 'Pipelines', 'Metrics']) {
            expect(within(screen.getByRole('navigation')).getByRole('link', { name })).toHaveTextContent(name);
        }
        expect(screen.getByText('With simulated data')).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/settings');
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

    it('opens the assistant from the menu and with the keyboard', async () => {
        open('/settings');
        await screen.findByRole('heading', { name: 'Settings' });
        fireEvent.click(screen.getByRole('button', { name: 'Menu' }));
        fireEvent.click(screen.getByRole('button', { name: /Ask the assistant/ }));
        expect(await screen.findByPlaceholderText(/Ask anything/)).toBeInTheDocument();
        fireEvent.keyDown(document, { key: 'Escape' });
        await waitFor(() => expect(screen.queryByPlaceholderText(/Ask anything/)).toBeNull());
        fireEvent.keyDown(document, { key: 'k', ctrlKey: true });
        expect(await screen.findByPlaceholderText(/Ask anything/)).toBeInTheDocument();
    });
});
