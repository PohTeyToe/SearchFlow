import React from 'react';
import { featureOf, showValue } from '../../services/placeholderBookings';

interface ThingEditorProps {
    feature: string;
    value: number;
    onChange: (value: number) => void;
}

/** Changes one fact about the booking */
export const ThingEditor: React.FC<ThingEditorProps> = ({ feature, value, onChange }) => {
    const spec = featureOf(feature);
    if ('options' in spec) {
        if (spec.options.length > 3) {
            return (
                <select aria-label={spec.label} value={value} onChange={(e) => onChange(Number(e.target.value))}>
                    {spec.options.map((option, i) => <option key={option} value={i}>{option}</option>)}
                </select>
            );
        }
        return (
            <span className="choices" role="group" aria-label={spec.label}>
                {spec.options.map((option, i) => (
                    <button key={option} type="button" aria-pressed={i === value} onClick={() => onChange(i)}>{option}</button>
                ))}
            </span>
        );
    }
    return (
        <input
            type="range"
            aria-label={spec.label}
            aria-valuetext={showValue(feature, value)}
            min={spec.min}
            max={spec.max}
            step={spec.step}
            value={value}
            onChange={(e) => onChange(Number(e.target.value))}
        />
    );
};
