import React, { useRef } from 'react';

/** Few enough to see what the time does. Between them the model's answer goes up and down from day to day. */
export const STOPS: [days: number, name: string][] = [[1, '1 day'], [7, '1 week'], [30, '1 month'], [90, '3 months'], [180, '6 months'], [365, '1 year']];
/** The day it was really booked has a stop of its own */
export const stopsFor = (booked: number) => [...new Set([...STOPS.map(([days]) => days), booked])].sort((a, b) => a - b);
const daysIn = (days: number) => (days === 0 ? 'same day' : `${days} day${days === 1 ? '' : 's'}`);
const nameOf = (days: number) => STOPS.find(([d]) => d === days)?.[1] ?? daysIn(days);

interface BarProps {
    /** As it was booked, and as it is set now */
    booked: number;
    days: number;
    onChange: (days: number) => void;
}

/** What if they had booked at another time. The real slider lies on top of the drawing, so every way to move one works. */
export const Bar: React.FC<BarProps> = ({ booked, days, onChange }) => {
    const stops = stopsFor(booked);
    const at = stops.indexOf(days);
    const real = stops.indexOf(booked);
    const end = stops.length - 1;
    /** A finger on the bar may still turn out to be scrolling the page. Until it moves sideways, nothing changes. */
    const finger = useRef<{ x: number; y: number; start: number; waiting: boolean; wanted?: number }>();
    const set = (wanted: number) => {
        if (finger.current?.waiting) finger.current.wanted = wanted;
        else if (wanted !== days) onChange(wanted);
    };
    const letGo = (e: React.PointerEvent) => {
        const f = finger.current;
        finger.current = undefined;
        if (!f) return;
        if (e.type === 'pointercancel') onChange(f.start);
        // Lifted before it went anywhere sideways: a tap sets the value, a swipe up or down was meant for the page
        else if (f.waiting && f.wanted !== undefined && Math.abs(e.clientY - f.y) < 10) onChange(f.wanted);
    };
    const place = (i: number) => ({ '--at': i / end } as React.CSSProperties);

    return (
        <div className="date">
            <label htmlFor="days-ahead">
                {days === booked ? `What if they had booked ${booked >= 60 ? 'later' : 'earlier'}?` : `What if they had booked ${nameOf(days)} ahead?`}
            </label>
            <span className="stops">
                <i className="rail" /><i className="rail full" style={place(at)} />
                {stops.map((d, i) => <i key={d} className={`stop ${i <= at ? 'full' : ''} ${i === real ? 'real' : ''}`} style={place(i)} />)}
                <i className="grip" style={place(at)} />
                <input
                    id="days-ahead"
                    type="range"
                    aria-label="Days booked ahead"
                    aria-valuetext={`${nameOf(days)}${days === 0 ? '' : ' ahead'}${days === booked ? ', as it was booked' : ''}`}
                    min={0}
                    max={end}
                    step={1}
                    value={at}
                    onChange={(e) => set(stops[Number(e.target.value)])}
                    onPointerDown={(e) => { finger.current = { x: e.clientX, y: e.clientY, start: days, waiting: e.pointerType === 'touch' }; }}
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
            <p className="ends" aria-hidden="true">
                {real > 0 && <span>{nameOf(stops[0])}</span>}
                <b className={real === 0 ? 'first' : real === end ? 'last' : real === end - 1 ? 'near' : ''} style={place(real)}>{nameOf(booked)}</b>
                {real < end && <span className="last">{nameOf(stops[end])}</span>}
            </p>
        </div>
    );
};
