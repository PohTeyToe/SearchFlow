import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { Film, type Picture } from './film';
import { loadNights, MOST, ROOMS, USUAL, type Nights } from './night';
import { lateness, move, Painter, type Eye, type Rect } from './painter';

export interface Opened { index: number; from: Rect; film: Film }
interface StageProps {
    /** The booking that is open, as "night-place" */
    booking?: string;
    /** How many were sold when it was opened, and what the model was compared with if it sold them */
    sold?: number;
    beside?: number;
    onOpen: (id: string, picture: Picture) => void;
    onClose: () => void;
    onNights: (nights: Nights) => void;
    /** Where the open booking is on the screen */
    children?: (opened: Opened) => React.ReactNode;
}

/** The hotel. It plays by itself, and anybody can take the roof, a window or the model at any moment. */
export const Stage: React.FC<StageProps> = ({ booking, sold, beside, onOpen, onClose, onNights, children }) => {
    const still = useReducedMotion();
    const scene = useRef<HTMLDivElement>(null);
    const stage = useRef<HTMLElement>(null);
    const roof = useRef<HTMLDivElement>(null);
    const hands = useRef<HTMLDivElement>(null);
    const note = useRef<HTMLParagraphElement>(null);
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
        try { p = painter.current = new Painter(scene.current!); } catch { p = undefined; }
        let W = 0, H = 0, laid = '', below = 0, ran = 0;
        const late = lateness();
        let frame = 0, last = 0, seen = true, here = true, shown = -1;
        const place = () => {
            if (shown !== f.shown) roof.current!.setAttribute('aria-valuenow', String(shown = f.shown));
            if (!p) return;
            const { x, y } = p.grip(f);
            move(roof.current!, `translate(${x}px, ${y}px)`);
        };
        const paint = () => { p?.paint(f, eye.current, !f.still); place(); };
        const tick = (time: number) => {
            frame = requestAnimationFrame(tick);
            const ms = Math.min(1000, time - (last || time));
            last = time;
            // The story keeps time, however long a frame takes. Only the roof needs small steps.
            for (let rest = ms; rest > 0; rest -= 34) f.tick(Math.min(34, rest));
            // The first second has all the drawing in it and says nothing about the rest
            if ((ran += ms) > 1000 && late(ms) && p && !p.slow) { p = painter.current = new Painter(scene.current!, true); laid = ''; fit(); }
            paint();
            p?.warm(f);
        };
        const run = () => {
            cancelAnimationFrame(frame);
            last = 0;
            if (seen && !document.hidden && !stepped()) frame = requestAnimationFrame(tick);
        };
        const fit = () => {
            const w0 = box.clientWidth, h0 = box.clientHeight;
            // In another size everybody would be somewhere else on the way. So the night is over at once.
            if (W && (w0 !== W || h0 !== H)) { pull.current = undefined; eye.current.hover = -1; f.settle(); }
            W = w0; H = h0;
            if (!p) return;
            // Below the hotel there is as much room as the buttons and the small print need
            const under = Math.ceil(12 + hands.current!.offsetHeight + 7 + note.current!.offsetHeight + 8);
            // All of it is drawn again only for another place, because that takes a slow device a third of a second.
            // There, letters that arrive late and are a pixel higher are no reason.
            const name = `${W} ${H} ${devicePixelRatio}`;
            if (name === laid && Math.abs(under - below) <= (p.slow ? 2 : 0)) return;
            laid = name; below = under;
            const { wide, low, text: room, road } = p.layout(W, H, devicePixelRatio, under);
            box.toggleAttribute('data-wide', wide);
            box.toggleAttribute('data-low', low);
            box.style.setProperty('--room', `${room}px`);
            box.style.setProperty('--road', `${road}px`);
            const { w, h } = p.grip(f);
            Object.assign(roof.current!.style, { width: `${w}px`, height: `${h}px` });
            // The boat stays clear of the button
            p.shore = (box.querySelector('.hands button')?.getBoundingClientRect().right ?? 0) - box.getBoundingClientRect().left;
            paint();
            // An open booking lies somewhere else now
            draw((n) => n + 1);
        };
        fit();
        if (stepped()) (window as unknown as Record<string, unknown>).hotel = { film: f, painter: p, step: (ms: number) => { f.tick(ms); paint(); p?.warm(f); } };
        // The roof moves, and a browser may still think that the page is to be scrolled where it was
        const handle = roof.current!, keep = (e: TouchEvent) => e.preventDefault();
        handle.addEventListener('touchstart', keep, { passive: false });
        const size = new ResizeObserver(fit);
        for (const el of [box, hands.current!, note.current!]) size.observe(el);
        const view = new IntersectionObserver(([e]) => { seen = e.intersectionRatio > 0.1; run(); }, { threshold: 0.1 });
        view.observe(box);
        document.addEventListener('visibilitychange', run);
        // The number and the grip are written once, so they wait for their letters
        void document.fonts?.load('40px Hotel').then(() => { if (here) { p?.letters(); fit(); paint(); } });
        run();
        return () => { here = false; cancelAnimationFrame(frame); p?.remove(); handle.removeEventListener('touchstart', keep); size.disconnect(); view.disconnect(); document.removeEventListener('visibilitychange', run); };
    }, [f]);

    // Without motion every night stands still at its end
    useEffect(() => {
        f.still = still;
        if (f.paused) f.settle(); else f.start(still ? 1 : 0);
    }, [f, still]);
    useEffect(() => {
        let here = true;
        loadNights().then((all) => { if (here) { f.bring(all.nights); setNights(all); onNights(all); } }).catch(() => { if (here) f.giveUp(); });
        return () => { here = false; };
    }, [f, onNights]);

    // A booking opens where it is. From an address it opens on its own night.
    const [night, place] = (booking ?? '').split('-').map(Number);
    const ready = booking !== undefined && place < MOST && nights?.nights[night]?.[place] !== undefined;
    // What was opened by hand is on stage already, and stays as it is
    const onStage = useRef<string>();
    useLayoutEffect(() => {
        const name = ready ? nameOf(booking!, sold, beside) : undefined;
        // Any other way to a booking puts up the picture it was opened in. Whoever is open was sold a room.
        if (name && name !== onStage.current) f.show({ night, sold: Math.max(place + 1, sold ?? USUAL), beside });
        onStage.current = name;
        f.paused = ready;
        eye.current.open = ready ? place : -1;
        draw((n) => n + 1);
    }, [f, ready, booking, night, place, sold, beside]);

    const at = (e: React.PointerEvent | React.MouseEvent) => {
        const r = stage.current!.getBoundingClientRect();
        return painter.current?.hit(f, e.clientX - r.left, e.clientY - r.top) ?? -1;
    };
    const open = (i: number) => {
        if (i < 0 || !f.night[i]) return;
        const { id } = f.night[i], { moment } = f;
        onStage.current = nameOf(id, moment.sold, moment.beside);
        // The address may take a frame or two, and by then one more would be sold than it says
        f.paused = true;
        onOpen(id, moment);
    };
    // The number is on the sign for whoever sees it
    const spoken = () => (f.line.startsWith(`${f.shown} sold`) ? f.line : `${f.shown} sold. ${f.line}`);
    const byHand = () => setSaid(spoken());

    const roofKeys = (e: React.KeyboardEvent) => {
        const by = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 10, PageDown: -10, Home: -MOST, End: MOST }[e.key];
        if (!by) return;
        e.preventDefault();
        if (booking) onClose();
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

    const opened: Opened | undefined = ready && f.index === night ? {
        index: place, film: f,
        from: painter.current?.around(f, place) ?? { x: 0, y: 0, w: 1, h: 1 },
    } : undefined;

    return (
        <section className={`stage ${still ? 'still' : ''}`} ref={stage}>
            <div className="scene" ref={scene} aria-hidden="true" />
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
                <div className="hands" ref={hands}>
                    <button type="button" aria-pressed={f.model} onClick={() => { if (booking) onClose(); f.choose(!f.model); byHand(); }}>
                        {f.model ? 'Without the model' : 'Let the model guess who cancels'}
                    </button>
                    {still && <button type="button" onClick={() => { if (booking) onClose(); f.skip(); byHand(); }}>Another night</button>}
                </div>
            </div>
            <div
                ref={roof} className="roof" tabIndex={0} role="slider" aria-label="Rooms sold" aria-orientation="vertical"
                aria-valuemin={ROOMS} aria-valuemax={MOST} aria-valuenow={f.shown} aria-valuetext={spoken()}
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
            <p className="note" ref={note}>Each figure is one real booking, for one room. The nights are invented. <a href="#yours">Try your own hotel</a></p>
            <p className="sr-only" aria-live="polite">{said}</p>
            {opened && children?.(opened)}
        </section>
    );
};

const nameOf = (booking: string, sold?: number, beside?: number) => `${booking} ${sold} ${beside}`;
/** Who sleeps in this room now, or −1 */
const inRoom = (f: Film, room: number) => f.actors.findIndex((a) => a && a.gone === undefined && a.to.at === 'room' && a.to.room === room);
/** A recorder or a measurement moves the clock itself */
const stepped = () => location.hash === '#step';
