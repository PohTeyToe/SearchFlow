import React, { useEffect, useState, useRef } from 'react';
import { Command } from 'cmdk';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle, BarChart3, MapPin, Users, Loader2, CornerDownLeft } from 'lucide-react';
import { useAssistantStore } from '../../stores/assistantStore';
import { useAssistant } from '../../hooks/useAssistant';
import { BlurFade } from '../effects/BlurFade';
import { WidgetResponse } from './WidgetResponse';

const suggestions = [
    { label: 'Why is user_1008 at risk?', icon: AlertTriangle },
    { label: 'Show conversion funnel', icon: BarChart3 },
    { label: 'Which destinations are trending?', icon: MapPin },
    { label: 'Break down user segments', icon: Users },
] as const;

/** Safari has already cleared `isComposing` on the Enter that confirms composed text, but still sends keyCode 229 */
const isComposing = (e: React.KeyboardEvent) => e.nativeEvent.isComposing || e.keyCode === 229;

export const CommandPalette: React.FC = () => {
    const { isCommandOpen, setCommandOpen, messages, isLoading, clearMessages } =
        useAssistantStore();
    const { sendMessage } = useAssistant();
    const [inputValue, setInputValue] = useState('');
    const inputRef = useRef<HTMLInputElement | null>(null);

    // The latest assistant response (if any)
    const lastAssistant = [...messages].reverse().find((m) => m.role === 'assistant');
    const lastUser = [...messages].reverse().find((m) => m.role === 'user');
    const hasResponse = !!lastAssistant;

    // Keyboard shortcuts: Cmd+K / Ctrl+K toggles (also with Caps Lock on), Escape closes
    useEffect(() => {
        function onKeyDown(e: KeyboardEvent) {
            if ((e.key === 'k' || e.key === 'K') && (e.metaKey || e.ctrlKey) && !e.shiftKey) {
                e.preventDefault();
                setCommandOpen(!isCommandOpen);
            } else if (e.key === 'Escape' && isCommandOpen && !e.isComposing) {
                setCommandOpen(false);
            }
        }
        document.addEventListener('keydown', onKeyDown);
        return () => document.removeEventListener('keydown', onKeyDown);
    }, [isCommandOpen, setCommandOpen]);

    // Focus the input when the dialog opens and again when an answer arrives
    useEffect(() => {
        if (!isCommandOpen || isLoading) return;
        const timer = setTimeout(() => inputRef.current?.focus(), 50);
        return () => clearTimeout(timer);
    }, [isCommandOpen, isLoading]);

    // However it was closed, drop the conversation once the exit animation is done.
    // This also discards an answer that is still on its way.
    useEffect(() => {
        if (isCommandOpen) return;
        const timer = setTimeout(() => {
            clearMessages();
            setInputValue('');
        }, 200);
        return () => clearTimeout(timer);
    }, [isCommandOpen, clearMessages]);

    function handleSubmit(question: string) {
        if (!question.trim() || isLoading) return;
        setInputValue('');
        sendMessage(question);
    }

    function handleNewQuestion() {
        clearMessages();
        setInputValue('');
        setTimeout(() => inputRef.current?.focus(), 50);
    }

    return (
        <AnimatePresence>
            {isCommandOpen && (
                <>
                    {/* Backdrop */}
                    <motion.div
                        className="fixed inset-0 z-50"
                        style={{ backgroundColor: 'var(--glass-bg)' }}
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        transition={{ duration: 0.15 }}
                    />

                    {/* Dialog. This wrapper covers the backdrop, so it has to handle outside presses.
                        Mouse down, so selecting text and releasing outside does not close it. */}
                    <motion.div
                        data-testid="palette-overlay"
                        className="fixed inset-0 z-50 flex items-start justify-center pt-[15vh]"
                        onMouseDown={(e) => { if (e.target === e.currentTarget) setCommandOpen(false); }}
                        initial={{ opacity: 0, scale: 0.95 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.95 }}
                        transition={{ duration: 0.15, ease: 'easeOut' }}
                    >
                        <div
                            className="w-full max-w-full sm:max-w-[640px] mx-2 sm:mx-4 overflow-hidden"
                            style={{
                                background: 'var(--glass-bg)',
                                backdropFilter: 'blur(20px)',
                                WebkitBackdropFilter: 'blur(20px)',
                                border: '1px solid var(--border-subtle, rgba(255,255,255,0.08))',
                                borderRadius: 16,
                                boxShadow: '0 25px 60px -12px rgba(0, 0, 0, 0.5)',
                            }}
                        >
                            {hasResponse && !isLoading ? (
                                <ResponseView
                                    question={lastUser?.content || ''}
                                    answer={lastAssistant!.content}
                                    toolsUsed={lastAssistant!.toolsUsed || []}
                                    isDemo={!!lastAssistant!.isDemo}
                                    onNewQuestion={handleNewQuestion}
                                    inputValue={inputValue}
                                    setInputValue={setInputValue}
                                    onSubmit={handleSubmit}
                                    inputRef={inputRef}
                                />
                            ) : (
                                <IdleView
                                    inputValue={inputValue}
                                    setInputValue={setInputValue}
                                    onSubmit={handleSubmit}
                                    isLoading={isLoading}
                                    inputRef={inputRef}
                                />
                            )}
                        </div>
                    </motion.div>
                </>
            )}
        </AnimatePresence>
    );
};

/* ---------- Idle / Suggestions View ---------- */

interface IdleViewProps {
    inputValue: string;
    setInputValue: (v: string) => void;
    onSubmit: (q: string) => void;
    isLoading: boolean;
    inputRef: React.RefObject<HTMLInputElement | null>;
}

function IdleView({ inputValue, setInputValue, onSubmit, isLoading, inputRef }: IdleViewProps) {
    return (
        <Command
            className="flex flex-col"
            label="Ask the AI assistant"
            shouldFilter={false}
        >
            {/* Input */}
            <div className="flex items-center gap-3 px-4 py-3 border-b border-[var(--border-subtle)]">
                {isLoading ? (
                    <Loader2 className="w-4 h-4 text-purple-400 animate-spin shrink-0" />
                ) : (
                    <span className="text-[13px] text-[var(--text-secondary)] shrink-0 font-medium">AI</span>
                )}
                <Command.Input
                    ref={inputRef as React.Ref<HTMLInputElement>}
                    value={inputValue}
                    onValueChange={setInputValue}
                    placeholder={isLoading ? 'Thinking...' : 'Ask anything about your analytics...'}
                    className="flex-1 bg-transparent border-0 outline-none text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] caret-purple-400"
                    onKeyDown={(e) => {
                        // With nothing typed, leave Enter to cmdk so it picks the highlighted suggestion
                        if (e.key === 'Enter' && !e.shiftKey && !isComposing(e) && inputValue.trim()) {
                            e.preventDefault();
                            onSubmit(inputValue);
                        }
                    }}
                    disabled={isLoading}
                />
                <kbd className="hidden sm:inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)] font-mono">
                    <CornerDownLeft className="w-3 h-3" />
                </kbd>
            </div>

            {/* Suggestions, hidden while typing because Enter then sends the typed question */}
            {!isLoading && !inputValue.trim() && (
                <Command.List className="p-2 max-h-[300px] overflow-y-auto">
                    <Command.Group
                        heading={
                            <span className="text-[11px] font-medium text-[var(--text-secondary)] uppercase tracking-wider px-2">
                                Suggestions
                            </span>
                        }
                    >
                        {suggestions.map((s) => (
                            <Command.Item
                                key={s.label}
                                value={s.label}
                                onSelect={() => onSubmit(s.label)}
                                className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm text-[var(--text-secondary)] cursor-pointer transition-colors data-[selected=true]:bg-[var(--border-subtle)] data-[selected=true]:text-[var(--text-primary)] hover:bg-[var(--border-subtle)]"
                            >
                                <s.icon className="w-4 h-4 text-[var(--text-secondary)] shrink-0" />
                                {s.label}
                            </Command.Item>
                        ))}
                    </Command.Group>
                </Command.List>
            )}
        </Command>
    );
}

/* ---------- Response View ---------- */

interface ResponseViewProps {
    question: string;
    answer: string;
    toolsUsed: string[];
    isDemo: boolean;
    onNewQuestion: () => void;
    inputValue: string;
    setInputValue: (v: string) => void;
    onSubmit: (q: string) => void;
    inputRef: React.RefObject<HTMLInputElement | null>;
}

function ResponseView({
    question,
    answer,
    toolsUsed,
    isDemo,
    onNewQuestion,
    inputValue,
    setInputValue,
    onSubmit,
    inputRef,
}: ResponseViewProps) {
    // A Map, because names come from the service: on a plain object, "constructor" would find a built-in
    const toolLabels = new Map([
        ['query_churn_model', 'Churn Model'],
        ['churn_prediction', 'Churn Model'],
        ['shap_explainer', 'SHAP Explainer'],
        ['sql_query', 'SQL Query'],
        ['funnel_analysis', 'Funnel Analysis'],
        ['recommendation_engine', 'Recommendations'],
    ]);

    return (
        <div className="flex flex-col max-h-[60vh]">
            {/* Question */}
            <div className="px-4 pt-4 pb-2">
                <p className="text-xs text-[var(--text-secondary)] mb-1">You asked</p>
                <p className="text-sm text-[var(--text-secondary)]">{question}</p>
            </div>

            {isDemo && (
                <p
                    id="demo-answer-note"
                    className="mx-4 mt-1 px-3 py-2 rounded-lg text-xs border border-[var(--warning)] bg-amber-500/10 text-[var(--text-primary)]"
                >
                    <strong>Demo answer.</strong> The live assistant could not answer, so this uses sample data.
                </p>
            )}

            {/* Response */}
            <div className="flex-1 overflow-y-auto px-4 py-3">
                <BlurFade delay={0.05} duration={0.35}>
                    <WidgetResponse text={answer} />
                </BlurFade>
            </div>

            {/* Tool badges. A demo answer ran no tools. */}
            {!isDemo && toolsUsed.length > 0 && (
                <div className="px-4 pb-2 flex items-center gap-1.5 flex-wrap">
                    <span className="text-[10px] text-[var(--text-secondary)] mr-1">Tools used</span>
                    {toolsUsed.map((tool) => (
                        <span
                            key={tool}
                            className="inline-flex max-w-full break-all px-2 py-0.5 rounded-xl bg-purple-500/10 text-[10px] font-medium text-purple-700 dark:text-purple-300 border border-purple-500/15"
                        >
                            {toolLabels.get(tool) ?? tool}
                        </span>
                    ))}
                </div>
            )}

            {/* Follow-up input */}
            <div className="border-t border-[var(--border-subtle)] px-4 py-3 flex items-center gap-3">
                <button
                    onClick={onNewQuestion}
                    className="text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors shrink-0"
                >
                    Clear
                </button>
                <input
                    ref={inputRef as React.Ref<HTMLInputElement>}
                    value={inputValue}
                    onChange={(e) => setInputValue(e.target.value)}
                    placeholder="Ask another question..."
                    // Focus moves here when an answer arrives, so screen readers read the note then
                    aria-describedby={isDemo ? 'demo-answer-note' : undefined}
                    className="flex-1 bg-transparent border-0 outline-none text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] caret-purple-400"
                    onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey && !isComposing(e)) {
                            e.preventDefault();
                            onSubmit(inputValue);
                        }
                    }}
                />
                <kbd className="hidden sm:inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)] font-mono">
                    <CornerDownLeft className="w-3 h-3" />
                </kbd>
            </div>
        </div>
    );
}
