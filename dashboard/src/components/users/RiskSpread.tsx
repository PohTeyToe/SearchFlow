import React, { useMemo } from 'react';
import type { User } from '../../types';
import { churnRiskLevel } from '../../utils';
import { useMediaQuery } from '../../hooks/useCustomHooks';

interface RiskSpreadProps {
    users: User[];
    /** The rows the list shows. The others stay as a faint background. */
    matching: User[];
    selected?: string;
    onSelect: (userId: string) => void;
}

const CELL = 12;
const ROW = 6.2;

/** Everyone at once, one block per traveler, standing at their own score */
export const RiskSpread: React.FC<RiskSpreadProps> = ({ users, matching, selected, onSelect }) => {
    const phone = useMediaQuery('(max-width: 639px)');
    const step = phone ? 2 : 1;
    const columns = 100 / step + 1;

    const { blocks, rows } = useMemo(() => {
        const listed = new Set(matching.map((u) => u.userId));
        const heights = new Map<number, number>();
        // Listed people stand at the bottom of their column
        const ordered = [...users].sort((a, b) => Number(listed.has(b.userId)) - Number(listed.has(a.userId)));
        const placed = ordered.map((user) => {
            const column = Math.floor((user.riskScore.score * 100 + 1e-6) / step);
            const row = heights.get(column) ?? 0;
            heights.set(column, row + 1);
            return { user, column, row, listed: listed.has(user.userId) };
        });
        return { blocks: placed, rows: Math.max(6, ...heights.values()) };
    }, [users, matching, step]);

    const height = rows * ROW;
    return (
        <figure className="spread">
            <svg viewBox={`0 0 ${columns * CELL} ${height + 26}`} aria-hidden="true">
                {[30, 70].map((mark) => {
                    const x = (mark / step) * CELL;
                    return <path key={mark} d={`M${x} 0V${height + 4}`} stroke="var(--text-muted)" strokeDasharray="3 4" />;
                })}
                {blocks.map(({ user, column, row, listed }) => (
                    <rect
                        key={user.userId}
                        className={`${churnRiskLevel(user.riskScore.score)} ${listed ? '' : 'unlisted'} ${user.userId === selected ? 'selected' : ''}`}
                        x={column * CELL + 1}
                        y={height - row * ROW - ROW + 0.5}
                        width={CELL - 2}
                        height={ROW - 1.4}
                        rx="1.2"
                        onClick={() => onSelect(user.userId)}
                    >
                        <title>{`${user.userId}, ${Math.round(user.riskScore.score * 100)} pts`}</title>
                    </rect>
                ))}
                <path d={`M0 ${height + 1}H${columns * CELL}`} stroke="var(--text-primary)" strokeWidth="1.5" />
            </svg>
            <figcaption>
                <span>0 pts</span><span style={{ left: '30%' }}>30 medium</span><span style={{ left: '70%' }}>70 high</span><span>100</span>
            </figcaption>
        </figure>
    );
};
