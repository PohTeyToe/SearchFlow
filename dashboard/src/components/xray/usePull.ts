import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { clamp } from '../../utils';
import { drawnAt, LYING, STANDING, throughAt } from './contents';

/** Everything in pixels, for the picture above the panel */
export function measure(width: number, height: number) {
    const phone = width < 760;
    const belt = phone ? 18 : 28;
    const room = { w: phone ? width * 0.72 : width / 2 - 48, h: Math.max(130, height - belt - (phone ? 78 : height < 300 ? 62 : 88)) };
    const form = room.h / room.w > 0.94 ? STANDING : LYING;
    const unit = Math.min(room.w / form.w, room.h / form.h, 1.7);
    const shape = drawnAt(form, unit);
    const bag = shape.w * unit;
    // Where the scanner begins, while a case waits and once it is in. A phone has no room for two halves
    // that hold a whole case each, so there the view moves along, and the scanner opens over the case.
    const line = phone ? { from: Math.round(width * 0.24), to: Math.round(width * 0.76) } : { from: Math.round(width / 2), to: Math.round(width / 2) };
    return {
        width, height, phone, belt, shape, unit, bag, line,
        /** Left edge of the case */
        waiting: line.from + (width - line.from - bag) / 2,
        inside: (line.to - bag) / 2,
    };
}
export type Size = ReturnType<typeof measure>;

/** Way of one case: -1 out of sight on the right, 0 waiting, 1 in the scanner, 2 out of sight on the left */
const WAITING = 0;
const IN = 1;
const between = (a: number, b: number, t: number) => a + (b - a) * t;
export function placeAt(pos: number, { width, bag, line, waiting, inside }: Size) {
    if (pos <= WAITING) return { x: between(waiting, width + 20, -pos), line: line.from };
    if (pos <= IN) return { x: between(waiting, inside, pos), line: between(line.from, line.to, pos) };
    const x = between(inside, -bag - 20, pos - IN);
    // The scanner lets the view go back only as far as the case has left it
    return { x, line: clamp(x + bag + 12, line.from, line.to) };
}

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
/** Bags per second. Anything slower is a hand that puts the case somewhere. */
const FAST = 1.2;

interface PullOptions {
    last: number;
    from?: { n: number; done: boolean };
}

/**
 * One case at a time, pulled into the scanner by hand. It follows the hand one to one, stays where it is let go,
 * and once it is in it stays in. By itself it only finishes what a hand began, and leaves when it is told to.
 */
export function usePull({ last, from }: PullOptions) {
    const sceneRef = useRef<HTMLDivElement>(null);
    const [size, setSize] = useState(() => measure(1440, 600));
    const sizeRef = useRef(size);
    const [n, setN] = useState(from?.n ?? 0);
    const [done, setDone] = useState(from?.done ?? false);
    /** On its way out, as it was */
    const [leaving, setLeaving] = useState(false);
    const [through, setThrough] = useState(0);
    const at = useRef({ pos: from?.done ? IN : WAITING, frame: 0, speed: 0 });
    const drag = useRef<{ id: number; x: number; time: number }>();

    const paint = useCallback(() => {
        const scene = sceneRef.current;
        if (!scene) return;
        const { pos } = at.current;
        const { x, line } = placeAt(pos, sizeRef.current);
        const move = (name: string, by: number) => scene.querySelectorAll<HTMLElement>(`[data-${name}]`).forEach((el) => { el.style.transform = `translate3d(${by}px,0,0)`; });
        move('case', x);
        move('line', line);
        move('back', -line);
        move('roll', (x % 90) - 90);
        scene.querySelectorAll<HTMLElement>('[data-sign]').forEach((el) => { el.style.opacity = String(pos <= WAITING ? 1 : Math.max(0, 1 - pos * 5)); });
        const { shape, unit } = sizeRef.current;
        setThrough(pos >= IN ? shape.slots.length : throughAt(shape, (line - x) / unit));
    }, []);

    /** Moves by itself from here to there, and tells when it has arrived */
    const go = useCallback((to: number, ms: number, then?: () => void) => {
        const now = at.current;
        cancelAnimationFrame(now.frame);
        const arrive = () => {
            now.pos = to;
            now.frame = 0;
            paint();
            then?.();
        };
        if (reducedMotion() || ms <= 0) return arrive();
        const start = now.pos;
        let began = 0;
        const tick = (time: number) => {
            began ||= time;
            const t = (time - began) / ms;
            if (t >= 1) return arrive();
            now.pos = between(start, to, 1 - (1 - t) ** 3);
            paint();
            now.frame = requestAnimationFrame(tick);
        };
        now.frame = requestAnimationFrame(tick);
    }, [paint]);

    const finish = useCallback(() => go(IN, 700 * Math.max(0.35, IN - at.current.pos), () => setDone(true)), [go]);
    /** The old case leaves. Then the next one comes and waits. */
    const next = useCallback((to = n + 1) => {
        setDone(false);
        setLeaving(true);
        go(2, 650, () => {
            setLeaving(false);
            setN(clamp(to, 0, last));
            at.current.pos = -1;
            go(WAITING, 650);
        });
    }, [go, last, n]);
    /** By keys: a little in or out */
    const nudge = useCallback((by: number) => {
        const now = at.current;
        if (now.pos < WAITING || now.pos >= IN) return;
        const to = clamp(now.pos + by, WAITING, IN);
        if (to > IN - 0.01) finish();
        else go(to, 120);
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
        const now = at.current;
        return () => {
            observer.disconnect();
            cancelAnimationFrame(now.frame);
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
        // A hand that stopped before letting go is not throwing
        const speed = e.timeStamp - d.time > 90 ? 0 : now.speed;
        if (now.pos >= IN || (now.pos > WAITING && (speed > FAST || throughAt(sizeRef.current.shape, passed(sizeRef.current, now.pos)) === sizeRef.current.shape.slots.length))) finish();
        else if (speed < -FAST) go(WAITING, 300);
    };
    const hand = {
        onPointerDown: (e: React.PointerEvent) => {
            const now = at.current;
            if (e.button !== 0 || drag.current || now.pos >= IN) return;
            // One that is still on its way is there at once
            if (now.pos < WAITING) go(WAITING, 0);
            else cancelAnimationFrame(now.frame);
            now.speed = 0;
            drag.current = { id: e.pointerId, x: e.clientX, time: e.timeStamp };
            e.currentTarget.setPointerCapture(e.pointerId);
        },
        onPointerMove: (e: React.PointerEvent) => {
            const d = drag.current;
            if (!d || e.pointerId !== d.id) return;
            // The button was let go where the page could not hear it
            if (e.pointerType === 'mouse' && e.buttons === 0) return release(e);
            const now = at.current;
            const { waiting, inside } = sizeRef.current;
            const by = (d.x - e.clientX) / (waiting - inside);
            now.speed = now.speed * 0.45 + (by / (Math.max(4, e.timeStamp - d.time) / 1000)) * 0.55;
            d.x = e.clientX;
            d.time = e.timeStamp;
            now.pos = clamp(now.pos + by, WAITING, IN);
            paint();
        },
        onPointerUp: release,
        onPointerCancel: release,
    };

    return { sceneRef, size, n, done, leaving, through, hand, finish, next, nudge };
}
/** How much of the case is in the scanner, in its own units */
const passed = (size: Size, pos: number) => {
    const { x, line } = placeAt(pos, size);
    return (line - x) / size.unit;
};
