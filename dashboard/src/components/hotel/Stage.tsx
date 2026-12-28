import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { Film } from './film';
import { loadNights, MOST, ROOMS, type Nights } from './night';
import { Painter, type Eye, type Rect } from './painter';

export interface Opened { index: number; from: Rect; film: Film }
interface StageProps {
    /** The booking that is open, as "night-place" */
    booking?: string;
    onOpen: (id: string) => void;
    onClose: () => void;
    onNights: (nights: Nights) => void;
    /** Where the open booking is on the screen */
    children?: (opened: Opened) => React.ReactNode;
}

/** The hotel. It plays by itself, and anybody can take the roof, a window or the model at any moment. */
export const Stage: React.FC<StageProps> = ({ booking, onOpen, onClose, onNights, children }) => {
    const still = useReducedMotion();
    const canvas = useRef<HTMLCanvasElement>(null);
    const stage = useRef<HTMLElement>(null);
    const roof = useRef<HTMLDivElement>(null);
    const [, draw] = useState(0);
    const film = useRef<Film>();
    film.current ??= new Film(() => draw((n) => n + 1));
    const f = film.current;
    const painter = useRef<Painter>();
    const eye = useRef<Eye>({ hover: -1, focus: -1, open: -1 });
    const cursor = useRef(0);
    const pull = useRef<{ y: number; roof: number; moved: boolean }>();
    const [said, setSaid] = useState('');
    const [nights, setNights] = useState<Nights>();

    // The picture, one frame after the other, as long as somebody can see it
    useLayoutEffect(() => {
        const box = stage.current!;
        // Without a canvas the words and the controls still tell it
        let p: Painter | undefined;
        try { p = painter.current = new Painter(canvas.current!); } catch { p = undefined; }
        let frame = 0, last = 0, seen = true;
        const place = () => {
            roof.current!.setAttribute('aria-valuenow', String(f.sold));
            if (!p) return;
            const at = p.grip(f), s = roof.current!.style;
            s.transform = `translate(${at.x}px, ${at.y}px)`;
            s.width = `${at.w}px`; s.height = `${at.h}px`;
        };
        const paint = () => { p?.paint(f, eye.current, !f.still); place(); };
        const tick = (time: number) => {
            frame = requestAnimationFrame(tick);
            const ms = Math.min(50, time - (last || time));
            last = time;
            f.tick(ms);
            paint();
            p?.warm(f);
        };
        const run = () => {
            cancelAnimationFrame(frame);
            last = 0;
            if (seen && !document.hidden && !stepped()) frame = requestAnimationFrame(tick);
        };
        const fit = () => {
            if (!p) return;
            const { wide, text: room, road } = p.layout(box.clientWidth, box.clientHeight, devicePixelRatio);
            box.classList.toggle('wide', wide);
            box.style.setProperty('--room', `${room}px`);
            box.style.setProperty('--road', `${road}px`);
            paint();
        };
        fit();
        if (stepped()) (window as unknown as Record<string, unknown>).hotel = { film: f, painter: p, step: (ms: number) => { f.tick(ms); paint(); p?.warm(f); } };
        // The roof moves, and a browser may still think that the page is to be scrolled where it was
        const handle = roof.current!, keep = (e: TouchEvent) => e.preventDefault();
        handle.addEventListener('touchstart', keep, { passive: false });
        const size = new ResizeObserver(fit);
        size.observe(box);
        const view = new IntersectionObserver(([e]) => { seen = e.intersectionRatio > 0.1; run(); }, { threshold: 0.1 });
        view.observe(box);
        document.addEventListener('visibilitychange', run);
        void document.fonts?.ready.then(paint);
        run();
        return () => { cancelAnimationFrame(frame); handle.removeEventListener('touchstart', keep); size.disconnect(); view.disconnect(); document.removeEventListener('visibilitychange', run); };
    }, [f]);

    // Without motion every night stands still at its end
    useEffect(() => {
        f.still = still;
        if (!f.paused) f.start(still ? 1 : 0);
    }, [f, still]);
    useEffect(() => {
        let here = true;
        loadNights().then((all) => { if (here) { f.bring(all.nights); setNights(all); onNights(all); } }).catch(() => { /* The first night goes on without the others */ });
        return () => { here = false; };
    }, [f, onNights]);

    // A booking opens where it is. From an address it opens on its own night.
    const [night, place] = (booking ?? '').split('-').map(Number);
    const ready = booking !== undefined && nights?.nights[night]?.[place] !== undefined;
    useLayoutEffect(() => {
        if (ready && f.index !== night) f.show(night);
        f.paused = ready;
        eye.current.open = ready ? place : -1;
        draw((n) => n + 1);
    }, [f, ready, night, place]);

    const at = (e: React.PointerEvent | React.MouseEvent) => {
        const r = stage.current!.getBoundingClientRect();
        return painter.current?.hit(f, e.clientX - r.left, e.clientY - r.top) ?? -1;
    };
    const open = (i: number) => { if (i >= 0 && f.night[i]) onOpen(`${f.index}-${i}`); };
    const byHand = () => setSaid(f.line);

    const roofKeys = (e: React.KeyboardEvent) => {
        const by = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 10, PageDown: -10, Home: -MOST, End: MOST }[e.key];
        if (!by) return;
        e.preventDefault();
        f.step(by);
    };
    const houseKeys = (e: React.KeyboardEvent) => {
        const by = { ArrowRight: 1, ArrowLeft: -1, ArrowUp: 10, ArrowDown: -10 }[e.key];
        if (by) {
            e.preventDefault();
            cursor.current = eye.current.focus = Math.min(ROOMS - 1, Math.max(0, cursor.current + by));
            const who = inRoom(f, cursor.current);
            setSaid(`Room ${cursor.current + 1}, ${who < 0 ? 'dark' : 'taken'}`);
        } else if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            const who = inRoom(f, cursor.current);
            open(who < 0 ? cursor.current : who);
        }
    };

    const opened: Opened | undefined = ready ? {
        index: place, film: f,
        from: painter.current?.around(f, place) ?? { x: 0, y: 0, w: 1, h: 1 },
    } : undefined;

    return (
        <section className="stage" ref={stage}>
            <canvas ref={canvas} aria-hidden="true" />
            <div
                className="house" tabIndex={0} role="group"
                aria-label="The hotel. Arrow keys go from room to room, Enter opens the booking."
                onClick={(e) => { if (booking) onClose(); else open(at(e)); }}
                onPointerMove={(e) => { const i = e.pointerType === 'mouse' ? at(e) : -1; eye.current.hover = i; e.currentTarget.style.cursor = i < 0 ? '' : 'pointer'; }}
                onPointerLeave={() => { eye.current.hover = -1; }}
                onFocus={(e) => { if (e.currentTarget.matches(':focus-visible')) eye.current.focus = cursor.current; }}
                onBlur={() => { eye.current.focus = -1; }}
                onKeyDown={houseKeys}
            />
            <div className="tale">
                <h1>Why hotels sell more rooms than they have</h1>
                <p className="line">{f.line}</p>
                <div className="hands">
                    <button type="button" aria-pressed={f.model} onClick={() => { if (booking) onClose(); f.choose(!f.model); byHand(); }}>
                        {f.model ? 'Without the model' : 'Let the model choose'}
                    </button>
                    {still && <button type="button" onClick={() => { if (booking) onClose(); f.skip(); byHand(); }}>Another night</button>}
                </div>
            </div>
            <div
                ref={roof} className="roof" tabIndex={0} role="slider" aria-label="Rooms sold" aria-orientation="vertical"
                aria-valuemin={ROOMS} aria-valuemax={MOST} aria-valuenow={f.sold} aria-valuetext={f.line}
                onPointerDown={(e) => { e.preventDefault(); if (booking) onClose(); e.currentTarget.setPointerCapture(e.pointerId); pull.current = { y: e.clientY, roof: f.roof, moved: false }; }}
                onPointerMove={(e) => {
                    const p = pull.current;
                    if (!p || !painter.current) return;
                    if (!p.moved && Math.abs(e.clientY - p.y) < 3) return;
                    p.moved = true;
                    f.pull(p.roof + (p.y - e.clientY) * painter.current.perPixel());
                }}
                onPointerUp={() => { if (pull.current?.moved) { f.letGo(); byHand(); } pull.current = undefined; }}
                onPointerCancel={() => { if (pull.current?.moved) f.letGo(); pull.current = undefined; }}
                onKeyDown={roofKeys}
            />
            <p className="note">Real bookings, put together into invented nights. <a href="#yours">Try your own hotel</a></p>
            <p className="sr-only" aria-live="polite">{said}</p>
            {opened && children?.(opened)}
        </section>
    );
};

/** Who sleeps in this room now, or −1 */
const inRoom = (f: Film, room: number) => f.actors.findIndex((a) => a && a.gone === undefined && a.to.at === 'room' && a.to.room === room);
/** A recorder or a measurement moves the clock itself */
const stepped = () => location.hash === '#step';
