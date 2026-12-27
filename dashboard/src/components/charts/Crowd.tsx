import React from 'react';

interface CrowdProps {
    /** How many cases of each kind, in drawing order */
    groups: { count: number; className: string }[];
    columns: number;
    /** Columns from the left, rows from the top like text, or a stack with the last kind at the bottom */
    flow?: 'columns' | 'rows' | 'stack';
}

const CELL = { w: 17, h: 16 };
/** One small suitcase with its corner at x, y */
const suitcase = (x: number, y: number) =>
    `M${x + 1} ${y + 4.5}q0-1.5 1.5-1.5h2.5v-1.2q0-1.3 1.3-1.3h1.9q1.3 0 1.3 1.3v1.2h2.5q1.5 0 1.5 1.5v7q0 1.5-1.5 1.5h-9.5q-1.5 0-1.5-1.5z`;

/** One suitcase for every single thing counted, so small parts can be seen as well as read */
export const Crowd: React.FC<CrowdProps> = ({ groups, columns, flow = 'columns' }) => {
    const total = groups.reduce((sum, g) => sum + g.count, 0);
    const rows = Math.max(1, Math.ceil(total / columns));
    // A stack has its gap at the top
    let at = flow === 'stack' ? rows * columns - total : 0;
    return (
        <svg className="crowd" viewBox={`0 0 ${columns * CELL.w} ${rows * CELL.h}`} aria-hidden="true">
            {groups.map(({ count, className }) => {
                const d = Array.from({ length: count }, (_, i) => {
                    const n = at + i;
                    return flow !== 'columns'
                        ? suitcase((n % columns) * CELL.w, Math.floor(n / columns) * CELL.h)
                        : suitcase(Math.floor(n / rows) * CELL.w, (n % rows) * CELL.h);
                }).join('');
                at += count;
                return <path key={className} className={className} d={d} />;
            })}
        </svg>
    );
};
