import React, { useMemo, useState } from 'react';
import { BagInside } from '../xray/Bag';
import { ObjectIcon } from '../xray/objects';
import { LYING, lay } from '../xray/contents';
import { pushes } from '../xray/reading';
import { Sum } from './Sum';
import type { ScoreFactor } from '../../types';

interface ScoreBreakdownProps {
    factors: ScoreFactor[];
    baseValue: number;
    finalScore: number;
    /** Whose bag it is. Decides only what the case looks like. */
    userId?: string;
}

const points = (share: number) => Math.round(share * 100);
/** 45 points, the most one rule can add, fill the place a thing has. The area stands for the points. */
const sizeOf = (share: number) => Math.max(0.2, Math.min(1, Math.sqrt(Math.abs(share) / 0.45)));
/** Two rules, two places */
const PLACES = { ...LYING, box: { w: 170, h: 180 }, slots: [{ x: 135, y: 172 }, { x: 325, y: 172 }] };

/** The demo score opened up: two things in a bag, the sum they make, and the same two as a list */
export const ScoreBreakdown: React.FC<ScoreBreakdownProps> = ({ factors, baseValue, finalScore, userId = '1' }) => {
    const [active, setActive] = useState<string>();
    const packed = useMemo(() => lay(factors.map(({ feature, value }) => ({ id: feature, label: '', value })), PLACES, sizeOf), [factors]);
    const sorted = [...factors].sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
    const most = Math.max(0.01, ...sorted.map((f) => Math.abs(f.value)));
    const { up, down } = pushes(factors);

    return (
        <section className="breakdown">
            <h2>How the demo score works</h2>
            <p className="breakdown-rule">
                The score uses activity rules for the last 60 days. It is not a prediction of booking cancellation.
            </p>
            <div className="screen"><BagInside place={parseInt(userId.replace(/\D/g, ''), 10) || 0} shape={LYING} things={packed} /></div>
            <Sum
                start={points(baseValue)}
                up={points(up)}
                end={points(finalScore)}
                texts={[`${points(baseValue)}`, points(up) ? `+${points(up)}` : '0', points(down) ? `−${points(down)}` : '0', `${points(finalScore)}`]}
                names={['Start', 'Raises', 'Lowers', 'Demo score']}
            />
            <ul className="rules" onPointerLeave={() => setActive(undefined)}>
                {sorted.map((f) => {
                    const side = f.value >= 0 ? 'up' : 'down';
                    return (
                        <li
                            key={f.feature}
                            className={active === f.feature ? 'on' : ''}
                            onPointerMove={(e) => e.pointerType === 'mouse' && setActive(f.feature)}
                            onClick={() => setActive(f.feature)}
                        >
                            <ObjectIcon feature={f.feature} up={f.value >= 0} size={36} />
                            <span>{f.featureLabel}</span>
                            <i className={side}><b style={{ width: `${(Math.abs(f.value) / most) * 100}%` }} /></i>
                            <strong className={side}>{f.value > 0 ? '+' : ''}{points(f.value)} pts</strong>
                        </li>
                    );
                })}
            </ul>
            <p className="breakdown-key">
                <span>Base: {points(baseValue)} pts &rarr; Final: {points(finalScore)} pts</span>
                <span><i className="up" />Increases score</span>
                <span><i className="down" />Decreases score</span>
            </p>
        </section>
    );
};
