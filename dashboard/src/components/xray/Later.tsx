import React, { useRef } from 'react';

/** Nearly all bookings were made within this many days */
const USUAL = 400;
const MONTH = 30;

interface LaterProps {
    /** As it was booked, and as it is set now */
    booked: number;
    days: number;
    onChange: (days: number) => void;
}

const said = (days: number) => (days === 0 ? 'on the same day' : `${days} day${days === 1 ? '' : 's'} ahead`);

/** What if they had booked at another time: the calendar laid out in months, to be pushed together or pulled apart */
export const Later: React.FC<LaterProps> = ({ booked, days, onChange }) => {
    const max = Math.max(USUAL, booked);
    /** A finger on the strip may still turn out to be scrolling the page. Until it moves sideways, nothing changes. */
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
    const title = days === booked
        ? `What if they had booked ${booked >= 2 * MONTH ? 'later' : 'earlier'}?`
        : `What if they had booked ${said(days)}?`;

    return (
        <div className="later">
            <label htmlFor="days-ahead">{title}</label>
            <span className="strip" style={{ '--at': days / max, '--was': booked / max, '--page': MONTH / max } as React.CSSProperties}>
                <i className="pages rail" aria-hidden="true" />
                <i className="pages" aria-hidden="true" />
                {days !== booked && <i className="was" aria-hidden="true" />}
                <i className="grip" aria-hidden="true" />
                <input
                    id="days-ahead"
                    type="range"
                    aria-label="Days booked ahead"
                    aria-valuetext={`${said(days)}${days === booked ? ', as it was booked' : ''}`}
                    min={0}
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
            </span>
        </div>
    );
};
