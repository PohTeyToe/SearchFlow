import React, { useMemo, useState } from 'react';
import { BagInside } from '../xray/Bag';
import { ObjectIcon } from '../xray/objects';
import { packBag } from '../xray/pack';
import { pushes } from '../xray/reading';
import { Sum } from '../xray/Sum';
import type { ScoreFactor } from '../../types';

interface ScoreBreakdownProps {
    factors: ScoreFactor[];
    baseValue: number;
    finalScore: number;
    /** Whose bag it is. Decides only what the case looks like. */
    userId?: string;
}

const points = (share: number) => Math.round(share * 100);
/** Drawn area for a full score. 45 points, the most one rule can add, fill about a quarter of the case. */
const AREA_PER_SCORE = 38000;

/** The demo score opened up: two things in a bag, the sum they make, and the same two as a list */
export const ScoreBreakdown: React.FC<ScoreBreakdownProps> = ({ factors, baseValue, finalScore, userId = '1' }) => {
    const [active, setActive] = useState<string>();
    const packed = useMemo(() => packBag(factors, { perUnit: AREA_PER_SCORE }), [factors]);
    const sorted = [...factors].sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
    const most = Math.max(0.01, ...sorted.map((f) => Math.abs(f.value)));
    const { up, down } = pushes(factors);

    return (
        <section className="breakdown">
            <h3>How the demo score works</h3>
            <p className="breakdown-rule">
                The score uses activity rules for the last 60 days. It is not a prediction of booking cancellation.
            </p>
            <div className="screen"><div className="plate"><BagInside id={userId} packed={packed} active={active} onActive={setActive} onPick={setActive} /></div></div>
            <Sum
                fromZero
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
