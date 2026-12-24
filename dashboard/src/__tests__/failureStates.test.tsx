import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import App from '../App';
import { CommandPalette } from '../components/assistant/CommandPalette';
import { useAssistantStore } from '../stores/assistantStore';
import { mockApi } from '../services';

// Stands in for a page whose code could not be downloaded
vi.mock('../pages/UsersPage', () => { throw new Error('Failed to fetch dynamically imported module'); });

const DEMO_LABEL = 'Demo answer.';
const reply = (status: number, body: unknown) => async () =>
    new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
/** Sends headers, then nothing more until the request is aborted */
const stalled = async (_url: string, { signal }: RequestInit) => ({
    ok: true,
    json: () => new Promise((_, reject) => signal!.addEventListener('abort', () => reject(new Error('aborted')))),
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe('assistant service failures', () => {
    const question = 'Show conversion funnel';

    it.each([
        ['an error status', reply(500, { detail: 'boom' })],
        ['no connection', async () => { throw new TypeError('Failed to fetch'); }],
        ['a page instead of JSON', reply(200, '<html></html>')],
        ['a reply without an answer', reply(200, {})],
        ['an empty answer', reply(200, { answer: ' ', toolsUsed: [] })],
        ['a reply that stalls half way', stalled],
    ])('marks the answer as demo after %s', async (_, respond) => {
        const fetchMock = vi.fn(respond as typeof fetch);
        vi.stubGlobal('fetch', fetchMock);
        await expect(mockApi.askAssistant(question)).resolves.toMatchObject({
            isDemo: true,
            answer: expect.stringContaining('Total searches'),
        });
        expect(fetchMock).toHaveBeenCalledOnce();
    });

    it('does not mark an answer from the service', async () => {
        vi.stubGlobal('fetch', reply(200, { answer: 'REAL', toolsUsed: ['sql_query'] }));
        expect(await mockApi.askAssistant(question)).toEqual({ answer: 'REAL', toolsUsed: ['sql_query'] });
    });

    it.each([['not a list', 'sql_query'], ['a list of objects', [{ name: 'sql_query' }]]])('keeps an answer whose tools are %s', async (_, toolsUsed) => {
        vi.stubGlobal('fetch', reply(200, { answer: 'REAL', toolsUsed }));
        expect(await mockApi.askAssistant(question)).toEqual({ answer: 'REAL', toolsUsed: [] });
    });
});

describe('assistant answer label', () => {
    beforeEach(() => useAssistantStore.setState({ isCommandOpen: true, messages: [], isLoading: false }));

    async function show(answer: Awaited<ReturnType<typeof mockApi.askAssistant>>) {
        vi.spyOn(mockApi, 'askAssistant').mockResolvedValue(answer);
        render(<CommandPalette />);
        const input = screen.getByPlaceholderText('Ask anything about your analytics...');
        fireEvent.change(input, { target: { value: 'question' } });
        await act(async () => { fireEvent.keyDown(input, { key: 'Enter' }); });
        await screen.findByText('ANSWER');
    }

    it('labels a demo answer and does not claim tools were used', async () => {
        await show({ answer: 'ANSWER', toolsUsed: ['sql_query'], isDemo: true });
        expect(screen.getByText(DEMO_LABEL)).toBeInTheDocument();
        expect(screen.queryByText('Tools used')).not.toBeInTheDocument();
        expect(screen.getByPlaceholderText('Ask another question...')).toHaveAccessibleDescription(/^Demo answer\./);
    });

    it('shows a real answer with its tools and no label', async () => {
        await show({ answer: 'ANSWER', toolsUsed: ['sql_query'] });
        expect(screen.queryByText(DEMO_LABEL)).not.toBeInTheDocument();
        expect(screen.getByText('SQL Query')).toBeInTheDocument();
    });
});

describe('a page that cannot be loaded', () => {
    it('shows a message instead of a blank app, and going back works', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        window.history.pushState({}, '', '/settings');
        render(<App />);
        await screen.findByRole('heading', { name: 'Settings' });

        fireEvent.click(screen.getByRole('link', { name: 'Users' }));
        expect(await screen.findByRole('alert')).toHaveTextContent('This page could not be loaded');

        // Offline, trying again must keep the app instead of reloading into the browser's error page
        vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
        fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
        expect(screen.getByRole('alert')).toHaveTextContent('You are still offline');

        fireEvent.click(screen.getByRole('button', { name: 'Go back' }));
        expect(await screen.findByRole('heading', { name: 'Settings' })).toBeInTheDocument();
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });
});
