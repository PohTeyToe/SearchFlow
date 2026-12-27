import React from 'react';
import { churnRiskLevel, type RiskLevel } from '../../utils';

interface WidgetResponseProps {
    text: string;
}

/**
 * Parses AI response text and renders inline widgets.
 * - Detects "user_XXXX" mentions with a cancellation probability and renders a mini user card.
 * - Renders basic markdown-like bold (**text**) formatting.
 */
export const WidgetResponse: React.FC<WidgetResponseProps> = ({ text }) => {
    // Split into lines for block-level rendering
    const lines = text.split('\n');

    return (
        <div className="space-y-1.5 text-sm leading-relaxed text-[var(--color-text-primary)]">
            {lines.map((line, i) => (
                <LineRenderer key={i} line={line} />
            ))}
        </div>
    );
};

const RISK_DISPLAY: Record<RiskLevel, { label: string; className: string }> = {
    low: { label: 'Low risk', className: 'bg-blue-500/10 text-blue-800 dark:text-blue-300 border-blue-500/40' },
    medium: { label: 'Medium risk', className: 'bg-gray-500/10 text-gray-700 dark:text-gray-300 border-gray-500/40' },
    high: { label: 'High risk', className: 'bg-orange-500/10 text-orange-800 dark:text-orange-300 border-orange-500/40' },
};

function LineRenderer({ line }: { line: string }) {
    if (!line.trim()) return <div className="h-1" />;

    // Check for user mention with a cancellation probability. The assistant service may still call it churn
    const userChurnMatch = line.match(
        /\*?\*?(user_\d+)\*?\*?\s+has a (?:cancellation|churn) probability of\s+\*?\*?(\d+)%\*?\*?(?:\s+\((low|medium|high) risk\))?/i
    );

    if (userChurnMatch) {
        const [, userId, churnPct, statedRisk] = userChurnMatch;
        // The percentage is already rounded, so prefer the level the answer states
        const risk = RISK_DISPLAY[
            (statedRisk?.toLowerCase() as RiskLevel | undefined) ?? churnRiskLevel(parseInt(churnPct, 10) / 100)
        ];

        return (
            <div className="flex items-center gap-2 flex-wrap">
                <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-xs font-medium ${risk.className}`}>
                    <span className="font-mono">{userId}</span>
                    <span className="opacity-70">|</span>
                    <span>{churnPct}% cancellation risk</span>
                </span>
                <span className="text-[var(--color-text-secondary)] text-xs">
                    {risk.label}
                </span>
            </div>
        );
    }

    // Render line with bold markdown formatting
    return <p>{renderBold(line)}</p>;
}

function renderBold(text: string): React.ReactNode[] {
    const parts = text.split(/(\*\*[^*]+\*\*)/g);
    return parts.map((part, i) => {
        if (part.startsWith('**') && part.endsWith('**')) {
            return (
                <span key={i} className="font-semibold text-[var(--color-text-primary)]">
                    {part.slice(2, -2)}
                </span>
            );
        }
        return <span key={i}>{part}</span>;
    });
}
