import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, RotateCcw } from 'lucide-react';
import { useMediaQuery } from '../../hooks/useCustomHooks';
import { bookings, type Booking, type BookingValues } from '../../model';
import { clamp } from '../../utils';
import { BagInside, BagOutside } from './Bag';
import { applyEdit, changedFacts, type Edit } from './edits';
import { ObjectIcon } from './objects';
import { Record as TrackRecord, Verdict, type Guess } from './Outcome';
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
/** Bags that a hint compares with each other */
const PAIRS = [[69723, 25334], [1149, 1260]];
const placeOf = (b: Booking) => Number(b.id.replace(/\D/g, ''));
const BELT: readonly Booking[] = [...bookings].sort((a, b) => placeOf(a) - placeOf(b));
const last = BELT.length - 1;
const NOTHING: Placed[] = [];
const NAMED = 4;
/** Height of the bar at the thumb */
const THUMB = 104;

/** Sizes in pixels for a scanner window this wide, with this much room from its middle to the right edge of the page */
function measure(width: number, room = width) {
    const narrow = width < 560;
    const unit = narrow ? (width - 8) / BAG.w : clamp((width - 312) / (BAG.w - 40), 0.72, 1);
    return {
        narrow,
        width,
        room,
        unit,
        height: Math.round(BAG.h * unit + (narrow ? 10 : 18)),
        /** Free space left and right of the bag */
        side: narrow ? 0 : (width - (BAG.w - 40) * unit) / 2,
        // While one bag is read, the next one waits just out of sight
        pitch: Math.max(width, room + (BAG.w / 2) * unit + 12),
    };
}

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const show = (values: BookingValues) => (feature: string) => showFact(feature, values);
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
    const verdictRef = useRef<HTMLDivElement>(null);
    /** On phones and small tablets the answer and the next bag stay at the thumb */
    const stacked = useMediaQuery('(max-width: 1023px)');

    const [size, setSize] = useState(() => measure(700));
    const [lane, setLane] = useState({ x: 0, y: 0 });
    const waiting = size.narrow ? -0.5 : -(size.width / 2) / size.pitch;

    // Position on the belt, counted in bags. The first case waits half way in.
    const belt = useRef({ pos: waiting, target: waiting, speed: 0, frame: 0, time: 0, held: false });
    /** The bag in the window, and the one the belt is on its way to */
    const [index, setIndex] = useState(0);
    const [aim, setAim] = useState(-1);
    const [started, setStarted] = useState(false);
    const [settled, setSettled] = useState(false);
    /** A slider is being dragged: things take their new size at once instead of easing towards it */
    const [sliding, setSliding] = useState(false);
    const [hovered, setHovered] = useState<string>();
    const [picked, setPicked] = useState<string>();
    const [changes, setChanges] = useState<Record<string, Edit>>({});
    const [guesses, setGuesses] = useState<Record<string, Guess>>({});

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
            setSettled(!b.held && near === b.target && Math.abs(near - b.pos) < 0.03); // not while passing one
            paint();
            if (!still) b.frame = requestAnimationFrame(tick);
        };
        b.frame = requestAnimationFrame(tick);
    }, [paint]);

    const travel = useCallback((target: number) => {
        const b = belt.current;
        if (target !== b.target) setPicked(undefined);
        b.target = target;
        setAim(target < 0 ? -1 : target);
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

    // Counted from where the belt is going, not from the bag that happens to be passing, so quick presses all count
    const move = useCallback((by: number) => {
        const { target } = belt.current;
        goTo(target < 0 ? 0 : target + by);
    }, [goTo]);
    /** The button that was pressed is about to disappear, so hand the keyboard on */
    const focusScreen = () => screenRef.current?.focus({ preventScroll: true });
    const focusVerdict = () => requestAnimationFrame(() => verdictRef.current?.focus({ preventScroll: true }));
    /** On a small screen, bring the bag back into view when it is about to change */
    const showBag = () => {
        const box = screenRef.current?.getBoundingClientRect();
        const covered = stacked ? THUMB : 0;
        if (box && box.height > 0 && (box.top < 60 || box.bottom > window.innerHeight - covered)) {
            rootRef.current?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
        }
    };
    const pull = () => {
        goTo(0);
        focusScreen();
        if (stacked) showBag();
    };

    const startOver = useCallback(() => {
        setStarted(false);
        setChanges({});
        setGuesses({});
        travel(waiting);
        screenRef.current?.focus({ preventScroll: true });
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
            const room = Math.round(outer.right - inner.left - width / 2);
            setSize((old) => (old.width === width && old.room === room ? old : measure(width, room)));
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
        if (e.button !== 0 || !(e.target as Element).closest('[data-belt]')) return;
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
        const by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 10, PageDown: -10 }[e.key];
        if (by === undefined && e.key !== 'Home' && e.key !== 'End') return;
        e.preventDefault();
        if (by) move(by);
        else goTo(e.key === 'Home' ? 0 : last);
    };

    const firstNear = Math.max(0, index - 1);
    const near = BELT.slice(firstNear, index + 3);
    const booking = BELT[index];
    const valuesOf = useCallback((b: Booking): BookingValues => (changes[b.id] ? applyEdit(b.values, changes[b.id]) : b.values), [changes]);
    const isChanged = (b?: Booking) => !!b && changedFacts(b.values, valuesOf(b)).length > 0;
    const values = valuesOf(booking);
    const changed = changedFacts(booking.values, values);
    const untouched = changed.length === 0;

    const { readings, originals, failed, stuck, retry } = useReadings(near.map((b) => ({ id: b.id, values: valuesOf(b), original: b.values })));
    // The order of the first reading, so that a change moves the other things as little as possible
    const orders = useRef(new Map<string, string[]>());
    // Packed once per reading, so moving a slider only touches the one bag it changes
    const packs = useRef(new WeakMap<Reading, Placed[]>());
    const pack = (id: string, reading?: Reading) => {
        if (!reading) return NOTHING;
        if (!orders.current.has(id)) orders.current.set(id, orderOf(originals.get(id) ?? reading));
        const packed = packs.current.get(reading) ?? packBag(reading.factors, { order: orders.current.get(id) });
        packs.current.set(reading, packed);
        return packed;
    };
    // A booking put back shows its own reading at once, not the last one of the changed booking
    const readingOf = (b: Booking) => (isChanged(b) ? readings.get(b.id) : originals.get(b.id));

    const reading = readingOf(booking);
    const packed = pack(booking.id, reading);
    const open = started && settled && !!reading;
    const chosen = picked ?? orders.current.get(booking.id)?.[0] ?? '';
    const chosenFactor = reading?.factors.find((f) => f.feature === chosen);
    const hoveredFactor = reading?.factors.find((f) => f.feature === hovered);
    const push = pushes(reading?.factors ?? []);
    const raising = reading?.factors.filter((f) => f.value >= 0).length ?? 0;
    const score = reading ? showChance(reading.chance) : '';

    // Judged by what the model says about the booking as it was made, whatever is on the screen by now
    const saidCanceled = (b: Booking) => (originals.get(b.id)?.chance ?? 0) > 0.5;
    const guessed = BELT.filter((b) => guesses[b.id]);
    const tally = {
        guesses: guessed.length,
        you: guessed.filter((b) => (guesses[b.id] === 'canceled') === b.canceled).length,
        model: guessed.filter((b) => saidCanceled(b) === b.canceled).length,
    };

    const { hint = SAMPLED, after } = PICKED[booking.line] ?? {};
    const partner = PAIRS.find((pair) => pair.includes(booking.line))?.find((line) => line !== booking.line);
    const note = !untouched
        ? 'You changed this booking. What it says now is only what the model would say.'
        : isChanged(BELT.find((b) => b.line === partner)) ? 'Picked example.' : (guesses[booking.id] && after) || hint;

    const setValue = (feature: string, value: number | string) => {
        setPicked(feature);
        const key = feature === 'weekend_stay_ratio' ? 'weekendNights' : feature;
        setChanges((old) => ({ ...old, [booking.id]: { ...old[booking.id], [key]: value } }));
    };
    const place = (i: number) => ({ left: i * size.pitch - (BAG.w * size.unit) / 2, width: BAG.w * size.unit });
    const bagRow = (draw: (b: Booking, i: number) => React.ReactNode) => near.map((b, n) => (
        <div key={b.id} className="on-belt" style={place(firstNear + n)}>{draw(b, firstNear + n)}</div>
    ));

    const verdict = (open || (stacked && started && !failed)) && (
        <Verdict
            waiting={!open}
            ref={verdictRef}
            canceled={booking.canceled}
            modelSaid={saidCanceled(booking)}
            changed={!untouched}
            guess={guesses[booking.id]}
            onGuess={(guess) => {
                setGuesses((old) => ({ ...old, [booking.id]: guess }));
                focusVerdict();
            }}
            onUndo={() => {
                setChanges((old) => ({ ...old, [booking.id]: {} }));
                focusVerdict();
            }}
            onNext={stacked ? () => { move(1); showBag(); } : undefined}
            hasNext={aim < last}
        />
    );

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
                <p className="hint">{note}</p>
                <p className="score" aria-live="polite">
                    {open ? <><strong>{score}<small>%</small></strong><span>chance of canceling</span></> : <><strong>?</strong><span>{started && !failed ? 'Reading the bag' : 'chance of canceling'}</span></>}
                </p>
                {!untouched && <p className="tape">Changed by you</p>}
            </div>

            <div className="tunnel">
                <div className="tunnel-top">
                    <span className="tunnel-name">Real past bookings</span>
                    <span className="keys">
                        <button type="button" onClick={() => move(-1)} aria-disabled={aim <= 0} aria-label="Previous bag"><ArrowLeft /></button>
                        <span>{index + 1} of {last + 1}</span>
                        <button type="button" onClick={() => (started ? move(1) : pull())} aria-disabled={aim === last} aria-label="Next bag"><ArrowRight /></button>
                        <button type="button" onClick={startOver} aria-disabled={!started} aria-label="Start over"><RotateCcw /></button>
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
                        <div className="row" ref={insideRef} onClick={started ? undefined : pull}>
                            {bagRow((b) => (
                                <BagInside
                                    id={b.id}
                                    place={BELT.indexOf(b)}
                                    packed={pack(b.id, readingOf(b))}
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
                            <p>{stuck ? 'Still no luck. A fresh copy of the page may help.' : 'The scanner could not start.'}</p>
                            <button type="button" onClick={stuck ? () => window.location.reload() : () => { retry(); focusScreen(); }}>{stuck ? 'Reload the page' : 'Try again'}</button>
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
                                values={values}
                                original={booking.values}
                                onChange={(value) => setValue(chosen, value)}
                                onSlide={setSliding}
                            />
                            <ThingStrip factors={reading.factors} values={values} changed={changed} chosen={chosen} onPick={setPicked} />
                            <p className="tray-note">Change anything. The chance shows what the model would say, not what the guest would have done.</p>
                        </>
                    ) : started ? (
                        <p className="tray-note">{failed ? 'Nothing can be read until the scanner runs.' : 'Reading the bag…'}</p>
                    ) : (
                        <div className="pull">
                            {!stacked && <button type="button" onClick={pull}><ArrowLeft /> Pull the bag through</button>}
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
                        <p className="sum-key">
                            Start is what the model says before it looks at anything. <span className="up">▲ Orange</span> pushes the
                            chance up, <span className="down">▼ blue</span> pushes it down.
                        </p>
                        {!stacked && verdict}
                        <TrackRecord chance={reading.chance} tally={tally} />
                    </>
                ) : (
                    <dl className="desk">
                        {(['lead_time', 'total_stay_nights', 'guests_total', 'adr', 'market_segment_encoded', 'deposit_type_encoded', 'total_of_special_requests', 'previous_cancellations'] as const).map((f) => (
                            <div key={f}><dt>{featureOf(f).label}</dt><dd>{show(values)(f)}</dd></div>
                        ))}
                    </dl>
                )}
            </div>

            {started && !stacked && (
                <div className="wall-key" aria-hidden="true">
                    <p className="up"><ObjectIcon feature="lead_time" up size={52} /> <span>Orange pushes the chance up</span></p>
                    <p className="down"><ObjectIcon feature="total_of_special_requests" up={false} size={52} /> <span>Blue pushes it down</span></p>
                    <p>Bigger pushes harder.</p>
                    <p><b>Start{reading ? `, ${showChance(reading.base)}%` : ''}</b> is what the model says before it looks at anything.</p>
                </div>
            )}

            {stacked && (verdict || !started) && (
                <div className="thumb">
                    {started ? verdict : <button type="button" className="thumb-pull" onClick={pull}><ArrowLeft /> Pull the bag through</button>}
                </div>
            )}
        </section>
    );
};
