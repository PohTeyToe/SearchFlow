import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { clamp } from '../../utils';
import { RIM, shapeFor, type Shape } from './shape';

/** Everything in pixels, for the picture above the desk. The beam stands still, and the cases come to it. */
export function measure(width: number, height: number) {
    const phone = width < 760;
    /** The question on a line of its own above the number, where there is no room beside it */
    const stacked = phone || (width < 1100 && height >= 620);
    /** No room above it either, so the question is small */
    const short = width < 1100 && !stacked;
    const belt = phone ? 18 : 30;
    const line = Math.round(width * (phone ? 0.62 : 0.66));
    /** Room above the case for the number */
    const top = phone ? clamp(214 + (height - 526) * 0.28, 214, 250) : stacked ? clamp(height * 0.38, 170, 280) : short ? clamp(height * 0.36, 178, 210) : clamp(height * 0.3, 182, 224);
    const { unit, shape } = shapeFor({ w: line - (phone ? 5 : 90), h: Math.max(150, height - belt - top) }, phone);
    const bag = shape.w * unit;
    const tag = Math.min(64, Math.max(44, 52 * unit));
    const stamp = Math.min(tag * 0.68, bag / 9);
    /** How far the tags, and the stamp with its slant, stand out above the case. All text stands above `asked`. */
    const out = Math.max(tag, stamp * 1.83) - (shape.body.y + RIM) * unit;
    const ask = phone ? 36 : 28;
    const asked = shape.h * unit + belt + Math.max(phone ? 2 : 6, out + 3);
    return {
        width, height, phone, stacked, short, belt, line, shape, unit, bag, tag, stamp, asked,
        /** Left edge of a case that waits: it already touches the beam. In the scanner, and where only its edge peeks in. */
        waiting: line - bag * 0.065,
        inside: (line - bag) / 2,
        edge: width - (phone ? 52 : Math.min(clamp(width * 0.09, 84, 150), bag * 0.22)),
        digits: phone ? clamp((height - asked - ask - (width < 480 ? 122 : 134)) / 0.82, 58, line * 0.335) : Math.min(180, (height - asked - ask - (stacked ? 140 : 32)) / 0.82),
    };
}
export type Size = ReturnType<typeof measure>;

/** `pos` is the way of the current case: -1 where only its edge peeks in, 0 where it waits, 1 in the scanner */
export function placeOf(which: 'current' | 'following' | 'leaving', pos: number, { waiting, inside, edge, bag }: Size) {
    if (which === 'leaving') return inside - (inside + bag + 40) * clamp(pos + 1, 0, 1);
    const x = pos < 0 ? waiting - (edge - waiting) * pos : waiting - (waiting - inside) * pos;
    // They stand on one belt, so a hand that pulls one pulls them all
    return which === 'current' ? x : edge + x - inside;
}
const posAt = (x: number, { waiting, inside, edge }: Size) => clamp(x > waiting ? (waiting - x) / (edge - waiting) : (waiting - x) / (waiting - inside), -1, 1);

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
/** Ways per second. Anything slower is a hand that puts the case somewhere. */
const FAST = 1.2;
/** How long a thing lights the beam, in units of the case */
const SHINE = 16;
/** By itself: the way to the next thing, and the time to read it */
const MOVE = 600;
const READ = 900;

interface PullOptions {
    last: number;
    from?: { n: number; done: boolean };
    /** Nothing is left to do with the case in the scanner */
    ready: boolean;
    /** The belt runs by itself */
    playing: boolean;
    /** A hand has taken over, by a pull or only by a tap */
    onHand: (tapped?: boolean) => void;
    /** Up to where each thing in the current case reaches */
    reachIn: (shape: Shape) => number[];
}

/**
 * The cases on their belt. It can carry them into the scanner by itself, and a hand can take over at any point:
 * then it follows the hand one to one and stays where it is let go. A case that is in stays in.
 */
export function usePull({ last, from, ready, playing, onHand, reachIn }: PullOptions) {
    const sceneRef = useRef<HTMLDivElement>(null);
    const [size, setSize] = useState(() => measure(1440, 700));
    const sizeRef = useRef(size);
    /** The case to pull or in the scanner, and the one on its way out */
    const [n, setN] = useState(from?.n ?? 0);
    const [leaving, setLeaving] = useState<number>();
    const [done, setDone] = useState(from?.done ?? false);
    /** A hand is pulling right now */
    const [held, setHeld] = useState(false);
    /** Nothing moves and no hand is on it. Whoever runs the belt goes on from here, whatever it was that brought it to rest. */
    const [resting, setResting] = useState(true);
    /** How many things have come through, and which one is in the beam right now */
    const [through, setThrough] = useState(0);
    const [beam, setBeam] = useState<number>();
    const at = useRef({ n, leaving: undefined as number | undefined, done, pos: done ? 1 : 0, frame: 0, speed: 0, belt: 0, frozen: false, goal: undefined as number | undefined });
    const drag = useRef<{ id: number; x: number; from: { x: number; y: number; pos: number; goal?: number }; time: number; decided: boolean; next?: boolean }>();
    const playingRef = useRef(playing);
    playingRef.current = playing;
    const reach = useRef(reachIn);
    reach.current = reachIn;

    const paint = useCallback(() => {
        const scene = sceneRef.current;
        if (!scene) return;
        const now = at.current;
        const s = sizeRef.current;
        scene.querySelectorAll<HTMLElement>('[data-case]').forEach((el) => {
            const i = Number(el.dataset.case);
            // The one on its way out may be any, after "Start over"
            const which = i === now.n ? 'current' : i === now.leaving ? 'leaving' : 'following';
            el.style.transform = `translate3d(${placeOf(which, now.pos, s)}px,0,0)`;
        });
        const x = placeOf('current', now.pos, s);
        const roll = scene.querySelector<HTMLElement>('[data-roll]');
        if (roll) roll.style.transform = `translate3d(${((x + now.belt) % 90) - 90}px,0,0)`;
        const hint = scene.querySelector<HTMLElement>('[data-hint]');
        if (hint) hint.style.opacity = String(now.pos < 0 ? 0 : Math.max(0, 1 - now.pos * 8));
        const parts = reach.current(s.shape);
        const passed = (s.line - x) / s.unit;
        const count = now.pos >= 1 ? parts.length : parts.filter((right) => right <= passed).length;
        setThrough(count);
        // Together with the number, and until the next one comes near
        const until = Math.min(parts[count - 1] + SHINE, parts[count] ?? Infinity);
        setBeam(count > 0 && now.pos < 1 && passed < until ? count - 1 : undefined);
    }, []);

    /** Always from what is so, never from what just happened */
    const report = useCallback(() => setResting(at.current.goal === undefined && !drag.current), []);

    /** Moves by itself from here to there, and tells when it has arrived */
    const go = useCallback((to: number, ms: number, then?: () => void, ease = (t: number) => 1 - (1 - t) ** 2.4) => {
        const now = at.current;
        cancelAnimationFrame(now.frame);
        // A finger that rests on a belt that runs by itself holds it
        now.frozen = playingRef.current && !!drag.current;
        now.goal = to;
        const arrive = () => {
            now.pos = to;
            now.goal = undefined;
            if (to >= 0 && now.leaving !== undefined) {
                now.leaving = undefined;
                setLeaving(undefined);
            }
            then?.();
            report();
            paint();
        };
        report();
        if (reducedMotion() || ms <= 0) return arrive();
        const start = now.pos;
        let last = 0;
        let spent = 0;
        const tick = (time: number) => {
            // Counted frame by frame, so a hidden tab or a finger on it holds the belt
            if (last && !now.frozen) spent += Math.min(50, time - last);
            last = time;
            if (spent >= ms) return arrive();
            now.pos = start + (to - start) * ease(spent / ms);
            paint();
            now.frame = requestAnimationFrame(tick);
        };
        now.frame = requestAnimationFrame(tick);
    }, [paint, report]);

    const arrived = useCallback(() => {
        at.current.done = true;
        setDone(true);
    }, []);
    const finish = useCallback(() => go(1, 2600 * clamp(1 - at.current.pos, 0.2, 1.25), arrived), [arrived, go]);
    /** By itself, one thing after the other: it comes, it counts, and it stays long enough to be read */
    const glide = useCallback(() => {
        // Not out of a hand
        if (drag.current?.decided) return;
        const s = sizeRef.current;
        const { pos } = at.current;
        const stop = reach.current(s.shape).map((right) => posAt(s.line - (right + 4) * s.unit, s)).find((to) => to > pos + 0.001);
        if (stop === undefined) return go(1, Math.max(650, 1500 * (1 - pos)), arrived);
        go(stop, MOVE, () => go(stop, READ, () => glide()), (t) => t * t * (3 - 2 * t));
    }, [arrived, go]);
    const rollIn = useCallback(() => go(0, 750 * Math.max(0.3, -at.current.pos)), [go]);
    /** The case in the scanner is on its way out, and the one whose edge peeks in is the current one */
    const next = useCallback((to = at.current.n + 1) => {
        const now = at.current;
        const s = sizeRef.current;
        cancelAnimationFrame(now.frame);
        now.belt += placeOf('current', now.pos, s) - s.edge;
        now.leaving = now.done && to !== now.n ? now.n : undefined;
        now.n = clamp(to, 0, last);
        now.done = false;
        now.pos = -1;
        setLeaving(now.leaving);
        setN(now.n);
        setDone(false);
        paint();
    }, [last, paint]);
    /** The next one was only touched, so the last one comes back as it was */
    const putBack = useCallback((to: number) => go(-1, 220, () => {
        const now = at.current;
        now.belt += placeOf('current', -1, sizeRef.current) - placeOf('current', 1, sizeRef.current);
        Object.assign(now, { n: to, leaving: undefined, done: true, pos: 1 });
        setN(to);
        setLeaving(undefined);
        setDone(true);
    }), [go]);
    const allThrough = useCallback(() => {
        const s = sizeRef.current;
        return reach.current(s.shape).every((right) => right <= (s.line - placeOf('current', at.current.pos, s)) / s.unit);
    }, []);
    /**
     * The only place that decides where a case belongs once nobody holds it, whatever ended the hold.
     * `pulled`: a hand let it go. `stopped`: a tap, a key or the button. `nothing`: the touch was for the page, so all goes on as before.
     */
    const settle = useCallback((how: 'pulled' | 'stopped' | 'nothing', { speed = 0, from, next: pulledNext }: { speed?: number; from?: { pos: number; goal?: number }; next?: boolean } = {}) => {
        const now = at.current;
        now.frozen = false;
        if (now.done) return report();
        // The next one was hardly moved, so the last one comes back as it was
        if (pulledNext && now.leaving !== undefined && (how === 'nothing' || (now.pos < -0.5 && speed <= FAST))) return putBack(now.leaving);
        if (now.pos < 0) return rollIn();
        // With everything in it seen, a case belongs in the scanner
        if (allThrough()) return finish();
        // A belt that runs by itself is only let go: whoever runs it takes it from here
        if (how === 'nothing' && !playingRef.current) {
            if (from?.goal === 1) return finish();
            return go(from?.goal ?? from?.pos ?? now.pos, 200);
        }
        if (how === 'pulled' && speed > FAST) return finish();
        if (how === 'pulled' && speed < -FAST) return go(0, 300);
        // It rests right where it is
        cancelAnimationFrame(now.frame);
        now.goal = undefined;
        report();
    }, [allThrough, finish, go, putBack, report, rollIn]);
    const halt = useCallback(() => settle('stopped'), [settle]);
    const push = useCallback((to?: number) => {
        const now = at.current;
        if (to === now.n) {
            // Start over with the first one: back to where it came from
            now.done = false;
            setDone(false);
            return go(0, 650);
        }
        next(to);
        rollIn();
    }, [go, next, rollIn]);
    /** By keys: a little in or out */
    const nudge = useCallback((by: number) => {
        const now = at.current;
        if (now.done) return;
        const to = clamp(now.pos + by, 0, 1);
        if (to > 0.99) finish();
        else go(to, 120, halt);
    }, [finish, go, halt]);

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
        setHeld(false);
        // Still captured when the button was let go outside the window. The next press is for something else.
        if (e.currentTarget.hasPointerCapture?.(d.id)) e.currentTarget.releasePointerCapture(d.id);
        // Only a hand that lets go has pulled, and only a tap has stopped the belt. Anything else was for the page.
        const letGo = e.type === 'pointerup' || e.type === 'pointermove';
        if (letGo && d.decided) {
            onHand();
            // A hand that stopped before letting go is not throwing
            return settle('pulled', { speed: e.timeStamp - d.time > 90 ? 0 : at.current.speed, next: d.next });
        }
        if (e.type === 'pointerup' && playing) {
            onHand(true);
            return settle('stopped');
        }
        if (d.decided) return settle('nothing', { from: d.from, next: d.next });
        // It was never taken from its way
        at.current.frozen = false;
        report();
    };
    const hand = {
        onPointerDown: (e: React.PointerEvent) => {
            const now = at.current;
            if (e.button !== 0 || drag.current || (e.target as Element).closest('[data-still]') || (now.done && !playing && !(ready && now.n < last))) return;
            now.speed = 0;
            // A belt that runs by itself holds at once. What a hand began goes on until it is clear that this is a pull.
            now.frozen = playing;
            drag.current = { id: e.pointerId, x: e.clientX, from: { x: e.clientX, y: e.clientY, pos: now.pos, goal: now.goal }, time: e.timeStamp, decided: false };
            e.currentTarget.setPointerCapture(e.pointerId);
            report();
        },
        onPointerMove: (e: React.PointerEvent) => {
            const d = drag.current;
            if (!d || e.pointerId !== d.id) return;
            // The button was let go where the page could not hear it
            if (e.pointerType === 'mouse' && e.buttons === 0) return release(e);
            const now = at.current;
            if (!d.decided) {
                const across = Math.abs(e.clientX - d.from.x);
                const along = Math.abs(e.clientY - d.from.y);
                // A finger may be about to scroll the page. A mouse is not.
                const mouse = e.pointerType === 'mouse';
                if (Math.max(across, mouse ? 0 : along) < (mouse ? 4 : 8)) return;
                if (!mouse && along >= across) return release(e);
                // It came to rest in the scanner in the meantime, or it is pulled the wrong way
                if (now.done && !(ready && now.n < last && e.clientX < d.from.x)) return release(e);
                d.decided = true;
                setHeld(true);
                now.frozen = false;
                cancelAnimationFrame(now.frame);
                now.goal = undefined;
                d.from.pos = now.pos;
                if (now.done) {
                    // The next one is pulled by its edge. It pushes the last one out.
                    d.next = true;
                    next();
                }
            }
            const s = sizeRef.current;
            const by = d.x - e.clientX;
            now.speed = now.speed * 0.45 + (by / (s.waiting - s.inside) / (Math.max(4, e.timeStamp - d.time) / 1000)) * 0.55;
            d.x = e.clientX;
            d.time = e.timeStamp;
            now.pos = posAt(placeOf('current', now.pos, s) - by, s);
            paint();
        },
        onPointerUp: release,
        onPointerCancel: release,
        onLostPointerCapture: release,
    };

    return { sceneRef, size, n, leaving, done, through, beam, held, resting, hand, glide, halt, finish, push, nudge };
}
