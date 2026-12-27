import React from 'react';
import { Minus, Plus } from 'lucide-react';
import { facts, type FeatureId } from '../../model';
import type { ScoreFactor } from '../../types';
import { ObjectIcon } from './objects';
import { effect, featureOf, showFact } from './reading';

type Value = number | string;

/** Sliders end where nearly all bookings do, or at the booking's own value, so a step stays small enough to use */
const USUAL: Partial<Record<FeatureId, number>> = {
    lead_time: 400, total_stay_nights: 21, adr: 300, previous_cancellations: 5, previous_bookings_not_canceled: 12,
    booking_changes: 6, days_in_waiting_list: 200, guests_total: 6,
};
const STEPS: Partial<Record<FeatureId, number>> = { adr: 1, weekend_stay_ratio: 0.05 };

const { all } = facts.nonRefund;

interface ThingEditorProps {
    factor: ScoreFactor;
    value: Value;
    original: Value;
    onChange: (value: Value) => void;
    onSlide: (sliding: boolean) => void;
}

/** The chosen thing: what it is, what it does to the score, and the control that changes it */
export const ThingEditor: React.FC<ThingEditorProps> = ({ factor, value, original, onChange, onSlide }) => {
    const spec = featureOf(factor.feature);
    const up = factor.value >= 0;
    let control: React.ReactNode;

    if ('options' in spec || spec.id === 'is_repeated_guest') {
        const options: Value[] = 'options' in spec ? spec.options : [0, 1];
        control = options.length > 3 ? (
            <select aria-label={spec.label} value={value} onChange={(e) => onChange(e.target.value)}>
                {options.map((option) => <option key={option} value={option}>{showFact(spec.id, option)}</option>)}
            </select>
        ) : (
            <span className="choices" role="group" aria-label={spec.label}>
                {options.map((option) => (
                    <button key={option} type="button" aria-pressed={option === value} onClick={() => onChange(option)}>{showFact(spec.id, option)}</button>
                ))}
            </span>
        );
    } else {
        const now = Number(value);
        const max = Math.max(USUAL[spec.id] ?? spec.max, Number(original));
        const step = STEPS[spec.id] ?? spec.step;
        const move = (by: number) => onChange(Math.min(max, Math.max(spec.min, Math.round((now + by) * 100) / 100)));
        control = (
            <span className="dial">
                <button type="button" onClick={() => move(-step)} disabled={now <= spec.min} aria-label={`Less: ${spec.label}`}><Minus /></button>
                <input
                    type="range"
                    aria-label={spec.label}
                    aria-valuetext={showFact(spec.id, now)}
                    min={spec.min}
                    max={max}
                    step={step}
                    value={now}
                    onChange={(e) => onChange(Number(e.target.value))}
                    onPointerDown={() => onSlide(true)}
                    onPointerUp={() => onSlide(false)}
                    onPointerCancel={() => onSlide(false)}
                />
                <button type="button" onClick={() => move(step)} disabled={now >= max} aria-label={`More: ${spec.label}`}><Plus /></button>
            </span>
        );
    }

    return (
        <div className="editor">
            <ObjectIcon feature={factor.feature} up={up} size={44} />
            <p>
                <b>{spec.label}</b>
                <span>{showFact(spec.id, value)}</span>
            </p>
            {control}
            <strong className={up ? 'up' : 'down'}><span aria-hidden="true">{up ? '▲' : '▼'}</span> {effect(factor.value)}</strong>
            {spec.id === 'deposit_type_encoded' && (
                <p className="editor-note">
                    {all.canceled.toLocaleString('en-US')} of all {all.count.toLocaleString('en-US')} bookings marked non-refundable were canceled. The authors gave that mark
                    to stays paid in full in advance, mostly by groups and travel agents. The records cannot say why guests canceled, or what another deposit would have done.
                </p>
            )}
        </div>
    );
};
