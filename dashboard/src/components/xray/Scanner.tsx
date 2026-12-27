import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, RotateCcw } from 'lucide-react';
import { BOOKINGS, explain, showValue, type BookingValues } from '../../services/placeholderBookings';
import { clamp } from '../../utils';
import { BagInside, BagOutside } from './Bag';
import { BAG, packBag, resize } from './pack';
import { ObjectIcon } from './objects';
import { ReasonTags, points } from './ReasonTags';
import { ScoreStrip } from './ScoreStrip';
import { ThingEditor } from './ThingEditor';

/** Sizes in pixels for a stage of this width. Short laptop screens get a smaller case, so the button below stays in view. */
function measure(stage: number) {
    const phone = stage < 640;
    const window = phone ? stage - 44 : Math.min(600, stage - 120);
    const unit = phone ? (window - 12) / BAG.w : globalThis.innerHeight < 780 ? 0.9 : 1.04;
    return {
        unit,
        window,
        height: Math.round(BAG.h * unit + (phone ? 10 : 16)),
        pitch: phone ? stage : 640,
        // On a phone the machine fills the screen, so it steps aside to show the case waiting next to it
        aside: phone ? -stage * 0.36 : 0,
    };
}

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Every bag as it was booked. Changes only resize the things, so nothing jumps to another place. */
const BAGS = BOOKINGS.map((booking) => {
    const result = explain(booking.values);
    return { ...booking, ...result, packed: packBag(booking.id, result.factors) };
});
const last = BAGS.length - 1;
const whole = (chance: number) => Math.round(chance * 100);

/**
 * The belt. One row of suitcases is drawn twice, as cases outside the machine and as X-rays inside its window,
 * and both rows move together, so a case turns see-through exactly where the scanner covers it.
 */
export const Scanner: React.FC = () => {
    const stageRef = useRef<HTMLDivElement>(null);
    const rigRef = useRef<HTMLDivElement>(null);
    const outsideRef = useRef<HTMLDivElement>(null);
    const insideRef = useRef<HTMLDivElement>(null);
    const beltRef = useRef<HTMLDivElement>(null);

    const [size, setSize] = useState(() => measure(typeof window === 'undefined' ? 1200 : window.innerWidth));
    const waiting = -(size.window / 2) / size.pitch;

    // Position on the belt, counted in bags. The first case waits half way in.
    const belt = useRef({ pos: waiting, target: waiting, speed: 0, slosh: 0, sloshSpeed: 0, frame: 0, time: 0, held: false });
    const [index, setIndex] = useState(0);
    const [started, setStarted] = useState(false);
    const [settled, setSettled] = useState(false);
    const [active, setActive] = useState<string>();
    /** The thing whose fact can be changed below the machine */
    const [picked, setPicked] = useState<string>();
    const [changes, setChanges] = useState<Record<string, BookingValues>>({});

    const paint = useCallback(() => {
        const { pos, slosh } = belt.current;
        const shift = `translate3d(${-pos * size.pitch}px,0,0)`;
        if (outsideRef.current) outsideRef.current.style.transform = shift;
        if (insideRef.current) {
            insideRef.current.style.transform = shift;
            insideRef.current.style.setProperty('--slosh', `${slosh.toFixed(2)}px`);
        }
        if (beltRef.current) beltRef.current.style.transform = `translate3d(${((-pos * size.pitch) % 80) - 80}px,0,0)`;
        if (rigRef.current) {
            const aside = size.aside * clamp(pos / waiting, 0, 1);
            rigRef.current.style.transform = `translate3d(${aside}px,0,0)`;
            rigRef.current.style.setProperty('--aside', `${aside}px`);
        }
    }, [size, waiting]);

    const run = useCallback(() => {
        const b = belt.current;
        cancelAnimationFrame(b.frame);
        b.time = performance.now();
        const tick = (now: number) => {
            const dt = Math.min(0.032, Math.max(0.001, (now - b.time) / 1000));
            b.time = now;
            if (b.held) {
                b.speed *= 0.86;
            } else {
                b.speed += ((b.target - b.pos) * 95 - b.speed * 17.5) * dt;
                b.pos += b.speed * dt;
            }
            // Things inside lag behind the case and swing back
            const pull = clamp(b.speed * size.pitch * 0.022, -26, 26);
            b.sloshSpeed += ((pull - b.slosh) * 260 - b.sloshSpeed * 13) * dt;
            b.slosh += b.sloshSpeed * dt;

            const near = clamp(Math.round(b.pos), 0, last);
            setIndex(near);
            const still = !b.held && Math.abs(b.target - b.pos) < 0.0006 && Math.abs(b.speed) < 0.004;
            setSettled(!b.held && Math.abs(near - b.pos) < 0.03);
            if (still && Math.abs(b.slosh) < 0.08 && Math.abs(b.sloshSpeed) < 0.5) {
                b.pos = b.target;
                b.slosh = 0;
                paint();
                return;
            }
            paint();
            b.frame = requestAnimationFrame(tick);
        };
        b.frame = requestAnimationFrame(tick);
    }, [paint, size.pitch]);

    const goTo = useCallback((next: number) => {
        const b = belt.current;
        const target = clamp(next, 0, last);
        if (target !== b.target) setPicked(undefined);
        b.target = target;
        setStarted(true);
        setActive(undefined);
        if (reducedMotion()) {
            Object.assign(b, { pos: b.target, speed: 0, slosh: 0, sloshSpeed: 0 });
            setIndex(b.target);
            setSettled(true);
            paint();
            return;
        }
        // A long way: skip the cases in between
        if (Math.abs(b.target - b.pos) > 3) b.pos = b.target - 3 * Math.sign(b.target - b.pos);
        run();
    }, [paint, run]);

    const startOver = useCallback(() => {
        const b = belt.current;
        setStarted(false);
        setSettled(false);
        setActive(undefined);
        setPicked(undefined);
        setChanges({});
        setIndex(0);
        b.target = waiting;
        b.pos = reducedMotion() ? waiting : Math.min(b.pos, 2);
        run();
    }, [run, waiting]);

    useLayoutEffect(() => {
        const stage = stageRef.current;
        if (!stage) return;
        const fit = () => stage.clientWidth > 0 && setSize((old) => {
            const next = measure(stage.clientWidth);
            return next.window === old.window && next.unit === old.unit && next.pitch === old.pitch && next.aside === old.aside ? old : next;
        });
        fit();
        const observer = new ResizeObserver(fit);
        observer.observe(stage);
        return () => observer.disconnect();
    }, []);

    // A new size moves the waiting place
    useLayoutEffect(() => {
        const b = belt.current;
        if (b.target < 0) b.pos = b.target = waiting;
        paint();
    }, [paint, waiting]);

    useEffect(() => {
        const b = belt.current;
        return () => cancelAnimationFrame(b.frame);
    }, []);

    // Dragging. The pointer is only captured once it moves, so a plain click still reaches the thing under it.
    const drag = useRef<{ x: number; pos: number; at: number; time: number; moved: boolean }>();
    const onPointerDown = (e: React.PointerEvent) => {
        if (e.button !== 0) return;
        drag.current = { x: e.clientX, pos: belt.current.pos, at: e.clientX, time: e.timeStamp, moved: false };
    };
    const onPointerMove = (e: React.PointerEvent) => {
        const d = drag.current;
        if (!d) return;
        if (!d.moved) {
            if (Math.abs(e.clientX - d.x) < 6) return;
            d.moved = true;
            d.x = e.clientX;
            e.currentTarget.setPointerCapture(e.pointerId);
            belt.current.held = true;
            setStarted(true);
            setActive(undefined);
            run();
        }
        const b = belt.current;
        const dt = Math.max(4, e.timeStamp - d.time) / 1000;
        b.speed = b.speed * 0.5 + ((d.at - e.clientX) / size.pitch / dt) * 0.5;
        d.at = e.clientX;
        d.time = e.timeStamp;
        const wanted = d.pos + (d.x - e.clientX) / size.pitch;
        // Past either end the belt gives a little and pulls back
        b.pos = wanted < waiting ? waiting + (wanted - waiting) * 0.25 : wanted > last ? last + (wanted - last) * 0.25 : wanted;
    };
    const onPointerUp = () => {
        const d = drag.current;
        drag.current = undefined;
        if (!d?.moved) return;
        const b = belt.current;
        b.held = false;
        b.speed = clamp(b.speed, -14, 14);
        const from = Math.max(0, Math.round(d.pos));
        const travelled = b.pos - Math.max(0, d.pos);
        let next = Math.round(b.pos + b.speed * 0.16);
        // A short, clear pull still brings the next case
        if (next === from && d.pos >= 0 && Math.abs(travelled) > 0.1) next = from + Math.sign(travelled);
        goTo(next);
    };
    // The click that ends a drag is not a click on anything
    const onClickCapture = (e: React.MouseEvent) => {
        if (belt.current.held || Math.abs(belt.current.speed) > 0.6) e.stopPropagation();
    };

    const onKeyDown = (e: React.KeyboardEvent) => {
        const next = {
            ArrowRight: started ? index + 1 : 0, ArrowUp: started ? index + 1 : 0,
            ArrowLeft: index - 1, ArrowDown: index - 1, Home: 0, End: last,
            PageUp: index + 10, PageDown: index - 10,
        }[e.key];
        if (next === undefined) return;
        e.preventDefault();
        goTo(next);
    };

    const firstNear = Math.max(0, index - 2);
    const near = BAGS.slice(firstNear, index + 3);
    const bag = BAGS[index];
    const changed = changes[bag.id];
    const { chance, factors, packed } = useMemo(() => {
        if (!changed) return bag;
        const result = explain({ ...bag.values, ...changed });
        return { ...result, packed: resize(bag.packed, result.factors) };
    }, [bag, changed]);
    const values = { ...bag.values, ...changed };
    const score = whole(chance);
    const shown = active ?? picked ?? bag.packed[0].factor.feature;
    const reason = factors.find((f) => f.feature === shown)!;

    const change = (feature: string, value: number) => {
        setPicked(feature);
        setChanges((old) => ({ ...old, [bag.id]: { ...old[bag.id], [feature]: value } }));
    };
    const insideOf = (b: (typeof BAGS)[number]) => {
        if (b === bag) return packed;
        const other = changes[b.id];
        return other ? resize(b.packed, explain({ ...b.values, ...other }).factors) : b.packed;
    };
    const scoreOf = (b: (typeof BAGS)[number]) => whole(changes[b.id] ? explain({ ...b.values, ...changes[b.id] }).chance : b.chance);

    const place = (i: number) => ({ left: i * size.pitch - (BAG.w * size.unit) / 2, width: BAG.w * size.unit });

    return (
        <section className={started ? 'scanner' : 'scanner waiting'} aria-label="Baggage scanner" ref={stageRef}>
            <div className="rig" ref={rigRef}>
                <div
                    className="stage"
                    role="slider"
                    tabIndex={0}
                    aria-label="Booking in the scanner"
                    aria-valuemin={1}
                    aria-valuemax={last + 1}
                    aria-valuenow={index + 1}
                    aria-valuetext={`${bag.id}, ${score}% chance of canceling, ${index + 1} of ${last + 1}`}
                    onKeyDown={onKeyDown}
                    onPointerDown={onPointerDown}
                    onPointerMove={onPointerMove}
                    onPointerUp={onPointerUp}
                    onPointerCancel={onPointerUp}
                    onClickCapture={onClickCapture}
                    style={{ '--win': `${size.window}px`, '--win-h': `${size.height}px` } as React.CSSProperties}
                >
                    <div className="belt"><div ref={beltRef} /></div>

                    <div className="row outside" ref={outsideRef}>
                        {near.map((b, n) => {
                            const i = firstNear + n;
                            return (
                                <div key={b.id} className="on-belt" style={place(i)} onClick={() => goTo(i)}>
                                    <BagOutside
                                        id={b.id}
                                        hotel={b.hotel}
                                        nights={b.values.total_stay_nights}
                                        guests={b.values.guests_total}
                                        score={i < index ? `${scoreOf(b)}%` : undefined}
                                    />
                                </div>
                            );
                        })}
                    </div>

                    <div className="machine">
                        <div className="machine-top">
                            <p>
                                <strong>{bag.id}</strong>
                                <span>{bag.hotel}, {showValue('lead_time', values.lead_time).toLowerCase()}</span>
                            </p>
                            <p className="machine-score">
                                <strong>{score}<small>%</small></strong>
                                <span>{changed && score !== whole(bag.chance) ? `was ${whole(bag.chance)}% before your change` : 'chance of canceling'}</span>
                            </p>
                        </div>
                        <div className="screen">
                            <div className="row" ref={insideRef} onClick={started ? undefined : () => goTo(0)}>
                                {near.map((b, n) => (
                                    <div key={b.id} className="on-belt" style={place(firstNear + n)}>
                                        <BagInside
                                            id={b.id}
                                            packed={insideOf(b)}
                                            active={b === bag ? active : undefined}
                                            onActive={setActive}
                                            onPick={setPicked}
                                        />
                                    </div>
                                ))}
                            </div>
                            <p className="screen-note">Placeholder numbers</p>
                            {settled && started && (
                                <ReasonTags
                                    packed={packed}
                                    unit={size.unit}
                                    left={size.window / 2 - (BAG.w * size.unit) / 2}
                                    top={size.height - BAG.h * size.unit}
                                    width={size.window}
                                    height={size.height}
                                    active={active}
                                    picked={picked}
                                    named={size.window < 400 ? 2 : 3}
                                />
                            )}
                        </div>
                        <div className="machine-foot">
                            {!started && <p className="foot-key">Orange raises the risk, blue lowers it. Bigger things count more.</p>}
                            <ScoreStrip key={bag.id} base={bag.base} final={chance} factors={started ? factors : undefined} active={active} onActive={setActive} />
                        </div>
                    </div>
                </div>
            </div>

            <div className="console">
                {started ? (
                    <div className="console-reason">
                        <ObjectIcon feature={shown} up={reason.value >= 0} size={40} />
                        <div>
                            <p><b>{reason.featureLabel}</b> {points(reason.value)} · {showValue(shown, values[shown])}</p>
                            <ThingEditor feature={shown} value={values[shown]} onChange={(v) => change(shown, v)} />
                        </div>
                    </div>
                ) : (
                    <p className="console-reason key-wide">
                        <ObjectIcon feature="days_in_waiting_list" up size={34} />
                        <ObjectIcon feature="total_stay_nights" up={false} size={34} />
                        <span>Orange raises the risk, blue lowers it.<br />Bigger things count more.</span>
                    </p>
                )}
                <div className="console-keys">
                    {started ? (
                        <>
                            <button type="button" className="key" onClick={() => goTo(index - 1)} disabled={index === 0} aria-label="Previous bag"><ArrowLeft /></button>
                            <span className="console-count">{index + 1} of {last + 1}</span>
                            <button type="button" className="key main" onClick={() => goTo(index + 1)} disabled={index === last}>Next bag <ArrowRight /></button>
                            <button type="button" className="key" onClick={startOver} aria-label="Start over"><RotateCcw /></button>
                        </>
                    ) : (
                        <button type="button" className="key main" onClick={() => goTo(0)}><ArrowLeft /> Pull the bag through</button>
                    )}
                </div>
                <p className="console-note">
                    {started ? 'Tap anything in the bag, then change it here. ' : ''}These bookings and their numbers are placeholders until the trained model runs here.
                </p>
            </div>
            <ul className="sr-only">
                {factors.map((f) => <li key={f.feature}>{f.featureLabel}: {showValue(f.feature, values[f.feature])}, {points(f.value)} points</li>)}
            </ul>
        </section>
    );
};
