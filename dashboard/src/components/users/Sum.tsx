import React from 'react';

interface SumProps {
    /** In points, counted from zero. What lowers it is the way back from `start + up` to `end`. */
    start: number;
    up: number;
    end: number;
    /** What is written on each column, and below it */
    texts: [string, string, string, string];
    names: [string, string, string, string];
}

/** Start, what raises it, what lowers it, result: four steps that hand over to each other from left to right */
export const Sum: React.FC<SumProps> = ({ start, up, end, texts, names }) => {
    const peak = start + up;
    const high = Math.max(100, peak);
    const at = (n: number) => (n / high) * 100;
    const columns = [
        { kind: 'start', from: 0, to: start, next: start },
        { kind: 'up', from: start, to: peak, next: peak },
        { kind: 'down', from: end, to: peak, next: end },
        { kind: 'end', from: 0, to: end },
    ];

    return (
        <div className="sum" role="img" aria-label={names.map((name, i) => `${name} ${texts[i]}`).join(', ')}>
            {columns.map(({ kind, from, to, next }, i) => (
                <div key={kind} className={`sum-col ${kind}`}>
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
