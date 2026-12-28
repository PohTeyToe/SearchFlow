import React, { useRef } from 'react';

const YEAR = 365;
const said = (days: number) => (days === 0 ? 'on the same day' : `${days} day${days === 1 ? '' : 's'} ahead`);

interface BarProps {
    /** As it was booked, and as it is set now */
    booked: number;
    days: number;
    onChange: (days: number) => void;
}

/** What if they had booked at another time */
export const Bar: React.FC<BarProps> = ({ booked, days, onChange }) => {
    const min = booked === 0 ? 0 : 1;
    const max = booked > YEAR ? 2 * YEAR : YEAR;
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

    return (
        <div className="date">
            <label htmlFor="days-ahead">
                {days === booked ? `What if they had booked ${booked >= 60 ? 'later' : 'earlier'}?` : `What if they had booked ${said(days)}?`}
            </label>
            <input
                id="days-ahead"
                type="range"
                aria-label="Days booked ahead"
                aria-valuetext={`${said(days)}${days === booked ? ', as it was booked' : ''}`}
                style={{ '--at': (days - min) / (max - min) } as React.CSSProperties}
                min={min}
                max={max}
                step={1}
                value={days}
                onChange={(e) => set(Number(e.target.value))}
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
            <p aria-hidden="true"><span>{min ? '1 day' : 'same day'}</span><span>{max > YEAR ? '2 years' : '1 year'}</span></p>
        </div>
    );
};
