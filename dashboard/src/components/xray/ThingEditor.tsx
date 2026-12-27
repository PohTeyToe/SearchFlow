import React, { useRef } from 'react';
import { Minus, Plus } from 'lucide-react';
import { facts, type BookingValues, type FeatureId } from '../../model';
import type { ScoreFactor } from '../../types';
import { weekendNights } from './edits';
import { ObjectIcon } from './objects';
import { effect, featureOf, showFact } from './reading';

type Value = number | string;

/** Sliders end where nearly all bookings do, or at the booking's own value, so a step stays small enough to use */
const USUAL: Partial<Record<FeatureId, number>> = {
    lead_time: 400, total_stay_nights: 21, adr: 300, previous_cancellations: 5, previous_bookings_not_canceled: 12,
    booking_changes: 6, days_in_waiting_list: 200, guests_total: 6,
};

const { all } = facts.nonRefund;
/** Counted in the source file, all 119,390 bookings. Far too few for the model to have learned much from. */
const REFUNDABLE = { count: 162, canceled: 36 };
const n = (value: number) => value.toLocaleString('en-US');

interface DialProps {
    label: string;
    text: string;
    min: number;
    max: number;
    value: number;
    original: number;
    onChange: (value: number) => void;
    onSlide: (sliding: boolean) => void;
}

/** A slider with a button for each single step. Whatever passes within half a step of the original lands on it exactly. */
const Dial: React.FC<DialProps> = ({ label, text, min, max, value, original, onChange, onSlide }) => {
    /** A finger on the slider may still turn out to be scrolling the page. Until it moves sideways, nothing changes. */
    const finger = useRef<{ x: number; y: number; start: number; waiting: boolean; wanted?: number }>();
    const set = (wanted: number) => {
        const within = Math.min(max, Math.max(min, wanted));
        const exact = Math.abs(within - original) < 0.5 ? original : within;
        if (finger.current?.waiting) finger.current.wanted = exact;
        else if (exact !== value) onChange(exact);
    };
    const step = (by: number) => {
        // Steps count from the original, so the way back is as long as the way there
        const away = Math.round(value - original) + by;
        set(away === 0 ? original : original + away);
    };
    const letGo = (e: React.PointerEvent) => {
        const f = finger.current;
        finger.current = undefined;
        onSlide(false);
        if (!f) return;
        if (e.type === 'pointercancel') onChange(f.start);
        // Lifted before it went anywhere sideways: a tap sets the value, a swipe up or down was meant for the page
        else if (f.waiting && f.wanted !== undefined && Math.abs(e.clientY - f.y) < 10) onChange(f.wanted);
    };

    return (
        <span className="dial">
            <button type="button" onClick={() => step(-1)} aria-disabled={value <= min} aria-label={`Less: ${label}`}><Minus /></button>
            <input
                type="range"
                aria-label={label}
                aria-valuetext={text}
                min={min}
                max={max}
                step={1}
                value={value}
                onChange={(e) => set(Number(e.target.value))}
                onPointerDown={(e) => {
                    finger.current = { x: e.clientX, y: e.clientY, start: value, waiting: e.pointerType === 'touch' };
                    onSlide(true);
                }}
                onPointerMove={(e) => {
                    const f = finger.current;
                    if (!f?.waiting) return;
                    const across = Math.abs(e.clientX - f.x);
                    if (across < 6 || across < Math.abs(e.clientY - f.y)) return;
                    f.waiting = false;
                    if (f.wanted !== undefined) onChange(f.wanted);
                }}
                onPointerUp={letGo}
                onPointerCancel={letGo}
            />
            <button type="button" onClick={() => step(1)} aria-disabled={value >= max} aria-label={`More: ${label}`}><Plus /></button>
        </span>
    );
};

interface ThingEditorProps {
    factor: ScoreFactor;
    values: BookingValues;
    original: BookingValues;
    /** For the weekend share, the value is a number of nights */
    onChange: (value: Value) => void;
    onSlide: (sliding: boolean) => void;
}

/** The chosen thing: what it is, what it does to the score, and the control that changes it */
export const ThingEditor: React.FC<ThingEditorProps> = ({ factor, values, original, onChange, onSlide }) => {
    const spec = featureOf(factor.feature);
    const { id, label } = spec;
    const up = factor.value >= 0;
    let control: React.ReactNode;

    if ('options' in spec || id === 'is_repeated_guest') {
        const options: Value[] = 'options' in spec ? spec.options : [0, 1];
        // The model has hardly seen a refundable deposit and guesses wildly there, so it is only offered where it was booked
        const offered = options.filter((option) => option !== 'Refundable' || original.deposit_type_encoded === option);
        const write = (option: Value) => showFact(id, { ...values, [id]: option });
        control = offered.length > 3 ? (
            <select aria-label={label} value={values[id]} onChange={(e) => onChange(e.target.value)}>
                {offered.map((option) => <option key={option} value={option}>{write(option)}</option>)}
            </select>
        ) : (
            <span className="choices" role="group" aria-label={label}>
                {offered.map((option) => (
                    <button key={option} type="button" aria-pressed={option === values[id]} onClick={() => onChange(option)}>{write(option)}</button>
                ))}
            </span>
        );
    } else if (id === 'weekend_stay_ratio') {
        const nights = values.total_stay_nights;
        control = nights > 0
            ? <Dial label={label} text={showFact(id, values)} min={0} max={nights} value={weekendNights(values)} original={weekendNights(original)} onChange={onChange} onSlide={onSlide} />
            : <span className="editor-off" aria-label={label}>Nothing to set. Give the stay a night first.</span>;
    } else {
        const before = Number(original[id]);
        control = (
            <Dial label={label} text={showFact(id, values)} min={spec.min} max={Math.max(USUAL[id] ?? spec.max, before)} value={Number(values[id])} original={before} onChange={onChange} onSlide={onSlide} />
        );
    }

    return (
        <div className="editor">
            <ObjectIcon feature={factor.feature} up={up} size={44} />
            <p>
                <b>{label}</b>
                <span>{showFact(id, values)}</span>
            </p>
            {control}
            <strong className={up ? 'up' : 'down'}><span aria-hidden="true">{up ? '▲' : '▼'}</span> {effect(factor.value)}</strong>
            {id === 'deposit_type_encoded' && (values[id] === 'Refundable' ? (
                <p className="editor-note">
                    Only {n(REFUNDABLE.count)} of all {n(facts.rawCount)} bookings were refundable, and {REFUNDABLE.canceled} of those were canceled. That is too few for the
                    model to know them well.
                </p>
            ) : (
                <p className="editor-note">
                    {n(all.canceled)} of all {n(all.count)} bookings marked non-refundable were canceled. The authors gave that mark
                    to stays paid in full in advance, mostly by groups and travel agents. The records cannot say why guests canceled, or what another deposit would have done.
                </p>
            ))}
        </div>
    );
};
