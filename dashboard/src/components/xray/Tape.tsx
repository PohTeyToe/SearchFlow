import React, { useRef } from 'react';
import { facts, type BookingValues, type FeatureId } from '../../model';
import type { ScoreFactor } from '../../types';
import { weekendNights } from './edits';
import { effect, featureOf, showFact } from './reading';

type Value = number | string;

/** The tape ends where nearly all bookings do, or at the booking's own value, so a step stays large enough to use */
const USUAL: Partial<Record<FeatureId, number>> = {
    lead_time: 400, total_stay_nights: 21, adr: 300, previous_cancellations: 5, previous_bookings_not_canceled: 12,
    booking_changes: 6, days_in_waiting_list: 200, guests_total: 6,
};
/** What one page on the tape stands for: a month, ten euros, otherwise one */
const PAGE: Partial<Record<FeatureId, number>> = { lead_time: 30, adr: 20, days_in_waiting_list: 30 };

const { all } = facts.nonRefund;
/** Counted in the source file, all 119,390 bookings. Far too few for the model to have learned much from. */
const REFUNDABLE = { count: 162, canceled: 36 };
const n = (value: number) => value.toLocaleString('en-US');

interface StretchProps {
    label: string;
    text: string;
    min: number;
    max: number;
    page: number;
    value: number;
    original: number;
    onChange: (value: number) => void;
}

/** A strip of pages with a grip at its end. The real slider lies on top of the drawing, so every way to move one works. */
const Stretch: React.FC<StretchProps> = ({ label, text, min, max, page, value, original, onChange }) => {
    /** A finger on the strip may still turn out to be scrolling the page. Until it moves sideways, nothing changes. */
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
        e.currentTarget.parentElement!.classList.remove('held');
        if (!f) return;
        if (e.type === 'pointercancel') onChange(f.start);
        // Lifted before it went anywhere sideways: a tap sets the value, a swipe up or down was meant for the page
        else if (f.waiting && f.wanted !== undefined && Math.abs(e.clientY - f.y) < 10) onChange(f.wanted);
    };
    const at = (v: number) => (max > min ? (v - min) / (max - min) : 0);

    return (
        <div className="stretch" style={{ '--at': at(value), '--was': at(original), '--page': page / (max - min) } as React.CSSProperties}>
            <button type="button" onClick={() => step(-1)} aria-disabled={value <= min} aria-label={`Less: ${label}`}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10h12" /></svg></button>
            <span className="strip">
                <i className="pages rail" aria-hidden="true" />
                <i className="pages" aria-hidden="true" />
                {value !== original && <i className="was" aria-hidden="true" />}
                <i className="grip" aria-hidden="true" />
                <input
                    type="range"
                    aria-label={label}
                    aria-valuetext={text}
                    min={min}
                    max={max}
                    step={1}
                    value={value}
                    onChange={(e) => set(Number(e.target.value))}
                    onPointerDown={(e) => { e.currentTarget.parentElement!.classList.add('held'); finger.current = { x: e.clientX, y: e.clientY, start: value, waiting: e.pointerType === 'touch' }; }}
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
            </span>
            <button type="button" onClick={() => step(1)} aria-disabled={value >= max} aria-label={`More: ${label}`}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10h12M10 4v12" /></svg></button>
        </div>
    );
};

interface TapeProps {
    /** All 14, in the fixed order of the model */
    factors: ScoreFactor[];
    chosen: string;
    values: BookingValues;
    original: BookingValues;
    /** Room for four choices side by side */
    roomy: boolean;
    onPick: (feature: string) => void;
    /** For the weekend share, the value is a number of nights */
    onChange: (value: Value) => void;
}

/** The chosen thing, taken out of the bag and laid out so it can be made longer or shorter */
export const Tape: React.FC<TapeProps> = ({ factors, chosen, values, original, roomy, onPick, onChange }) => {
    const factor = factors.find((f) => f.feature === chosen);
    if (!factor) return null;
    const spec = featureOf(chosen);
    const { id, label } = spec;
    let control: React.ReactNode;

    if ('options' in spec || id === 'is_repeated_guest') {
        const options: Value[] = 'options' in spec ? spec.options : [0, 1];
        // The model has hardly seen a refundable deposit and guesses wildly there, so it is only offered where it was booked
        const offered = options.filter((option) => option !== 'Refundable' || original.deposit_type_encoded === option);
        const write = (option: Value) => showFact(id, { ...values, [id]: option });
        control = offered.length > (roomy ? 4 : 2) ? (
            <select className="many" aria-label={label} value={values[id]} onChange={(e) => onChange(e.target.value)}>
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
            ? <Stretch label={label} text={showFact(id, values)} min={0} max={nights} page={1} value={weekendNights(values)} original={weekendNights(original)} onChange={onChange} />
            : <span className="nothing" aria-label={label}>Give the stay a night first.</span>;
    } else {
        const before = Number(original[id]);
        control = (
            <Stretch label={label} text={showFact(id, values)} min={spec.min} max={Math.max(USUAL[id] ?? spec.max, Math.ceil(before))} page={PAGE[id] ?? 1} value={Number(values[id])} original={before} onChange={onChange} />
        );
    }

    return (
        <div className={`tape ${factor.value >= 0 ? 'up' : 'down'} ${PAGE[id] === 30 ? 'months' : ''}`}>
            <p className="tape-top">
                <span className="tape-name">
                    <select aria-label="Thing in the bag" value={chosen} onChange={(e) => onPick(e.target.value)}>
                        {factors.map((f) => (
                            <option key={f.feature} value={f.feature}>{featureOf(f.feature).label}: {showFact(f.feature, values)}. {effect(f.value)}</option>
                        ))}
                    </select>
                    <b aria-hidden="true">{label}</b>
                    <svg viewBox="0 0 12 8" aria-hidden="true"><path d="m1 1 5 5 5-5" /></svg>
                </span>
                <span className="tape-fact">{showFact(id, values)}</span>
                <span className="tape-effect">{effect(factor.value).toLowerCase()}</span>
            </p>
            {control}
            {id === 'deposit_type_encoded' && (
                <p className="tape-note">
                    {values[id] === 'Refundable'
                        ? `Only ${n(REFUNDABLE.count)} of all ${n(facts.rawCount)} bookings had a refundable deposit, and ${REFUNDABLE.canceled} of those were canceled. Too few for the model to know them well.`
                        : `${n(all.canceled)} of all ${n(all.count)} bookings marked non-refundable were canceled. The records cannot say why.`}
                </p>
            )}
        </div>
    );
};
