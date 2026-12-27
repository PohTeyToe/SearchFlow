import React from 'react';

interface SumProps {
    /** All in one unit. What lowers it is the way back from `start + up` to `end`. */
    start: number;
    up: number;
    end: number;
    /** What is written on each column, and below it */
    texts: [string, string, string, string];
    names: [string, string, string, string];
    /** Points count from zero, so start and end are full columns. Log-odds have no zero, so there they are levels. */
    fromZero?: boolean;
}

/** Start, what raises it, what lowers it, result: four steps that hand over to each other from left to right */
export const Sum: React.FC<SumProps> = ({ start, up, end, texts, names, fromZero }) => {
    const peak = start + up;
    const low = fromZero ? 0 : Math.min(start, end);
    const high = fromZero ? Math.max(100, peak) : Math.max(peak, low + 1);
    const at = (n: number) => ((n - low) / (high - low)) * 100;
    const columns = [
        { kind: 'start', from: fromZero ? low : start, to: start, next: start },
        { kind: 'up', from: start, to: peak, next: peak },
        { kind: 'down', from: end, to: peak, next: end },
        { kind: 'end', from: fromZero ? low : end, to: end },
    ];

    return (
        <div className={fromZero ? 'sum' : 'sum levels'} role="img" aria-label={names.map((name, i) => `${name} ${texts[i]}`).join(', ')}>
            {columns.map(({ kind, from, to, next }, i) => (
                <div key={kind} className={`sum-col ${kind}`} style={{ '--i': i } as React.CSSProperties}>
                    <div className="sum-space">
                        <i style={{ bottom: `${at(from)}%`, height: `${at(to) - at(from)}%` }} />
                        {next !== undefined && <u style={{ bottom: `${at(next)}%` }} />}
                        <strong style={{ bottom: `${at(to)}%` }}>{texts[i]}</strong>
                    </div>
                    <span>{names[i]}</span>
                </div>
            ))}
        </div>
    );
};
