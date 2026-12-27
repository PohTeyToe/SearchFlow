import React from 'react';
import type { BookingValues } from '../../model';
import type { ScoreFactor } from '../../types';
import { ObjectIcon } from './objects';
import { effect, featureOf, showFact } from './reading';
import { Push } from './SideLabels';

interface ThingStripProps {
    /** In the fixed order of the model, so a thing is always found in the same place */
    factors: ScoreFactor[];
    values: BookingValues;
    changed: string[];
    chosen: string;
    onPick: (feature: string) => void;
}

/** All 14 things in one row of trays */
export const ThingStrip: React.FC<ThingStripProps> = ({ factors, values, changed, chosen, onPick }) => {
    const most = Math.max(...factors.map((f) => Math.abs(f.value)));
    return (
    <div className="trays" role="group" aria-label="Everything in this bag">
        {factors.map((f) => {
            const spec = featureOf(f.feature);
            return (
                <button
                    key={f.feature}
                    type="button"
                    data-tray={f.feature}
                    aria-pressed={f.feature === chosen}
                    aria-label={`${spec.label}: ${showFact(f.feature, values)}, ${effect(f.value)}${changed.includes(f.feature) ? ', changed' : ''}`}
                    title={spec.label}
                    className={changed.includes(f.feature) ? 'changed' : ''}
                    onClick={() => onPick(f.feature)}
                >
                    <ObjectIcon feature={f.feature} up={f.value >= 0} size={30} />
                    <Push value={f.value} most={most} />
                </button>
            );
        })}
    </div>
    );
};
