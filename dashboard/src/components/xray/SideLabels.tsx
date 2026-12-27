import React from 'react';
import type { Placed } from './pack';
import { effect } from './reading';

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
/** Size and direction of one push, as an arrow and a bar */
export const Push: React.FC<{ value: number; most: number }> = ({ value, most }) => (
    <em className={value >= 0 ? 'push up' : 'push down'} role="img" aria-label={effect(value)}>
        <b aria-hidden="true">{value >= 0 ? '▲' : '▼'}</b><i style={{ width: `${Math.max(3, (Math.abs(value) / most) * 100)}%` }} />
    </em>
);

export const SideLabels: React.FC<SideLabelsProps> = ({ named, show, unit, left, top, width, height, side, onPick }) => {
    // The thing farthest from the label gets the highest label, so its line can pass above the nearer ones
    const column = (up: boolean) => {
        const own = named.filter((p) => p.factor.value >= 0 === up).sort((a, b) => (up ? b.x - a.x : a.x - b.x));
        const nearest = own.at(-1);
        const lowest = nearest ? Math.min(height - STEP - 6, top + nearest.y * unit - 14) : 0;
        const first = Math.max(8, lowest - (own.length - 1) * STEP);
        return { up, spots: own.map((p, i) => ({ p, y: first + i * STEP })) };
    };
    /** Straight across to the side of a thing, or across and down onto it */
    const line = (p: Placed, y: number, up: boolean) => {
        const from = up ? side - 6 : width - side + 6;
        const at = y + 9;
        const box = { x: left + p.x * unit, top: top + (p.y - p.h / 2) * unit, bottom: top + (p.y + p.h / 2) * unit };
        const edge = left + (p.x + ((up ? -1 : 1) * p.w) / 2) * unit;
        if (at < box.top - 5) return { d: `M${from} ${at}H${box.x}V${box.top - 4}`, x: box.x, y: box.top - 4 };
        const to = edge + (up ? -4 : 4);
        const level = Math.min(at, box.bottom - 6);
        return { d: `M${from} ${at}L${to} ${level}`, x: to, y: level };
    };
    const most = Math.max(...named.map((p) => Math.abs(p.factor.value)));
    const text = (p: Placed) => (
        <>
            <span>{p.factor.featureLabel}</span>
            <small>{show(p.factor.feature)}</small>
            <Push value={p.factor.value} most={most} />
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
                    const { d, ...end } = line(p, y, up);
                    return (
                        <g key={p.factor.feature} className={up ? 'up' : 'down'}>
                            <path d={d} />
                            <circle cx={end.x} cy={end.y} r="4" />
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
