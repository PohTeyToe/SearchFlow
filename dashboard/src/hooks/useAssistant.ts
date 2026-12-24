import { useCallback } from 'react';
import { useAssistantStore } from '../stores/assistantStore';
import { mockApi } from '../services';

export function useAssistant() {
    const { addMessage, setLoading, isLoading } = useAssistantStore();

    const sendMessage = useCallback(async (question: string) => {
        if (!question.trim() || isLoading) return;

        const { conversationId } = useAssistantStore.getState();
        const isCurrent = () => useAssistantStore.getState().conversationId === conversationId;

        addMessage('user', question);
        setLoading(true);

        try {
            const response = await mockApi.askAssistant(question);
            if (isCurrent()) addMessage('assistant', response.answer, response.toolsUsed, response.isDemo);
        } catch {
            if (isCurrent()) addMessage('assistant', 'Sorry, something went wrong. Please try again.');
        } finally {
            if (isCurrent()) setLoading(false);
        }
    }, [addMessage, setLoading, isLoading]);

    return { sendMessage };
}
