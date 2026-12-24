import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, act, fireEvent } from '@testing-library/react';
import { CommandPalette } from '../components/assistant/CommandPalette';
import { WidgetResponse } from '../components/assistant/WidgetResponse';
import { useAssistantStore } from '../stores/assistantStore';
import { mockApi } from '../services';

vi.mock('../services', () => ({ mockApi: { askAssistant: vi.fn() } }));
const ask = vi.mocked(mockApi.askAssistant);

const PLACEHOLDER = 'Ask anything about your analytics...';
const wait = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));
const isOpen = () => useAssistantStore.getState().isCommandOpen;

function deferredAnswer() {
    let resolve!: (answer: string) => void;
    ask.mockReturnValueOnce(new Promise((done) => { resolve = (answer) => done({ answer, toolsUsed: [] }); }));
    return { resolve };
}

function type(question: string) {
    const input = screen.getByPlaceholderText(PLACEHOLDER);
    fireEvent.change(input, { target: { value: question } });
    fireEvent.keyDown(input, { key: 'Enter' });
}

beforeEach(() => {
    ask.mockReset();
    useAssistantStore.setState({ isCommandOpen: true, messages: [], isLoading: false });
});

describe('assistant conversation', () => {
    it('drops an answer that arrives after the palette was closed', async () => {
        const first = deferredAnswer();
        const second = deferredAnswer();
        render(<CommandPalette />);

        type('first question');
        fireEvent.keyDown(document, { key: 'k', ctrlKey: true });
        await wait(250);
        fireEvent.keyDown(document, { key: 'k', ctrlKey: true });
        await screen.findByPlaceholderText(PLACEHOLDER);
        type('second question');

        await act(async () => first.resolve('OLD ANSWER'));
        expect(useAssistantStore.getState().isLoading).toBe(true);
        expect(screen.queryByText('OLD ANSWER')).not.toBeInTheDocument();

        await act(async () => second.resolve('NEW ANSWER'));
        expect(await screen.findByText('NEW ANSWER')).toBeInTheDocument();
        expect(screen.getByText('second question')).toBeInTheDocument();
        expect(screen.queryByText('OLD ANSWER')).not.toBeInTheDocument();
    });

    it('moves focus to the follow-up box when an answer arrives', async () => {
        const answer = deferredAnswer();
        render(<CommandPalette />);
        type('question');
        await wait(80); // let the focus timer from opening pass first
        await act(async () => answer.resolve('ANSWER'));
        const followUp = await screen.findByPlaceholderText('Ask another question...');
        await waitFor(() => expect(followUp).toHaveFocus());
    });

    // Safari reports the Enter that confirms composed text as keyCode 229, with isComposing already false
    it.each([{ isComposing: true }, { keyCode: 229 }])('does not send text while an input method is composing: %o', async (composing) => {
        const answer = deferredAnswer();
        render(<CommandPalette />);
        const input = screen.getByPlaceholderText(PLACEHOLDER);
        fireEvent.change(input, { target: { value: 'half typed' } });
        fireEvent.keyDown(input, { key: 'Enter', ...composing });
        expect(ask).not.toHaveBeenCalled();
        type('question');
        await act(async () => answer.resolve('ANSWER'));
        const followUp = await screen.findByPlaceholderText('Ask another question...');
        fireEvent.change(followUp, { target: { value: 'half typed' } });
        fireEvent.keyDown(followUp, { key: 'Enter', ...composing });
        expect(ask).toHaveBeenCalledTimes(1);
        deferredAnswer();
        fireEvent.keyDown(followUp, { key: 'Enter' });
        expect(ask).toHaveBeenCalledTimes(2);
    });
});

describe('palette keyboard and pointer', () => {
    it('sends the highlighted suggestion on Enter with nothing typed', async () => {
        deferredAnswer();
        render(<CommandPalette />);
        const input = screen.getByPlaceholderText(PLACEHOLDER);
        await waitFor(() =>
            expect(screen.getByRole('option', { name: /user_1008/ })).toHaveAttribute('aria-selected', 'true'));
        fireEvent.keyDown(input, { key: 'ArrowDown' });
        await waitFor(() =>
            expect(screen.getByRole('option', { name: /conversion funnel/ })).toHaveAttribute('aria-selected', 'true'));
        fireEvent.keyDown(input, { key: 'Enter' });
        expect(ask).toHaveBeenCalledWith('Show conversion funnel');
    });

    it('closes on Escape and on an outside press, but not on a press inside', () => {
        render(<CommandPalette />);
        fireEvent.mouseDown(screen.getByPlaceholderText(PLACEHOLDER));
        expect(isOpen()).toBe(true);
        fireEvent.mouseDown(screen.getByTestId('palette-overlay'));
        expect(isOpen()).toBe(false);
        act(() => useAssistantStore.getState().setCommandOpen(true));
        fireEvent.keyDown(document, { key: 'Escape' });
        expect(isOpen()).toBe(false);
    });
});

describe('WidgetResponse risk label', () => {
    it.each([
        ['**user_1014** has a churn probability of **36%** (medium risk).', 'Medium risk'],
        ['**user_1** has a churn probability of **70%** (medium risk).', 'Medium risk'], // 0.699 rounded
        ['user_1 has a churn probability of 29%', 'Low risk'],
        ['user_1 has a churn probability of 30%', 'Medium risk'],
        ['user_1 has a churn probability of 70%', 'High risk'],
    ])('%s', (text, label) => {
        render(<WidgetResponse text={text} />);
        expect(screen.getByText(label)).toBeInTheDocument();
    });
});
