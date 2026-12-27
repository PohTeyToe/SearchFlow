import React from 'react';
import type { Placed } from './pack';
import { effect } from './reading';

interface SideLabelsProps {
    /** Already the few that get a name, strongest first */
    named: Placed[];
    show: (feature: string) => string;
    chosen: string;
    /** Room beside the bag in pixels. Without it the labels stand below. */
    side?: number;
    onPick: (feature: string) => void;
}

/** Size and direction of one push, as an arrow and a bar */
export const Push: React.FC<{ value: number; most: number }> = ({ value, most }) => (
    <em className={value >= 0 ? 'push up' : 'push down'} role="img" aria-label={effect(value)}>
        <b aria-hidden="true">{value >= 0 ? '▲' : '▼'}</b><i style={{ width: `${Math.max(3, (Math.abs(value) / most) * 100)}%` }} />
    </em>
);

/** Names for the strongest reasons. The number is their rank, and the same number sits on the thing in the bag. */
export const SideLabels: React.FC<SideLabelsProps> = ({ named, show, chosen, side, onPick }) => {
    const most = Math.max(...named.map((p) => Math.abs(p.factor.value)));
    const label = ({ factor }: Placed) => {
        const rank = named.findIndex((p) => p.factor === factor) + 1;
        return (
            <button
                key={factor.feature}
                type="button"
                className={factor.value >= 0 ? 'up' : 'down'}
                aria-pressed={factor.feature === chosen}
                onClick={() => onPick(factor.feature)}
            >
                <b className="rank">{rank}</b>
                <span>{factor.featureLabel}</span>
                <small>{show(factor.feature)}</small>
                <Push value={factor.value} most={most} />
            </button>
        );
    };

    if (side === undefined) return <div className="labels below">{named.map(label)}</div>;
    return (
        <>
            <div className="labels" style={{ left: 0, width: side }}>{named.filter((p) => p.factor.value >= 0).map(label)}</div>
            <div className="labels" style={{ right: 0, width: side }}>{named.filter((p) => p.factor.value < 0).map(label)}</div>
        </>
    );
};
