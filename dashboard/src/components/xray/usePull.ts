import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { clamp } from '../../utils';
import { shapeFor, throughAt } from './shape';

/** Everything in pixels, for the picture above the panel. The scanner stands still, the cases come to it. */
export function measure(width: number, height: number) {
    const phone = width < 760;
    const belt = phone ? 18 : 28;
    /** Where the scanner begins. It holds a whole case. On a phone the one that waits may stand out on the right. */
    const line = Math.round(width * (phone ? 0.6 : 0.5));
    const room = { w: line - (phone ? 7 : 48), h: Math.max(150, height - belt - (phone ? 78 : height < 300 ? 62 : 88)) };
    const { unit, shape } = shapeFor(room, phone);
    const bag = shape.w * unit;
    return {
        width, height, phone, belt, shape, unit, bag, line,
        /** Left edge of the case */
        waiting: line + (phone ? 4 : (width - line - bag) / 2),
        inside: (line - bag) / 2,
    };
}
export type Size = ReturnType<typeof measure>;

/** Left edge of a case. `pos` is the way of the current one, from 0 where it waits to 1 in the scanner. */
export function placeOf(which: 'current' | 'following' | 'leaving', { pos, out }: { pos: number; out: number }, { waiting, inside, bag }: Size) {
    // They stand on one belt, so a hand that pulls one pulls them all
    const way = waiting - inside;
    if (which === 'current') return waiting - way * pos;
    if (which === 'following') return waiting + way * (1 - pos);
    return inside - Math.max(way * pos, (inside + bag + 20) * out);
}

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
/** Ways per second. Anything slower is a hand that puts the case somewhere. */
const FAST = 1.2;

interface PullOptions {
    last: number;
    from?: { n: number; done: boolean };
    /** Nothing is left to do with the case in the scanner */
    ready: boolean;
}

/**
 * The cases on their belt, pulled into the scanner by hand. It follows the hand one to one, stays where it is let go,
 * and a case that is in stays in. By itself it only finishes what a hand began, and lets a case out when it is told to.
 */
export function usePull({ last, from, ready }: PullOptions) {
    const sceneRef = useRef<HTMLDivElement>(null);
    const [size, setSize] = useState(() => measure(1440, 600));
    const sizeRef = useRef(size);
    /** The case to pull or in the scanner, and the one on its way out */
    const [n, setN] = useState(from?.n ?? 0);
    const [leaving, setLeaving] = useState<number>();
    const [done, setDone] = useState(from?.done ?? false);
    const [through, setThrough] = useState(0);
    const at = useRef({ n, leaving: undefined as number | undefined, done, pos: done ? 1 : 0, out: 1, frames: { pos: 0, out: 0 }, speed: 0 });
    const drag = useRef<{ id: number; x: number; from: { x: number; y: number; pos: number }; time: number; decided: boolean }>();

    const paint = useCallback(() => {
        const scene = sceneRef.current;
        if (!scene) return;
        const now = at.current;
        const s = sizeRef.current;
        scene.querySelectorAll<HTMLElement>('[data-case]').forEach((el) => {
            const i = Number(el.dataset.case);
            // The one on its way out may be any, after "Start over"
            const which = i === now.n ? 'current' : i === now.leaving ? 'leaving' : 'following';
            el.style.transform = `translate3d(${placeOf(which, now, s)}px,0,0)`;
        });
        const x = placeOf('current', now, s);
        const roll = scene.querySelector<HTMLElement>('[data-roll]');
        if (roll) roll.style.transform = `translate3d(${(x % 90) - 90}px,0,0)`;
        const sign = scene.querySelector<HTMLElement>('[data-sign]');
        if (sign) sign.style.opacity = String(now.leaving !== undefined ? 0 : Math.max(0, 1 - now.pos * 5));
        setThrough(now.pos >= 1 ? s.shape.slots.length : throughAt(s.shape, (s.line - x) / s.unit));
    }, []);

    /** Moves by itself from here to there, and tells when it has arrived */
    const go = useCallback((what: 'pos' | 'out', to: number, ms: number, then?: () => void) => {
        const now = at.current;
        cancelAnimationFrame(now.frames[what]);
        const arrive = () => {
            now[what] = to;
            then?.();
            paint();
        };
        if (reducedMotion() || ms <= 0) return arrive();
        const start = now[what];
        let began = 0;
        const tick = (time: number) => {
            began ||= time;
            const t = (time - began) / ms;
            if (t >= 1) return arrive();
            now[what] = start + (to - start) * (1 - (1 - t) ** 3);
            paint();
            now.frames[what] = requestAnimationFrame(tick);
        };
        now.frames[what] = requestAnimationFrame(tick);
    }, [paint]);

    const finish = useCallback(() => go('pos', 1, 700 * Math.max(0.35, 1 - at.current.pos), () => {
        at.current.done = true;
        setDone(true);
    }), [go]);
    /** The case in the scanner goes out, and the one that stands behind it is the current one */
    const next = useCallback((to = at.current.n + 1) => {
        const now = at.current;
        cancelAnimationFrame(now.frames.pos);
        cancelAnimationFrame(now.frames.out);
        now.leaving = now.done && to !== now.n ? now.n : undefined;
        now.n = clamp(to, 0, last);
        now.done = false;
        now.pos = 0;
        now.out = 0;
        setLeaving(now.leaving);
        setN(now.n);
        setDone(false);
        paint();
    }, [last, paint]);
    const letOut = useCallback(() => go('out', 1, 650, () => {
        at.current.leaving = undefined;
        setLeaving(undefined);
    }), [go]);
    /** By keys: a little in or out */
    const nudge = useCallback((by: number) => {
        const now = at.current;
        if (now.done) return;
        const to = clamp(now.pos + by, 0, 1);
        if (to > 0.99) finish();
        else go('pos', to, 120);
    }, [finish, go]);

    useLayoutEffect(() => {
        const scene = sceneRef.current;
        if (!scene) return;
        const fit = () => {
            const width = scene.clientWidth;
            const height = scene.clientHeight;
            if (width && height && (width !== sizeRef.current.width || height !== sizeRef.current.height)) {
                sizeRef.current = measure(width, height);
                setSize(sizeRef.current);
            }
            paint();
        };
        fit();
        const observer = new ResizeObserver(fit);
        observer.observe(scene);
        const { frames } = at.current;
        return () => {
            observer.disconnect();
            cancelAnimationFrame(frames.pos);
            cancelAnimationFrame(frames.out);
        };
    }, [paint]);
    useLayoutEffect(paint);

    const release = (e: React.PointerEvent) => {
        const d = drag.current;
        if (!d || e.pointerId !== d.id) return;
        drag.current = undefined;
        // Still captured when the button was let go outside the window. The next press is for something else.
        if (e.currentTarget.hasPointerCapture?.(d.id)) e.currentTarget.releasePointerCapture(d.id);
        const now = at.current;
        if (now.done || !d.decided) return;
        if (now.leaving !== undefined) letOut();
        // The touch was taken away, to scroll the page for one. That is no pull, so the case goes back to where it was.
        if (e.type === 'pointercancel') return go('pos', d.from.pos, 200);
        // A hand that stopped before letting go is not throwing
        const speed = e.timeStamp - d.time > 90 ? 0 : now.speed;
        const s = sizeRef.current;
        const all = throughAt(s.shape, (s.line - placeOf('current', now, s)) / s.unit) === s.shape.slots.length;
        if (all || (now.pos > 0 && speed > FAST)) finish();
        else if (speed < -FAST) go('pos', 0, 300);
    };
    const hand = {
        onPointerDown: (e: React.PointerEvent) => {
            const now = at.current;
            if (e.button !== 0 || drag.current || (now.done && !(ready && now.n < last))) return;
            if (!now.done) cancelAnimationFrame(now.frames.pos);
            now.speed = 0;
            // A finger may be about to scroll the page. A mouse is not.
            drag.current = { id: e.pointerId, x: e.clientX, from: { x: e.clientX, y: e.clientY, pos: now.done ? 0 : now.pos }, time: e.timeStamp, decided: e.pointerType === 'mouse' };
            e.currentTarget.setPointerCapture(e.pointerId);
        },
        onPointerMove: (e: React.PointerEvent) => {
            const d = drag.current;
            if (!d || e.pointerId !== d.id) return;
            // The button was let go where the page could not hear it
            if (e.pointerType === 'mouse' && e.buttons === 0) return release(e);
            if (!d.decided) {
                const across = Math.abs(e.clientX - d.from.x);
                const along = Math.abs(e.clientY - d.from.y);
                if (Math.max(across, along) < 6) return;
                if (along >= across) {
                    drag.current = undefined;
                    return;
                }
                d.decided = true;
            }
            const now = at.current;
            if (now.done) {
                // The next one was pulled without asking for it. It pushes the last one out.
                if (d.from.x - e.clientX < 5) return;
                next();
            }
            const { waiting, inside } = sizeRef.current;
            const by = (d.x - e.clientX) / (waiting - inside);
            now.speed = now.speed * 0.45 + (by / (Math.max(4, e.timeStamp - d.time) / 1000)) * 0.55;
            d.x = e.clientX;
            d.time = e.timeStamp;
            now.pos = clamp(now.pos + by, 0, 1);
            paint();
        },
        onPointerUp: release,
        onPointerCancel: release,
    };
    const push = useCallback((to?: number) => {
        const now = at.current;
        if (to === now.n) {
            // Start over with the first one: back to where it came from
            now.done = false;
            setDone(false);
            return go('pos', 0, 650);
        }
        next(to);
        letOut();
    }, [go, next, letOut]);

    return { sceneRef, size, n, leaving, done, through, hand, finish, push, nudge };
}
