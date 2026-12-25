import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { CommandPalette } from '../components/assistant/CommandPalette';
import { useAssistantStore } from '../stores/assistantStore';

/** The reply that search_assistant/tests/test_main.py expects from POST /ask */
const WIRE_REPLY = { answer: 'User 123 has a 45% churn risk.', tools_used: ['query_churn_model'] };

/** Asks a question through the real client, with only the network replaced, and returns the tool badges shown */
async function badgesFor(body: unknown, status = 200) {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status })));
    render(<CommandPalette />);
    const input = screen.getByPlaceholderText('Ask anything about your analytics...');
    fireEvent.change(input, { target: { value: 'Show conversion funnel' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await screen.findByText('You asked', {}, { timeout: 3000 });
    const heading = screen.queryByText('Tools used');
    if (!heading) return [];
    return within(heading.parentElement!).getAllByText(/.*/, { selector: 'span' })
        .filter((el) => el !== heading)
        .map((el) => el.textContent);
}

beforeEach(() => useAssistantStore.setState({ isCommandOpen: true, messages: [], isLoading: false }));
afterEach(() => vi.unstubAllGlobals());

describe('assistant reply format', () => {
    it('shows the answer and tools of an actual service reply, not marked as demo', async () => {
        expect(await badgesFor(WIRE_REPLY)).toEqual(['Churn Model']);
        expect(screen.getByText(WIRE_REPLY.answer)).toBeInTheDocument();
        expect(screen.queryByText('Demo answer.')).not.toBeInTheDocument();
    });

    it.each([
        ['prefers tools_used when both are present', { tools_used: ['query_churn_model'], toolsUsed: ['sql_query'] }, ['Churn Model']],
        ['keeps an empty tools_used', { tools_used: [], toolsUsed: ['sql_query'] }, []],
        ['does not replace a malformed tools_used', { tools_used: 'query_churn_model', toolsUsed: ['sql_query'] }, []],
        ['does not replace a null tools_used', { tools_used: null, toolsUsed: ['sql_query'] }, []],
        ['reads toolsUsed when tools_used is absent', { toolsUsed: ['sql_query'] }, ['SQL Query']],
        ['accepts a reply without tools', {}, []],
        ['shows an unknown name as sent', { tools_used: ['some_new_tool'] }, ['some_new_tool']],
        ['shows names of built-in properties as sent', { tools_used: ['constructor', '__proto__'] }, ['constructor', '__proto__']],
        ['drops anything that is not a name', { tools_used: [null, 7, { name: 'sql_query' }, ['sql_query'], '', '  '] }, []],
        ['shows a repeated tool once', { tools_used: ['sql_query', ' sql_query ', 'sql_query'] }, ['SQL Query']],
    ])('%s', async (_, tools, expected) => {
        expect(await badgesFor({ answer: 'ANSWER', ...tools })).toEqual(expected);
        expect(screen.getByText('ANSWER')).toBeInTheDocument();
        expect(screen.queryByText('Demo answer.')).not.toBeInTheDocument();
    });

    it('shows a long tool name in full and lets it wrap', async () => {
        const name = 'synthetic_tool_name_that_is_long_enough_to_spill_past_a_phone_screen_edge_abcd';
        expect(await badgesFor({ answer: 'ANSWER', tools_used: [name] })).toEqual([name]);
        expect(screen.getByText(name)).toHaveClass('max-w-full', 'break-all');
    });

    it.each([
        ['an error status', WIRE_REPLY, 500],
        ['a reply without an answer', { tools_used: ['query_churn_model'] }, 200],
    ])('labels the demo answer and claims no tools after %s', async (_, body, status) => {
        expect(await badgesFor(body, status)).toEqual([]);
        expect(screen.getByText('Demo answer.')).toBeInTheDocument();
        expect(screen.getByText('Total searches:')).toBeInTheDocument();
    });
});
