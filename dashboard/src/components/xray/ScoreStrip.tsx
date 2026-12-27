import React from 'react';
import type { ScoreFactor } from '../../types';

interface ScoreStripProps {
    base: number;
    final: number;
    /** Leave out when only some of the reasons are known: then the pieces would not add up */
    factors?: ScoreFactor[];
    /** Where a score starts to count as high */
    high?: number;
    active?: string;
    onActive?: (feature: string | undefined) => void;
}

const pct = (n: number) => `${n * 100}%`;

/** The sum behind a score: everyone starts at the same point, and every thing in the bag moves it */
export const ScoreStrip: React.FC<ScoreStripProps> = ({ base, final, factors, high, active, onActive }) => {
    const sum = (up: boolean) => (factors ?? []).filter((f) => f.value >= 0 === up).reduce((t, f) => t + Math.abs(f.value), 0);
    const start = Math.round(base * 100);
    const end = Math.round(final * 100);
    // Round the smaller side and let the other one close the sum, so the line always adds up
    const upFirst = sum(true) < sum(false);
    const up = upFirst ? Math.round(sum(true) * 100) : end - start + Math.round(sum(false) * 100);
    const down = upFirst ? start + up - end : Math.round(sum(false) * 100);

    // Small side first, so the pieces stay between 0 and 100
    let at = base;
    const pieces = [...(factors ?? [])]
        .sort((a, b) => Number(a.value >= 0) - Number(b.value >= 0) || Math.abs(b.value) - Math.abs(a.value))
        .sort((a, b) => (upFirst ? Number(b.value >= 0) - Number(a.value >= 0) : 0))
        .map((f) => {
            const from = at;
            at += f.value;
            return { f, left: Math.min(from, at), width: Math.abs(f.value) };
        });

    return (
        <div className="strip">
            <div className="strip-track" aria-hidden="true">
                {pieces.map(({ f, left, width }, i) => (
                    <i
                        key={f.feature}
                        className={`${f.value >= 0 ? 'up' : 'down'} ${active === f.feature ? 'on' : active ? 'off' : ''}`}
                        style={{ left: pct(left), width: pct(width), '--i': i } as React.CSSProperties}
                        onPointerEnter={onActive && ((e) => e.pointerType === 'mouse' && onActive(f.feature))}
                        onPointerLeave={onActive && ((e) => e.pointerType === 'mouse' && onActive(undefined))}
                    />
                ))}
                <b className="strip-start" style={{ left: pct(base) }} />
                {high !== undefined && <b className="strip-high" style={{ left: pct(high) }}><span>{high * 100}% high risk</span></b>}
                <b className="strip-end" style={{ left: pct(final) }} />
            </div>
            <p className="strip-sum">
                <span>{start}% <small>start</small></span>
                {factors && (
                    <>
                        <span className="up">+ {up} <small>orange</small></span>
                        <span className="down">− {down} <small>blue</small></span>
                    </>
                )}
                <span>= {end}%</span>
            </p>
        </div>
    );
};
