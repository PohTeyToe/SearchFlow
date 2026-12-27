import React from 'react';
import type { Placed } from './pack';
import { points } from './reading';

interface SideLabelsProps {
    /** Already the few that get a name */
    named: Placed[];
    show: (feature: string) => string;
    /** Pixels per drawing unit, and where the bag's corner is on the screen */
    unit: number;
    left: number;
    top: number;
    width: number;
    height: number;
    /** Room beside the bag. Without it the labels stand below. */
    side: number;
    onPick: (feature: string) => void;
}

const STEP = 66;

/** Names for the biggest reasons, beside the bag and tied to their thing by a line, so they never cover one */
export const SideLabels: React.FC<SideLabelsProps> = ({ named, show, unit, left, top, width, height, side, onPick }) => {
    const column = (up: boolean) => {
        const own = named.filter((p) => p.factor.value >= 0 === up).sort((a, b) => a.y - b.y);
        let y = 30;
        const spots = own.map((p, i) => {
            const room = height - 30 - (own.length - i) * STEP;
            y = Math.min(Math.max(y, top + p.y * unit - STEP / 2), Math.max(y, room + 0));
            const spot = { p, y };
            y += STEP;
            return spot;
        });
        return { up, spots };
    };
    const text = (p: Placed) => (
        <>
            <span>{p.factor.featureLabel}</span>
            <strong>{points(p.factor.value)}</strong>
            <small>{show(p.factor.feature)}</small>
        </>
    );

    if (side < 110) {
        return (
            <div className="labels below">
                {named.map((p) => (
                    <button key={p.factor.feature} type="button" className={p.factor.value >= 0 ? 'up' : 'down'} onClick={() => onPick(p.factor.feature)}>
                        {text(p)}
                    </button>
                ))}
            </div>
        );
    }

    const columns = [column(true), column(false)];
    return (
        <div className="labels">
            <svg width={width} height={height} aria-hidden="true">
                {columns.flatMap(({ up, spots }) => spots.map(({ p, y }) => {
                    const from = up ? side - 8 : width - side + 8;
                    const to = left + (p.x + (up ? -p.w / 2 : p.w / 2)) * unit;
                    const at = top + p.y * unit;
                    return (
                        <g key={p.factor.feature} className={up ? 'up' : 'down'}>
                            <path d={`M${from} ${y + 12}L${to + (up ? 3 : -3)} ${at}`} />
                            <circle cx={to + (up ? 3 : -3)} cy={at} r="4" />
                        </g>
                    );
                }))}
            </svg>
            {columns.flatMap(({ up, spots }) => spots.map(({ p, y }) => (
                <button
                    key={p.factor.feature}
                    type="button"
                    className={up ? 'up' : 'down'}
                    style={{ top: y, width: side - 14, [up ? 'left' : 'right']: 6 }}
                    onClick={() => onPick(p.factor.feature)}
                >
                    {text(p)}
                </button>
            )))}
        </div>
    );
};
