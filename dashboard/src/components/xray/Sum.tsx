import React from 'react';
import type { ScoreFactor } from '../../types';
import { wholeSum } from './reading';

interface SumProps {
    base: number;
    final: number;
    factors: ScoreFactor[];
    unit: '%' | ' pts';
    /** What the last column is called */
    result: string;
    /** How the result is written, when a whole number would claim too much */
    resultText?: string;
}

/** Start, what raises it, what lowers it, result: four columns that hand over to each other from left to right */
export const Sum: React.FC<SumProps> = ({ base, final, factors, unit, result, resultText }) => {
    const { start, up, down, end } = wholeSum(base, final, factors);
    const peak = start + up;
    const top = Math.max(100, peak);
    const columns = [
        { name: 'Start', text: `${start}`, from: 0, to: start, kind: 'start' },
        { name: 'Raises', text: `+${up}`, from: start, to: peak, kind: 'up' },
        { name: 'Lowers', text: `−${down}`, from: end, to: peak, kind: 'down' },
        { name: result, text: `${resultText ?? end}${unit}`, from: 0, to: end, kind: 'end' },
    ];
    /** Where the next column takes over */
    const handover = [start, peak, end];
    const pct = (n: number) => `${(n / top) * 100}%`;

    return (
        <div className="sum" role="img" aria-label={`Start ${start}, raises ${up}, lowers ${down}, ${result.toLowerCase()} ${resultText ?? end}${unit}`}>
            {columns.map(({ name, text, from, to, kind }, i) => (
                <div key={name} className={`sum-col ${kind}`} style={{ '--i': i } as React.CSSProperties}>
                    <div className="sum-space">
                        <i style={{ bottom: pct(from), height: pct(Math.max(0.8, to - from)) }} />
                        {i < 3 && <u style={{ bottom: pct(handover[i]) }} />}
                        <strong style={{ bottom: pct(to) }}>{text}</strong>
                    </div>
                    <span>{name}</span>
                </div>
            ))}
        </div>
    );
};
