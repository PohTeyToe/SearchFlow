import { create } from 'zustand';
import type { ChatMessage } from '../types';
import { generateId } from '../utils';

interface AssistantState {
    messages: ChatMessage[];
    isCommandOpen: boolean;
    isLoading: boolean;
    /** Changes whenever the conversation is cleared, so late answers can be dropped */
    conversationId: number;

    toggleCommand: () => void;
    setCommandOpen: (open: boolean) => void;
    addMessage: (role: 'user' | 'assistant', content: string, toolsUsed?: string[], isDemo?: boolean) => void;
    setLoading: (loading: boolean) => void;
    clearMessages: () => void;
}

export const useAssistantStore = create<AssistantState>((set) => ({
    messages: [],
    isCommandOpen: false,
    isLoading: false,
    conversationId: 0,

    toggleCommand: () => set((state) => ({ isCommandOpen: !state.isCommandOpen })),
    setCommandOpen: (open) => set({ isCommandOpen: open }),
    addMessage: (role, content, toolsUsed, isDemo) =>
        set((state) => ({
            messages: [
                ...state.messages,
                {
                    id: generateId(),
                    role,
                    content,
                    timestamp: new Date().toISOString(),
                    toolsUsed,
                    isDemo,
                },
            ],
        })),
    setLoading: (loading) => set({ isLoading: loading }),
    clearMessages: () =>
        set((state) => ({ messages: [], isLoading: false, conversationId: state.conversationId + 1 })),
}));
