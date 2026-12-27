import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, RotateCcw } from 'lucide-react';
import { bookings, type Booking, type BookingValues } from '../../model';
import { clamp } from '../../utils';
import { BagInside, BagOutside } from './Bag';
import { ObjectIcon } from './objects';
import { Outcome, type Guess } from './Outcome';
import { BAG, packBag, type Placed } from './pack';
import { effect, featureOf, logit, pushes, showChance, showFact, type Reading } from './reading';
import { SideLabels } from './SideLabels';
import { Sum } from './Sum';
import { ThingEditor } from './ThingEditor';
import { ThingStrip } from './ThingStrip';
import { useReadings } from './useReadings';

/**
 * Six bookings were picked by hand: two pairs to compare and the model's worst miss in each direction.
 * A hint about a miss would give the outcome away, so that one is only said after the guess.
 */
const PICKED: Record<number, { hint: string; after?: string }> = {
    69723: { hint: 'Picked example. Of the model’s 14 facts, the next bag differs in one: booked 15 days ahead, not 315.' },
    25334: { hint: 'Picked example. Of the model’s 14 facts, only one differs from the bag before: booked 15 days ahead, not 315.' },
    1149: { hint: 'Picked example. The next bag holds exactly the same things.' },
    1260: { hint: 'Picked example. Exactly the same things as in the bag before.' },
    27468: { hint: 'Picked example.', after: 'Picked as the worst miss where the guest stayed.' },
    4784: { hint: 'Picked example.', after: 'Picked as the worst miss where the guest canceled.' },
};
const SAMPLED = 'From a random sample that mirrors all test bookings.';
const FIRST = [69723, 25334, 1149, 1260, 27468, 4784];
const BELT: readonly Booking[] = [
    ...FIRST.flatMap((line) => bookings.find((b) => b.line === line) ?? []),
    ...bookings.filter((b) => !FIRST.includes(b.line)),
];
const last = BELT.length - 1;
const NOTHING: Placed[] = [];
const NAMED = 4;

/** Sizes in pixels for a scanner window this wide */
function measure(width: number) {
    const narrow = width < 560;
    const unit = narrow ? (width - 8) / BAG.w : clamp((width - 312) / (BAG.w - 40), 0.72, 1);
    return {
        narrow,
        width,
        unit,
        height: Math.round(BAG.h * unit + (narrow ? 10 : 18)),
        /** Free space left and right of the bag */
        side: narrow ? 0 : (width - (BAG.w - 40) * unit) / 2,
        pitch: Math.max(width, width / 2 + (BAG.w / 2) * unit + 50),
    };
}

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const show = (values: BookingValues) => (feature: string) => showFact(feature, values[feature as keyof BookingValues]);
const orderOf = (reading: Reading) => [...reading.factors].sort((a, b) => Math.abs(b.value) - Math.abs(a.value)).map((f) => f.feature);

/**
 * The belt. One row of suitcases is drawn twice, as cases outside the machine and as X-rays inside its window,
 * and both rows move together, so a case turns see-through exactly where the scanner covers it.
 * On a phone the window has no outside. There the X-ray is drawn across the first case instead.
 */
export const Scanner: React.FC = () => {
    const rootRef = useRef<HTMLElement>(null);
    const screenRef = useRef<HTMLDivElement>(null);
    const outsideRef = useRef<HTMLDivElement>(null);
    const insideRef = useRef<HTMLDivElement>(null);
    const plateRef = useRef<HTMLDivElement>(null);
    const beltRef = useRef<HTMLDivElement>(null);

    const [size, setSize] = useState(() => measure(700));
    const [lane, setLane] = useState({ x: 0, y: 0 });
    const waiting = size.narrow ? -0.5 : -(size.width / 2) / size.pitch;

    // Position on the belt, counted in bags. The first case waits half way in.
    const belt = useRef({ pos: waiting, target: waiting, speed: 0, frame: 0, time: 0, held: false });
    const [index, setIndex] = useState(0);
    const [started, setStarted] = useState(false);
    const [settled, setSettled] = useState(false);
    /** A slider is being dragged: things take their new size at once instead of easing towards it */
    const [sliding, setSliding] = useState(false);
    const [hovered, setHovered] = useState<string>();
    const [picked, setPicked] = useState<string>();
    const [changes, setChanges] = useState<Record<string, Partial<BookingValues>>>({});
    const [guesses, setGuesses] = useState<Record<string, Guess>>({});
    const modelSaid = useRef(new Map<string, boolean>());

    const paint = useCallback(() => {
        const { pos } = belt.current;
        const x = -(size.narrow ? Math.max(0, pos) : pos) * size.pitch;
        const nudge = size.narrow && pos < 0 ? (pos / waiting) * 26 : 0;
        const shift = `translate3d(${x + nudge}px,0,0)`;
        if (outsideRef.current) outsideRef.current.style.transform = shift;
        if (insideRef.current) insideRef.current.style.transform = shift;
        if (plateRef.current) plateRef.current.style.clipPath = size.narrow && pos < 0 ? `inset(0 ${(clamp(pos / waiting, 0, 1) * 47).toFixed(2)}% 0 0)` : '';
        if (beltRef.current) beltRef.current.style.transform = `translate3d(${(x % 80) - 80}px,0,0)`;
    }, [size, waiting]);

    const run = useCallback(() => {
        const b = belt.current;
        cancelAnimationFrame(b.frame);
        b.time = performance.now();
        const tick = (now: number) => {
            const dt = clamp((now - b.time) / 1000, 0.001, 0.032);
            b.time = now;
            if (b.held) {
                b.speed *= 0.86;
            } else {
                b.speed += ((b.target - b.pos) * 95 - b.speed * 17.5) * dt;
                b.pos += b.speed * dt;
            }
            const still = !b.held && Math.abs(b.target - b.pos) < 0.0006 && Math.abs(b.speed) < 0.004;
            if (still) b.pos = b.target;
            const near = clamp(Math.round(b.pos), 0, last);
            setIndex(near);
            setSettled(!b.held && Math.abs(near - b.pos) < 0.03);
            paint();
            if (!still) b.frame = requestAnimationFrame(tick);
        };
        b.frame = requestAnimationFrame(tick);
    }, [paint]);

    const travel = useCallback((target: number) => {
        const b = belt.current;
        if (target !== b.target) setPicked(undefined);
        b.target = target;
        setHovered(undefined);
        if (reducedMotion()) {
            b.pos = target;
            b.speed = 0;
            setIndex(Math.max(0, target));
            setSettled(target >= 0);
            paint();
            return;
        }
        // A long way: skip the cases in between
        if (Math.abs(b.target - b.pos) > 3) b.pos = b.target - 3 * Math.sign(b.target - b.pos);
        run();
    }, [paint, run]);

    const goTo = useCallback((next: number) => {
        setStarted(true);
        travel(clamp(next, 0, last));
    }, [travel]);

    const startOver = useCallback(() => {
        setStarted(false);
        setChanges({});
        setGuesses({});
        travel(waiting);
    }, [travel, waiting]);

    useLayoutEffect(() => {
        const root = rootRef.current;
        const screen = screenRef.current;
        if (!root || !screen) return;
        const fit = () => {
            const width = screen.clientWidth;
            if (width === 0) return;
            const outer = root.getBoundingClientRect();
            const inner = screen.getBoundingClientRect();
            setSize((old) => (old.width === width ? old : measure(width)));
            setLane((old) => {
                const next = { x: inner.left - outer.left + width / 2, y: inner.bottom - outer.top };
                return Math.abs(old.x - next.x) + Math.abs(old.y - next.y) < 0.5 ? old : next;
            });
        };
        fit();
        const observer = new ResizeObserver(fit);
        observer.observe(root);
        observer.observe(screen);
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
        if (e.button !== 0 || !(e.target as Element).closest('[data-belt]') || (e.target as Element).closest('button')) return;
        drag.current = { x: e.clientX, pos: belt.current.pos, at: e.clientX, time: e.timeStamp, moved: false };
    };
    const onPointerMove = (e: React.PointerEvent) => {
        const d = drag.current;
        if (!d) return;
        // While the X-ray is still being drawn across the first case on a phone, half the window is the whole way
        const reach = size.narrow && d.pos < 0 ? size.width : size.pitch;
        if (!d.moved) {
            if (Math.abs(e.clientX - d.x) < 6) return;
            d.moved = true;
            d.x = e.clientX;
            e.currentTarget.setPointerCapture(e.pointerId);
            belt.current.held = true;
            setStarted(true);
            setHovered(undefined);
            run();
        }
        const b = belt.current;
        const dt = Math.max(4, e.timeStamp - d.time) / 1000;
        b.speed = b.speed * 0.5 + ((d.at - e.clientX) / reach / dt) * 0.5;
        d.at = e.clientX;
        d.time = e.timeStamp;
        const wanted = d.pos + (d.x - e.clientX) / reach;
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
        goTo(d.pos < 0 ? Math.min(next, 0) : next);
    };
    // The click that ends a drag is not a click on anything
    const onClickCapture = (e: React.MouseEvent) => {
        if ((e.target as Element).closest('[data-belt]') && Math.abs(belt.current.speed) > 0.6) e.stopPropagation();
    };

    const onKeyDown = (e: React.KeyboardEvent) => {
        if (e.target !== e.currentTarget) return;
        const next = {
            ArrowRight: started ? index + 1 : 0, ArrowUp: started ? index + 1 : 0,
            ArrowLeft: index - 1, ArrowDown: index - 1, Home: 0, End: last,
            PageUp: index + 10, PageDown: index - 10,
        }[e.key];
        if (next === undefined) return;
        e.preventDefault();
        goTo(next);
    };

    const firstNear = Math.max(0, index - 1);
    const near = BELT.slice(firstNear, index + 3);
    const booking = BELT[index];
    const change = changes[booking.id];
    const valuesOf = useCallback((b: Booking): BookingValues => ({ ...b.values, ...changes[b.id] }), [changes]);
    const values = valuesOf(booking);
    const changed = (Object.keys(change ?? {}) as (keyof BookingValues)[]).filter((f) => values[f] !== booking.values[f]);

    const { readings, failed, retry } = useReadings(near.map((b) => ({ id: b.id, values: valuesOf(b) })));
    // The order of the first reading, so that a change moves the other things as little as possible
    const orders = useRef(new Map<string, string[]>());
    // Packed once per reading, so moving a slider only touches the one bag it changes
    const packs = useRef(new WeakMap<Reading, Placed[]>());
    const bags = useMemo(() => new Map([...readings].map(([id, reading]) => {
        if (!orders.current.has(id)) orders.current.set(id, orderOf(reading));
        const packed = packs.current.get(reading) ?? packBag(reading.factors, { order: orders.current.get(id) });
        packs.current.set(reading, packed);
        return [id, packed];
    })), [readings]);

    const reading = readings.get(booking.id);
    const packed = bags.get(booking.id) ?? [];
    const open = started && settled && !!reading;
    const chosen = picked ?? orders.current.get(booking.id)?.[0] ?? '';
    const chosenFactor = reading?.factors.find((f) => f.feature === chosen);
    const hoveredFactor = reading?.factors.find((f) => f.feature === hovered);
    const push = pushes(reading?.factors ?? []);
    const raising = reading?.factors.filter((f) => f.value >= 0).length ?? 0;
    const score = reading ? showChance(reading.chance) : '';

    // What the model said when the guess was made, before any change
    const known = BELT.filter((b) => guesses[b.id] && readings.has(b.id));
    const tally = {
        guesses: known.length,
        you: known.filter((b) => (guesses[b.id] === 'canceled') === b.canceled).length,
        model: known.filter((b) => modelSaid.current.get(b.id) === b.canceled).length,
    };

    const setValue = (feature: string, value: number | string) => {
        setPicked(feature);
        setChanges((old) => ({ ...old, [booking.id]: { ...old[booking.id], [feature]: value } }));
    };
    const place = (i: number) => ({ left: i * size.pitch - (BAG.w * size.unit) / 2, width: BAG.w * size.unit });
    const bagRow = (draw: (b: Booking, i: number) => React.ReactNode) => near.map((b, n) => (
        <div key={b.id} className="on-belt" style={place(firstNear + n)}>{draw(b, firstNear + n)}</div>
    ));

    return (
        <section
            ref={rootRef}
            className={`scanner ${started ? '' : 'waiting'} ${size.narrow ? 'narrow' : ''} ${sliding ? 'sliding' : ''}`}
            aria-label="Baggage scanner"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onClickCapture={onClickCapture}
        >
            {!size.narrow && (
                <div className="lane" data-belt style={{ top: lane.y }}>
                    <div className="belt"><div ref={beltRef} /></div>
                    <div className="row" ref={outsideRef} style={{ left: lane.x }}>
                        {bagRow((b, i) => (
                            <div onClick={() => goTo(i)}>
                                <BagOutside id={b.id} place={BELT.indexOf(b)} hotel={b.hotel} nights={b.values.total_stay_nights} guests={b.values.guests_total} />
                            </div>
                        ))}
                    </div>
                </div>
            )}

            <div className="monitor-head">
                <h2>{booking.id}</h2>
                <p className="hotel">{booking.hotel}</p>
                <p className="hint">{(guesses[booking.id] && PICKED[booking.line]?.after) || PICKED[booking.line]?.hint || SAMPLED}</p>
                <p className="score" aria-live="polite">
                    {open ? <><strong>{score}<small>%</small></strong><span>chance of canceling</span></> : <><strong>?</strong><span>{started && !failed ? 'Reading the bag' : 'chance of canceling'}</span></>}
                </p>
                {changed.length > 0 && <p className="tape">Changed by you</p>}
            </div>

            <div className="tunnel">
                <div className="tunnel-top">
                    <span className="tunnel-name">Real past bookings</span>
                    <span className="keys">
                        <button type="button" onClick={() => goTo(index - 1)} disabled={!started || index === 0} aria-label="Previous bag"><ArrowLeft /></button>
                        <span>{index + 1} of {last + 1}</span>
                        <button type="button" onClick={() => goTo(started ? index + 1 : 0)} disabled={index === last} aria-label="Next bag"><ArrowRight /></button>
                        <button type="button" onClick={startOver} disabled={!started} aria-label="Start over"><RotateCcw /></button>
                    </span>
                </div>
                <div
                    ref={screenRef}
                    className="screen"
                    data-belt
                    role="slider"
                    tabIndex={0}
                    aria-label="Booking in the scanner"
                    aria-valuemin={1}
                    aria-valuemax={last + 1}
                    aria-valuenow={index + 1}
                    aria-valuetext={`${booking.id}, ${open ? `${score}% chance of canceling` : 'not scanned yet'}, ${index + 1} of ${last + 1}`}
                    onKeyDown={onKeyDown}
                    style={{ height: size.height }}
                >
                    {size.narrow && !started && (
                        <div className="row under">
                            {near.slice(0, 1).map((b) => (
                                <div key={b.id} className="on-belt" style={{ ...place(0), transform: 'translateX(26px)' }}>
                                    <BagOutside id={b.id} place={BELT.indexOf(b)} hotel={b.hotel} nights={b.values.total_stay_nights} guests={b.values.guests_total} />
                                </div>
                            ))}
                        </div>
                    )}
                    <div className="plate" ref={plateRef}>
                        <div className="row" ref={insideRef} onClick={started ? undefined : () => goTo(0)}>
                            {bagRow((b) => (
                                <BagInside
                                    id={b.id}
                                    place={BELT.indexOf(b)}
                                    packed={bags.get(b.id) ?? NOTHING}
                                    named={NAMED}
                                    ranked={open && b === booking}
                                    active={open && b === booking ? hovered ?? chosen : undefined}
                                    onActive={open ? setHovered : undefined}
                                    onPick={open ? setPicked : undefined}
                                />
                            ))}
                        </div>
                        {open && !size.narrow && (
                            <SideLabels named={packed.slice(0, NAMED)} show={show(values)} chosen={chosen} side={size.side} onPick={setPicked} />
                        )}
                        {open && hoveredFactor && (
                            <p className="hover-name"><b>{hoveredFactor.featureLabel}</b> {effect(hoveredFactor.value).toLowerCase()}</p>
                        )}
                    </div>
                    {failed && (
                        <div className="screen-note" role="alert">
                            <p>The scanner could not start.</p>
                            <button type="button" onClick={retry}>Try again</button>
                        </div>
                    )}
                </div>

                <div className="tray-table">
                    {open && chosenFactor ? (
                        <>
                            {size.narrow && (
                                <SideLabels named={packed.slice(0, NAMED)} show={show(values)} chosen={chosen} onPick={setPicked} />
                            )}
                            <ThingEditor
                                key={`${booking.id}${chosen}`}
                                factor={chosenFactor}
                                value={values[chosen as keyof BookingValues]}
                                original={booking.values[chosen as keyof BookingValues]}
                                onChange={(value) => setValue(chosen, value)}
                                onSlide={setSliding}
                            />
                            <ThingStrip factors={reading.factors} values={{ ...values }} changed={changed} chosen={chosen} onPick={setPicked} />
                            <p className="tray-note">Change anything. The chance shows what the model would say, not what the guest would have done.</p>
                        </>
                    ) : started ? (
                        <p className="tray-note">{failed ? 'Nothing can be read until the scanner runs.' : 'Reading the bag…'}</p>
                    ) : (
                        <div className="pull">
                            <button type="button" onClick={() => goTo(0)}><ArrowLeft /> Pull the bag through</button>
                            <p>
                                <span className="up"><ObjectIcon feature="lead_time" up size={34} /> raises the risk</span>
                                <span className="down"><ObjectIcon feature="total_of_special_requests" up={false} size={34} /> lowers it</span>
                                <span>Bigger pushes harder.</span>
                            </p>
                        </div>
                    )}
                </div>
            </div>

            <div className="monitor-body">
                {open ? (
                    <>
                        <Sum
                            start={logit(reading.base)}
                            up={push.up}
                            // Its own sum, not the logit of the chance: near 0 and 100% a rounded chance loses its place
                            end={logit(reading.base) + push.up - push.down}
                            texts={[`${showChance(reading.base)}%`, '▲', '▼', `${score}%`]}
                            names={['Start', `${raising} raise`, `${reading.factors.length - raising} lower`, 'Result']}
                        />
                        <Outcome
                            canceled={booking.canceled}
                            chance={reading.chance}
                            changed={changed.length > 0}
                            guess={guesses[booking.id]}
                            tally={tally}
                            onGuess={(guess) => {
                                modelSaid.current.set(booking.id, reading.chance > 0.5);
                                setGuesses((old) => ({ ...old, [booking.id]: guess }));
                            }}
                            onUndo={() => setChanges((old) => ({ ...old, [booking.id]: {} }))}
                        />
                    </>
                ) : (
                    <dl className="desk">
                        {(['lead_time', 'total_stay_nights', 'guests_total', 'adr', 'market_segment_encoded', 'deposit_type_encoded', 'total_of_special_requests', 'previous_cancellations'] as const).map((f) => (
                            <div key={f}><dt>{featureOf(f).label}</dt><dd>{show(values)(f)}</dd></div>
                        ))}
                    </dl>
                )}
            </div>
        </section>
    );
};
