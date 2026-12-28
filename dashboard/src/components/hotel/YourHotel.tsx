import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { clamp } from '../../utils';
import { advise, howOften, LARGEST, SMALLEST } from './advice';
import averages from './data/averages.json';
import { INK, number, room, roof, roofMargin, seedOf, walls, windowIn, type House } from './sprites';

const ROWS = 10;
const LEAST = averages.came;
const MOST = 0.99;

const Arrows: React.FC<{ up?: boolean }> = ({ up }) => (
    <svg viewBox="0 0 18 14" width="18" height="14" aria-hidden="true"><path d={up ? 'M9 0l5 5H4zM9 14l5-5H4z' : 'M1 7l6-5v10zM17 7l-6-5v10z'} fill="currentColor" /></svg>
);

/** The same house, but theirs: pull the wall for more rooms, pull the light up for a fuller house. */
export const YourHotel: React.FC = () => {
    const [table, setTable] = useState<Record<string, number[][]>>({ 100: averages.sameNumber });
    const [rooms, setRooms] = useState(100);
    const [full, setFull] = useState(0.96);
    const [size, setSize] = useState({ W: 0, H: 0 });
    const box = useRef<HTMLDivElement>(null);
    const canvas = useRef<HTMLCanvasElement>(null);
    const held = useRef<'wall' | 'light'>();
    const all = Object.keys(table).length > 1;
    const advice = useMemo(() => advise(table[rooms] ?? averages.sameNumber, table[rooms] ? rooms : 100, full), [table, rooms, full]);

    useEffect(() => {
        let here = true;
        import('./data/houses.json').then((m) => { if (here) setTable(m.default); }).catch(() => { /* A hundred rooms still work */ });
        return () => { here = false; };
    }, []);
    useLayoutEffect(() => {
        const fit = () => setSize({ W: box.current!.clientWidth, H: box.current!.clientHeight });
        fit();
        const watch = new ResizeObserver(fit);
        watch.observe(box.current!);
        return () => watch.disconnect();
    }, []);

    const { W, H } = size;
    const cols = rooms / ROWS;
    const edge = 96;
    const cell = Math.min(54, (W - edge - 62) / (LARGEST / ROWS));
    const roofH = clamp(cell * 1.9, 52, 92), ground = H * 0.13, rowH = (H - ground - roofH - 26) / ROWS;
    const house: House = { w: cols * cell, cols, rows: ROWS, rowH, ground, winW: Math.min(cell * 0.6, rowH * 0.8), winH: rowH * 0.66, wide: cell > 44 };
    const top = H - ground - ROWS * rowH;
    const share = (full - LEAST) / (MOST - LEAST);
    const level = H - ground - ROWS * rowH * (0.08 + 0.92 * share);

    // Drawn again only when something about the house changes
    useLayoutEffect(() => {
        const c = canvas.current!;
        const S = Math.min(devicePixelRatio || 1, 2);
        c.width = W * S; c.height = H * S;
        const g = W ? c.getContext('2d') : null;
        if (!g) return;
        const paint = () => {
            g.setTransform(S, 0, 0, S, 0, 0);
            g.clearRect(0, 0, W, H);
            const m = roofMargin(house.w), wall = walls(house, S, 0, m), lid = roof(house.w, roofH, S, 0);
            g.drawImage(wall, edge - m, top, wall.width / S, wall.height / S);
            for (let i = 0; i < Math.round(advice.full * rooms); i++) {
                const [x, y] = windowIn(house, i), seed = seedOf(`yours-${i}`);
                g.save(); g.translate(edge + x, top + y); room(g, house.winW, house.winH, seed % 6, [seed]); g.restore();
            }
            g.drawImage(lid, edge - m, top - roofH, lid.width / S, lid.height / S);
            number(g, edge + house.w / 2, top - roofH, roofH, advice.sell);
            g.fillStyle = INK; g.fillRect(0, H - 5, W, 5);
            g.strokeStyle = '#fff'; g.lineWidth = 3; g.beginPath(); g.moveTo(edge - 14, level); g.lineTo(edge + house.w, level); g.stroke();
        };
        paint();
        let here = true;
        void document.fonts?.ready.then(() => { if (here) paint(); });
        return () => { here = false; };
        // `house` and the rest follow from these
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [W, H, rooms, advice, level]);

    const wider = (by: number) => { if (all) setRooms((r) => clamp(r + by, SMALLEST, LARGEST)); };
    const fuller = (by: number) => setFull((v) => clamp(v + by, LEAST, MOST));
    const hand = (what: 'wall' | 'light', more: () => void, less: () => void) => ({
        tabIndex: 0, role: 'slider', className: 'pull',
        onPointerDown: (e: React.PointerEvent) => { held.current = what; e.currentTarget.setPointerCapture(e.pointerId); },
        onPointerMove: (e: React.PointerEvent) => {
            if (held.current !== what) return;
            const at = box.current!.getBoundingClientRect();
            if (what === 'wall') { if (all) setRooms(clamp(Math.round((e.clientX - at.left - edge - 14) / cell) * ROWS, SMALLEST, LARGEST)); }
            else setFull(clamp(LEAST + (MOST - LEAST) * ((H - ground - (e.clientY - at.top)) / (ROWS * rowH) - 0.08) / 0.92, LEAST, MOST));
        },
        onPointerUp: () => { held.current = undefined; },
        onPointerCancel: () => { held.current = undefined; },
        onKeyDown: (e: React.KeyboardEvent) => {
            const by = { ArrowUp: more, ArrowRight: more, ArrowDown: less, ArrowLeft: less }[e.key];
            if (by) { e.preventDefault(); by(); }
        },
    });

    return (
        <section className="yours" id="yours" aria-labelledby="yours-title">
            <div className="yours-said">
                <h2 id="yours-title">Your hotel</h2>
                <p className="answer" aria-live="polite">{rooms} rooms, {Math.round(advice.full * 100)}% full on average: sell {advice.sell}.</p>
                <p>{howOften(advice.nights, averages.nights)}</p>
                <p className="small">Always the same number, without the model. Each booking needs one room. Tried on 20,000 nights of bookings like these.</p>
            </div>
            <div className="yours-house" ref={box}>
                <canvas ref={canvas} aria-hidden="true" />
                <div
                    {...hand('wall', () => wider(ROWS), () => wider(-ROWS))} aria-label="Rooms" aria-valuemin={SMALLEST} aria-valuemax={LARGEST} aria-valuenow={rooms}
                    style={{ transform: `translate(${edge + house.w - 32}px, ${H - ground - rowH * 4}px)` }}
                ><span><Arrows /><br />{rooms} rooms</span></div>
                <div
                    {...hand('light', () => fuller(0.01), () => fuller(-0.01))} aria-label="How full" aria-orientation="vertical" aria-valuemin={Math.round(LEAST * 100)} aria-valuemax={Math.round(MOST * 100)}
                    aria-valuenow={Math.round(full * 100)} aria-valuetext={`${Math.round(full * 100)}% full`} style={{ transform: `translate(-6px, ${level - 30}px)` }}
                ><span>{Math.round(full * 100)}% <Arrows up /></span></div>
            </div>
        </section>
    );
};
