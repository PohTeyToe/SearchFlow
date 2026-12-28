import React, { useRef } from 'react';
import type { Shape } from './contents';

export type Outcome = 'canceled' | 'stayed';
export const SAY: Record<Outcome, string> = { canceled: 'Canceled', stayed: 'Stayed' };
const SIDES = ['canceled', 'stayed'] as const;
/** A tag counts once it is let go this far down on the case */
const ON_THE_CASE = 34;

/** Where the two tags hang on the rim of a case, in pixels. Nothing inside a case reaches this high. */
export function placesOn({ w, body }: Shape, unit: number) {
    const middle = w / 2;
    const bottom = (body.y + 17) * unit;
    const height = Math.min(62, Math.max(40, 50 * unit));
    const width = Math.min(210, (middle - 50) * unit);
    const inner = 52 * unit;
    return {
        height, width,
        top: bottom - height,
        left: { canceled: middle * unit - inner - width, stayed: middle * unit + inner },
        /** The feet of the handle, where the strings are tied */
        tied: { canceled: middle * unit - 47 * unit, stayed: middle * unit + 47 * unit, y: body.y * unit },
        size: Math.min(height * 0.42, width / 5.7),
        stamp: Math.min(40 * unit, 58),
    };
}
type Places = ReturnType<typeof placesOn>;
interface Way { x: number; y: number }

/** The two answers, tied to the handle. Pull one down onto the case, or just press it. */
export const Answers: React.FC<{ places: Places; onAnswer: (answer: Outcome, from: Way) => void }> = ({ places, onAnswer }) => {
    const { height, width, top, left, tied, size } = places;
    const lines = useRef<Partial<Record<Outcome, SVGLineElement | null>>>({});
    const held = useRef<{ id: number; x: number; y: number; dx: number; dy: number }>();
    /** Once a tag has left its place, letting it go is no press, wherever that happens */
    const pulled = useRef(false);

    /** Middle of the eyelet, on the side of the handle */
    const eye = (side: Outcome) => ({ x: left[side] + (side === 'canceled' ? width - 9 : 9), y: top + height / 2 });
    const hang = (side: Outcome, el: HTMLElement, dx: number, dy: number) => {
        el.style.transform = dx || dy ? `translate(${dx}px, ${dy}px)` : '';
        const line = lines.current[side];
        line?.setAttribute('x2', String(eye(side).x + dx));
        line?.setAttribute('y2', String(eye(side).y + dy));
    };
    const letGo = (side: Outcome) => (e: React.PointerEvent<HTMLButtonElement>) => {
        const h = held.current;
        if (!h || h.id !== e.pointerId) return;
        held.current = undefined;
        e.currentTarget.classList.remove('held');
        if (e.type === 'pointerup' && h.dy > ON_THE_CASE) return onAnswer(side, { x: h.dx, y: h.dy });
        hang(side, e.currentTarget, 0, 0);
    };

    return (
        <div className="answers" role="group" aria-label="What do you think?" data-still>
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
                        if (Math.hypot(h.dx, h.dy) > 6) pulled.current = true;
                        hang(side, e.currentTarget, h.dx, h.dy);
                    }}
                    onPointerUp={letGo(side)}
                    onPointerCancel={letGo(side)}
                    // A key has no detail. While one tag is in a hand, nothing else answers.
                    onClick={(e) => { if (!held.current && !(pulled.current && e.detail > 0)) onAnswer(side, { x: 0, y: 0 }); }}
                >
                    {SAY[side]}
                </button>
            ))}
        </div>
    );
};

interface StampedProps {
    places: Places;
    truth: Outcome;
    /** Just now: which tag was let go, and where. It stays there for a moment, then the stamp comes down. */
    now?: Way & { guess: Outcome };
}

/** What really happened. Said in words by the line below the belt. */
export const Stamped: React.FC<StampedProps> = ({ places, truth, now }) => {
    const { height, width, top, left, size, stamp } = places;
    const other = now?.guess === 'canceled' ? 'stayed' : 'canceled';
    const tag = { top, width, height, fontSize: size };
    return (
        <div className={now ? 'stamped now' : 'stamped'} aria-hidden="true">
            {now && (
                <>
                    <span className={`paper other ${other}`} style={{ ...tag, left: left[other] }}>{SAY[other]}</span>
                    <span
                        className={`paper mine ${now.guess}`}
                        style={{ ...tag, left: left[now.guess], transform: `translate(${now.x}px, ${now.y}px)` }}
                    >
                        {SAY[now.guess]}
                    </span>
                </>
            )}
            <span className="truth" style={{ top, height, fontSize: stamp }}><b>{SAY[truth]}</b></span>
        </div>
    );
};
