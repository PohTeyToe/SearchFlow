import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { clamp } from '../../utils';
import { LYING, STANDING, type Placed, type Shape } from './pack';

/** Everything in pixels, for a stage this large. The scan line stands still, and only the belt moves. */
export function measure(width: number, height: number) {
    const phone = width < 760;
    /** Too narrow to answer beside the tape, so the answer goes below it */
    const compact = width < 1100;
    const short = !phone && height < 660;
    const line = Math.round(width * (phone ? 0.72 : 0.66));
    const desk = compact ? 162 : 132;
    const belt = phone ? 18 : 30;
    /** Room above the bag for the number */
    const top = phone ? clamp(height * 0.3, 176, 216) : clamp(height * 0.24, 130, 214);
    const floor = height - desk - belt;
    const room = { w: line - (phone ? 10 : 90), h: Math.max(120, floor - top) };
    const shape: Shape = room.h / room.w > 0.94 ? STANDING : LYING;
    const unit = Math.min(room.w / shape.w, room.h / shape.h, 2.1);
    const bag = shape.w * unit;
    const rest = line / 2;
    return {
        width, height, phone, compact, short, line, desk, belt, floor, shape, unit, bag, rest,
        /** From one bag to the next. While one is read, the next one stands just outside. */
        pitch: Math.round(line - rest + bag / 2 + (phone ? 12 : 26)),
    };
}
export type Size = ReturnType<typeof measure>;

/** Belt position, in bags: at n, bag n lies fully read in the window. The first one starts part way in. */
const startOf = ({ line, bag, rest, pitch }: Size) => -(line - bag * 0.47 + bag / 2 - rest) / pitch;
/** How much of bag n is past the line, in its own units */
export const passedAt = (pos: number, n: number, { line, bag, rest, pitch, unit }: Size) => (line - (rest + (n - pos) * pitch - bag / 2)) / unit;
/** The bag whose number shows: the last one that has reached the line */
export const bagAt = (pos: number, last: number, size: Size) => {
    let n = clamp(Math.ceil(pos), 0, last);
    while (n > 0 && passedAt(pos, n, size) < size.shape.inside.left * 0.5) n--;
    return n;
};

export interface Load { base: number; chance: number; packed: readonly Placed[] }
const logistic = (margin: number) => 1 / (1 + Math.exp(-margin));

/** The model's sum so far. A thing counts by as much of it as has passed, so a slow hand sees it push. */
export function chanceSoFar({ base, chance, packed }: Load, passed: number) {
    let margin = Math.log(base / (1 - base));
    let whole = true;
    for (const { factor, x, w } of packed) {
        const part = clamp((passed - (x - w / 2)) / w, 0, 1);
        if (part < 1) whole = false;
        margin += factor.value * part;
    }
    return whole ? chance : logistic(margin);
}

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

interface BeltOptions {
    last: number;
    /** Where the belt stood before a reload */
    from?: number;
    loadOf: (n: number) => Load | undefined;
    onRest: (pos: number) => void;
}

/** The belt as a thing with weight. A hand moves it one to one. Let go gently and it stays, throw it and it rolls on to the next bag. */
export function useBelt({ last, from, loadOf, onRest }: BeltOptions) {
    const stageRef = useRef<HTMLDivElement>(null);
    const [size, setSize] = useState(() => measure(1440, 850));
    const sizeRef = useRef(size);
    const [index, setIndex] = useState(() => clamp(Math.round(from ?? 0), 0, last));
    const [current, setCurrent] = useState(index);
    const [read, setRead] = useState(false);
    const [touched, setTouched] = useState(from !== undefined);
    const b = useRef({ pos: from ?? -1, speed: 0, target: undefined as number | undefined, held: false, frame: 0, time: 0, shown: -1, glow: 0, swing: 0, spin: 0, before: 0, ready: false });
    const fresh = useRef({ loadOf, onRest });
    fresh.current = { loadOf, onRest };

    const paint = useCallback(() => {
        const stage = stageRef.current;
        if (!stage) return;
        const { pos, shown, glow, swing } = b.current;
        const s = sizeRef.current;
        const x = -pos * s.pitch;
        stage.querySelectorAll<HTMLElement>('[data-row]').forEach((el) => { el.style.transform = `translate3d(${x}px,0,0)`; });
        stage.querySelectorAll<HTMLElement>('[data-swing]').forEach((el) => { el.style.transform = `rotate(${swing.toFixed(2)}deg)`; });
        const roll = stage.querySelector<HTMLElement>('[data-roll]');
        if (roll) roll.style.transform = `translate3d(${(x % 90) - 90}px,0,0)`;
        const whole = Math.round(shown * 100);
        const text = shown < 0 ? '' : whole >= 100 ? '>99' : whole <= 0 ? '<1' : String(whole);
        stage.querySelectorAll<HTMLElement>('[data-number]').forEach((el) => { if (el.textContent !== text) el.textContent = text; });
        const up = stage.querySelector<HTMLElement>('[data-beam=up]');
        const down = stage.querySelector<HTMLElement>('[data-beam=down]');
        if (up) up.style.opacity = clamp(glow, 0, 1).toFixed(2);
        if (down) down.style.opacity = clamp(-glow, 0, 1).toFixed(2);
    }, []);

    const run = useCallback(() => {
        const now = b.current;
        if (now.frame) return;
        now.time = 0;
        const tick = (time: number) => {
            const s = sizeRef.current;
            const dt = now.time ? clamp((time - now.time) / 1000, 0.001, 0.034) : 0.016;
            now.time = time;
            if (now.held) {
                now.speed *= 0.84;
            } else if (now.target !== undefined) {
                // A heavy case on a motor: quick to start, soft to stop
                now.speed += ((now.target - now.pos) * 52 - now.speed * 14) * dt;
                now.pos += now.speed * dt;
                if (Math.abs(now.target - now.pos) < 0.0008 && Math.abs(now.speed) < 0.01) {
                    now.pos = now.target;
                    now.speed = 0;
                    now.target = undefined;
                }
            } else {
                now.pos += now.speed * dt;
                now.speed *= Math.exp(-dt * 5);
                if (Math.abs(now.speed) < 0.012) now.speed = 0;
            }

            // The tag is a pendulum on the case
            const moved = (now.pos - now.before) / dt;
            now.before = now.pos;
            now.spin += (-now.swing * 90 - now.spin * 5 + clamp(moved, -4, 4) * 260) * dt;
            now.swing = clamp(now.swing + now.spin * dt, -38, 38);

            const n = bagAt(now.pos, last, s);
            const load = fresh.current.loadOf(n);
            const passed = passedAt(now.pos, n, s);
            let settled = true;
            if (load) {
                const wanted = chanceSoFar(load, passed);
                const old = now.shown < 0 ? wanted : now.shown;
                now.shown = old + (wanted - old) * (1 - Math.exp(-dt * 20));
                const change = (now.shown - old) / dt;
                now.glow += (clamp(change * 3, -1, 1) - now.glow) * (1 - Math.exp(-dt * 12));
                if (Math.abs(wanted - now.shown) < 0.0004) now.shown = wanted;
                else settled = false;
                if (Math.abs(now.glow) < 0.01) now.glow = 0;
                else settled = false;
            }
            const done = passed >= s.shape.inside.right;
            setCurrent(n);
            setRead(done && !!load);
            setIndex(clamp(Math.round(now.pos), 0, last));
            paint();
            const still = !now.held && now.target === undefined && now.speed === 0 && settled && Math.abs(now.swing) < 0.05 && Math.abs(now.spin) < 0.5;
            now.frame = still ? 0 : requestAnimationFrame(tick);
            if (still) fresh.current.onRest(now.pos);
        };
        now.frame = requestAnimationFrame(tick);
    }, [last, paint]);

    /** Let the belt carry bag n to where it is fully read */
    const goTo = useCallback((n: number) => {
        const now = b.current;
        const target = clamp(n, 0, last);
        setTouched(true);
        now.held = false;
        if (reducedMotion()) {
            now.pos = now.before = target;
            now.speed = 0;
            now.target = undefined;
        } else {
            // A long way: skip the cases in between
            if (Math.abs(target - now.pos) > 3) now.pos = now.before = target - 2.4 * Math.sign(target - now.pos);
            now.target = target;
        }
        run();
    }, [last, run]);
    /** Counted from where the belt is going, so quick presses all count */
    const step = useCallback((by: number) => {
        const { pos, target } = b.current;
        const from = target ?? pos;
        const s = sizeRef.current;
        const n = bagAt(from, last, s);
        // Forward, the bag on its way in comes first. One that has shown everything counts as read.
        const shown = passedAt(from, n, s) >= s.shape.inside.right;
        goTo(by > 0 ? (shown ? n : n - 1) + by : Math.ceil(from - 0.1) + by);
    }, [goTo, last]);
    /** A little by hand, for the keyboard */
    const nudge = useCallback((by: number) => {
        const now = b.current;
        setTouched(true);
        const wanted = clamp((now.target ?? now.pos) + by, -1, last);
        now.target = Math.abs(wanted - Math.round(wanted)) < 0.039 ? Math.round(wanted) : wanted;
        if (reducedMotion()) { now.pos = now.target; now.target = undefined; }
        run();
    }, [last, run]);
    const restart = useCallback(() => {
        const now = b.current;
        const start = startOf(sizeRef.current);
        setTouched(false);
        if (Math.abs(now.pos - start) > 2) now.pos = now.before = 1;
        now.target = start;
        if (reducedMotion()) { now.pos = now.before = start; now.target = undefined; }
        run();
    }, [run]);

    useLayoutEffect(() => {
        const stage = stageRef.current;
        if (!stage) return;
        const fit = () => {
            const width = stage.clientWidth;
            const height = stage.clientHeight;
            if (width && height && (width !== sizeRef.current.width || height !== sizeRef.current.height)) {
                sizeRef.current = measure(width, height);
                setSize(sizeRef.current);
            }
            const now = b.current;
            if (!now.ready) {
                now.ready = true;
                if (from === undefined) {
                    // The first case rolls in once, up to the line
                    const start = startOf(sizeRef.current);
                    now.pos = reducedMotion() ? start : start - 0.42;
                    now.target = start;
                }
                now.before = now.pos;
            }
            run();
        };
        fit();
        const observer = new ResizeObserver(fit);
        observer.observe(stage);
        const now = b.current;
        return () => {
            observer.disconnect();
            cancelAnimationFrame(now.frame);
            now.frame = 0;
        };
    }, [from, run]);
    // Rows are new after a render, and so may be the numbers behind them
    useLayoutEffect(paint);

    const where = useCallback(() => b.current.pos, []);

    const drag = useRef<{ id: number; x: number; pos: number; at: number; time: number; moved: boolean; going?: number }>();
    const release = (e: React.PointerEvent) => {
        const d = drag.current;
        if (!d || e.pointerId !== d.id) return;
        drag.current = undefined;
        if (d.moved && e.currentTarget.hasPointerCapture?.(d.id)) e.currentTarget.releasePointerCapture(d.id);
        const now = b.current;
        const caught = now.held;
        now.held = false;
        if (!d.moved) {
            // The finger was scrolling the page after all, so the belt goes on. Otherwise it was a hand that stopped it.
            if (caught && e.type === 'pointercancel') now.target = d.going;
            if (caught) run();
            return;
        }
        // A hand that stopped before letting go is not throwing
        if (e.timeStamp - d.time > 90) now.speed = 0;
        const speed = clamp(now.speed, -9, 9);
        const thrown = Math.abs(speed) > 0.75;
        const landing = now.pos + speed * 0.13;
        const near = Math.round(landing);
        // A throw brings the next bag and never skips one, however hard it was
        const way = Math.sign(speed);
        const from = Math.round(d.pos);
        // From a bag that has shown everything that is the one after it, from half way the one on its way in
        const atLeast = Math.abs(d.pos - from) < 0.13 ? from + way : way > 0 ? Math.ceil(d.pos) : Math.floor(d.pos);
        if (thrown) now.target = way > 0 ? Math.max(atLeast, Math.ceil(now.pos - 0.3)) : Math.min(atLeast, Math.floor(now.pos + 0.3));
        else if (Math.abs(landing - near) < 0.07) now.target = near;
        if (now.target !== undefined) now.target = clamp(now.target, 0, last);
        else if (now.pos > last) now.target = last;
        run();
    };
    const hand = {
        onPointerDown: (e: React.PointerEvent) => {
            if (e.button !== 0 || drag.current || (e.target as Element).closest('[data-still]')) return;
            const now = b.current;
            drag.current = { id: e.pointerId, x: e.clientX, pos: now.pos, at: e.clientX, time: e.timeStamp, moved: false, going: now.target };
            // A hand on a moving belt stops it
            if (Math.abs(now.speed) > 0.05) {
                now.held = true;
                now.target = undefined;
            }
        },
        onPointerMove: (e: React.PointerEvent) => {
            const d = drag.current;
            if (!d || e.pointerId !== d.id) return;
            // The button was let go where the page could not hear it
            if (e.pointerType === 'mouse' && e.buttons === 0) return release(e);
            const now = b.current;
            if (!d.moved) {
                if (Math.abs(e.clientX - d.x) < 5) return;
                d.moved = true;
                // Captured only now, so a plain click still reaches the thing under it
                e.currentTarget.setPointerCapture(e.pointerId);
                now.held = true;
                now.target = undefined;
                setTouched(true);
            }
            const { pitch } = sizeRef.current;
            const dt = Math.max(4, e.timeStamp - d.time) / 1000;
            now.speed = now.speed * 0.45 + ((d.at - e.clientX) / pitch / dt) * 0.55;
            d.at = e.clientX;
            d.time = e.timeStamp;
            const wanted = d.pos + (d.x - e.clientX) / pitch;
            // Past either end the belt gives a little and pulls back
            now.pos = wanted < -1 ? -1 + (wanted + 1) * 0.25 : wanted > last ? last + (wanted - last) * 0.25 : wanted;
            run();
        },
        onPointerUp: release,
        onPointerCancel: release,
        /** The click that ends a drag is not a click on anything */
        onClickCapture: (e: React.MouseEvent) => {
            if (Math.abs(b.current.speed) > 0.3 && !(e.target as Element).closest('[data-still]')) e.stopPropagation();
        },
    };

    return { stageRef, size, index, current, read, touched, hand, goTo, step, nudge, restart, wake: run, where };
}
