import React from 'react';
import type { ScoreFactor } from '../../types';
import { ObjectIcon } from './objects';
import { featureOf, points } from './reading';

interface ThingStripProps {
    /** In the fixed order of the model, so a thing is always found in the same place */
    factors: ScoreFactor[];
    values: Record<string, number | string>;
    changed: string[];
    chosen: string;
    onPick: (feature: string) => void;
}

/** All 14 things in one row of trays */
export const ThingStrip: React.FC<ThingStripProps> = ({ factors, values, changed, chosen, onPick }) => (
    <div className="trays" role="group" aria-label="Everything in this bag">
        {factors.map((f) => {
            const spec = featureOf(f.feature);
            return (
                <button
                    key={f.feature}
                    type="button"
                    data-tray={f.feature}
                    aria-pressed={f.feature === chosen}
                    aria-label={`${spec.label}: ${spec.show(values[f.feature])}, ${points(f.value)} points${changed.includes(f.feature) ? ', changed' : ''}`}
                    title={spec.label}
                    className={changed.includes(f.feature) ? 'changed' : ''}
                    onClick={() => onPick(f.feature)}
                >
                    <ObjectIcon feature={f.feature} up={f.value >= 0} size={30} />
                    <span className={f.value >= 0 ? 'up' : 'down'}>{points(f.value, 0)}</span>
                </button>
            );
        })}
    </div>
);
