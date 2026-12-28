import React, { useRef } from 'react';
import { RIM, type Shape } from './shape';
import type { Size } from './usePull';

export type Outcome = 'canceled' | 'stayed';
export const SAY: Record<Outcome, string> = { canceled: 'Canceled', stayed: 'Stayed' };
const SIDES = ['canceled', 'stayed'] as const;
/** A tag counts once it is let go this far down on the case */
const ON_THE_CASE = 34;
/** Pixels per millisecond */
const SWIPE = 0.7;

/** Where the two tags hang on the rim of a case, in pixels. Nothing inside a case reaches this high. */
export function placesOn({ w, body }: Shape, { unit, tag: height, stamp }: Size) {
    const middle = w / 2;
    const bottom = (body.y + RIM) * unit;
    const width = Math.min(230, (middle - 40) * unit);
    const inner = 42 * unit;
    return {
        height, width,
        top: bottom - height,
        left: { canceled: middle * unit - inner - width, stayed: middle * unit + inner },
        /** The feet of the handle, where the strings are tied */
        tied: { canceled: middle * unit - 47 * unit, stayed: middle * unit + 47 * unit, y: body.y * unit },
        size: Math.min(height * 0.42, width / 5.6),
        stamp,
    };
}
type Places = ReturnType<typeof placesOn>;
export interface Way { x: number; y: number }

/** The two answers, tied to the handle. Pull one down onto the case, or just press it. */
export const Answers: React.FC<{ places: Places; /** Somebody is about to answer */ onTouch: () => void; onAnswer: (answer: Outcome, from: Way) => void }> = ({ places, onTouch, onAnswer }) => {
    const { height, width, top, left, tied, size } = places;
    const lines = useRef<Partial<Record<Outcome, SVGLineElement | null>>>({});
    const held = useRef<{ id: number; x: number; y: number; dx: number; dy: number; time: number; speed: number }>();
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
        // A quick swipe down was meant for the page. A tag is laid down.
        const swiped = e.pointerType === 'touch' && e.timeStamp - h.time < 90 && h.speed > SWIPE;
        if (e.type === 'pointerup' && h.dy > ON_THE_CASE && !swiped) return onAnswer(side, { x: h.dx, y: h.dy });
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
                    onFocus={onTouch}
                    onPointerDown={(e) => {
                        if (e.button !== 0 || held.current) return;
                        onTouch();
                        pulled.current = false;
                        held.current = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0, time: e.timeStamp, speed: 0 };
                        e.currentTarget.setPointerCapture(e.pointerId);
                        e.currentTarget.classList.add('held');
                    }}
                    onPointerMove={(e) => {
                        const h = held.current;
                        if (!h || h.id !== e.pointerId) return;
                        h.speed = (e.clientY - h.y - h.dy) / Math.max(4, e.timeStamp - h.time);
                        h.time = e.timeStamp;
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
    /** Just now: which tag was let go, and where. The other one drops, and this one goes when the stamp lands. Without a guess both drop. */
    now?: Way & { guess?: Outcome };
}

/** What really happened. Said in words by the line below the belt. */
export const Stamped: React.FC<StampedProps> = ({ places, truth, now }) => {
    const { height, width, top, left, size, stamp } = places;
    const tag = { top, width, height, fontSize: size };
    return (
        <div className={`stamped ${now ? 'now' : ''}`} aria-hidden="true">
            {now && SIDES.map((side) => (
                <span
                    key={side}
                    className={`paper ${side} ${side === now.guess ? 'mine' : 'other'}`}
                    style={{ ...tag, left: left[side], transform: side === now.guess ? `translate(${now.x}px, ${now.y}px)` : undefined }}
                >
                    {SAY[side]}
                </span>
            ))}
            <span className="truth" style={{ bottom: `calc(100% - ${top + height}px)`, fontSize: stamp }}><b>They {truth}</b></span>
        </div>
    );
};
