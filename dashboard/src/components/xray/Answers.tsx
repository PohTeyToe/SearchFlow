import React, { useRef } from 'react';
import type { Shape } from './pack';

export type Outcome = 'canceled' | 'stayed';
export const SAY: Record<Outcome, string> = { canceled: 'Canceled', stayed: 'Stayed' };
const SIDES = ['canceled', 'stayed'] as const;

/** Where the two tags lie on the rim of a case, in pixels. Nothing inside a case reaches this high. */
export function placesOn({ w, body, inside }: Shape, unit: number) {
    const middle = w / 2;
    const bottom = (inside.top - 3) * unit;
    const height = Math.min(62, Math.max(40, 50 * unit));
    const width = Math.min(210, (middle - 50) * unit);
    const inner = 58 * unit;
    return {
        height, width,
        top: bottom - height,
        left: { canceled: middle * unit - inner - width + 6 * unit, stayed: middle * unit + inner - 6 * unit },
        /** The feet of the handle, where the strings are tied */
        tied: { canceled: middle * unit - 47 * unit, stayed: middle * unit + 47 * unit, y: body.y * unit },
        size: Math.min(height * 0.42, width / 5.7),
        /** The stamp gets the other half and the handle */
        stamp: { width: (middle + 46) * unit, size: Math.min(36 * unit, 50) },
    };
}
type Places = ReturnType<typeof placesOn>;

interface AnswersProps {
    places: Places;
    /** Where the tag was let go, as a way from its place */
    onAnswer: (answer: Outcome, from: { x: number; y: number }) => void;
}

/** The two answers, tied to the handle. Pull one down onto the case, or just press it. */
export const Answers: React.FC<AnswersProps> = ({ places, onAnswer }) => {
    const { height, width, top, left, tied, size } = places;
    const lines = useRef<Partial<Record<Outcome, SVGLineElement | null>>>({});
    const held = useRef<{ id: number; x: number; y: number; dx: number; dy: number }>();
    const pulled = useRef(false);

    /** Middle of the eyelet, on the side of the handle */
    const eye = (side: Outcome) => ({ x: left[side] + (side === 'canceled' ? width - 9 : 9), y: top + height / 2 });
    const hang = (side: Outcome, el: HTMLElement, dx: number, dy: number) => {
        el.style.transform = dx || dy ? `translate(${dx}px, ${dy}px) rotate(${Math.max(-14, Math.min(14, dx / 9))}deg)` : '';
        const line = lines.current[side];
        line?.setAttribute('x2', String(eye(side).x + dx));
        line?.setAttribute('y2', String(eye(side).y + dy));
    };
    const letGo = (side: Outcome) => (e: React.PointerEvent<HTMLButtonElement>) => {
        const h = held.current;
        if (!h || h.id !== e.pointerId) return;
        held.current = undefined;
        e.currentTarget.classList.remove('held');
        pulled.current = Math.hypot(h.dx, h.dy) > 6;
        if (e.type === 'pointerup' && h.dy > 26) return onAnswer(side, { x: h.dx, y: h.dy });
        hang(side, e.currentTarget, 0, 0);
    };

    return (
        <div className="answers" role="group" aria-label="What really happened?" data-still>
            <svg className="strings" aria-hidden="true">
                {SIDES.map((side) => <line key={side} ref={(el) => { lines.current[side] = el; }} x1={tied[side]} y1={tied.y} x2={eye(side).x} y2={eye(side).y} />)}
            </svg>
            {SIDES.map((side) => (
                <button
                    key={side}
                    type="button"
                    className={`paper ${side}`}
                    style={{ left: left[side], top, width, height, fontSize: size }}
                    onPointerDown={(e) => {
                        if (e.button !== 0 || held.current) return;
                        pulled.current = false;
                        held.current = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0 };
                        e.currentTarget.setPointerCapture(e.pointerId);
                        e.currentTarget.classList.add('held');
                    }}
                    onPointerMove={(e) => {
                        const h = held.current;
                        if (!h || h.id !== e.pointerId) return;
                        h.dx = e.clientX - h.x;
                        h.dy = e.clientY - h.y;
                        hang(side, e.currentTarget, h.dx, h.dy);
                    }}
                    onPointerUp={letGo(side)}
                    onPointerCancel={letGo(side)}
                    // A tag that was pulled and swung back was not pressed
                    onClick={(e) => (pulled.current && e.detail > 0 ? undefined : onAnswer(side, { x: 0, y: 0 }))}
                >
                    {SAY[side]}
                </button>
            ))}
        </div>
    );
};

interface AnsweredProps {
    places: Places;
    guess: Outcome;
    truth: Outcome;
    /** Just now, and from there. Otherwise it has been on the case for a while. */
    from?: { x: number; y: number };
}

/** Your tag on one side, and on the other what really happened, stamped on. Said in words by the status line. */
export const Answered: React.FC<AnsweredProps> = ({ places, guess, truth, from }) => {
    const { height, width, top, left, size, stamp } = places;
    const other = guess === 'canceled' ? 'stayed' : 'canceled';
    const tag = { top, width, height, fontSize: size };
    return (
        <div className={from ? 'answered now' : 'answered'} aria-hidden="true" style={from && { '--x': `${from.x}px`, '--y': `${from.y}px` } as React.CSSProperties}>
            <span className={`paper mine ${guess}`} style={{ ...tag, left: left[guess] }}>{SAY[guess]}</span>
            {from && <span className={`paper gone ${other}`} style={{ ...tag, left: left[other] }}>{SAY[other]}</span>}
            <span
                className="truth"
                style={{ top: top - height * 0.35, height: height * 1.35, width: stamp.width, fontSize: stamp.size, [guess === 'canceled' ? 'right' : 'left']: 0 }}
            >
                <b>{SAY[truth]}</b>
            </span>
        </div>
    );
};
