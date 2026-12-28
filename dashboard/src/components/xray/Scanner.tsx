import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Booking } from '../../model';
import { Answers, SAY, Stamped, placesOn, type Outcome } from './Answers';
import { BagInside, BagOutside, BagTag } from './Bag';
import { BELT, LIKE_THE_LAST } from './belt';
import { chanceAfter, contentsOf, lay, type Load } from './contents';
import { Later } from './Later';
import { START, showChance } from './reading';
import { useBelt } from './useBelt';
import { useReadings } from './useReadings';

interface Kept { pos: number; guesses: Record<string, Outcome> }

const last = BELT.length - 1;
const KEPT = 'searchflow-belt';

/** The belt as it was before a reload or a visit to another page */
function kept(): Partial<Kept> {
    try {
        const found = JSON.parse(sessionStorage.getItem(KEPT) ?? '{}') as Partial<Kept>;
        return typeof found.pos === 'number' && found.pos >= -1 && found.pos <= last ? found : {};
    } catch {
        return {};
    }
}

const outcomeOf = (b: Booking): Outcome => (b.canceled ? 'canceled' : 'stayed');
const verdictOf = (you: boolean, computer: boolean) => {
    if (you) return computer ? 'You were right, and so was the computer.' : 'You were right. The computer was wrong.';
    return computer ? 'You were wrong. The computer was right.' : 'You were wrong, and so was the computer.';
};

interface ScannerProps {
    /** The chance of the real booking that was read last, or nothing after starting over */
    onRead?: (chance: number | undefined) => void;
    onAbout?: () => void;
}

/**
 * One belt across the page and one line of light. The same row of suitcases is drawn twice, painted on the right of
 * the line and as an X-ray on the left, and both move together, so a case turns see-through exactly at the line.
 *
 * One thing after the other: pull the case through, guess, see what happened, try another date, next case.
 */
export const Scanner: React.FC<ScannerProps> = ({ onRead, onAbout }) => {
    const [before] = useState(kept);
    const [guesses, setGuesses] = useState(before.guesses ?? {});
    /** The answer given just now, and where the tag was let go */
    const [answered, setAnswered] = useState<{ id: string; guess: Outcome; x: number; y: number }>();
    /** Another date for the case in the window. It lasts until that case leaves. */
    const [whatIf, setWhatIf] = useState<{ id: string; days: number }>();
    const handleRef = useRef<HTMLDivElement>(null);

    const loads = useRef(new Map<number, Load>());
    const memory = useRef(guesses);
    memory.current = guesses;
    const keep = useCallback((pos: number) => {
        try {
            sessionStorage.setItem(KEPT, JSON.stringify({ pos, guesses: memory.current }));
        } catch { /* Private windows may refuse. The belt then starts over. */ }
    }, []);
    const { stageRef, size, index, current, counted, read, touched, hand, goTo, step, nudge, restart, wake, where } = useBelt({
        last, start: START, from: before.pos, loadOf: (n) => loads.current.get(n), onRest: keep,
    });
    const { shape, unit } = size;

    const firstNear = Math.max(0, index - 1);
    const near = BELT.slice(firstNear, index + 3);
    const booking = BELT[current];
    const booked = booking.values.lead_time;
    const days = whatIf?.id === booking.id ? whatIf.days : booked;
    const invented = days !== booked;
    const { readings, failed, stuck, retry } = useReadings([
        ...near.map(({ id, values }) => ({ id, values })),
        ...(invented ? [{ id: `what if ${booking.id}`, values: { ...booking.values, lead_time: days } }] : []),
    ]);

    // Laid out once per reading, so a changed calendar only touches the one case it is in
    const laid = useRef(new WeakMap<object, { shape: typeof shape; load: Load }>());
    const loadOf = (b: Booking): Load | undefined => {
        const real = readings.get(b.id);
        const other = b === booking && invented ? readings.get(`what if ${b.id}`) : undefined;
        const reading = other ?? real;
        if (!real || !reading) return undefined;
        const old = laid.current.get(reading);
        if (old?.shape === shape) return old.load;
        const things = contentsOf(real.factors, b.values);
        // Whoever moves the calendar sees the calendar answer, and the number. All else lies still.
        if (other) things[0] = contentsOf(other.factors, { ...b.values, lead_time: days })[0];
        const load = { base: reading.base, chance: reading.chance, things: lay(things, shape) };
        laid.current.set(reading, { shape, load });
        return load;
    };
    loads.current.clear();
    near.forEach((b, i) => {
        const load = loadOf(b);
        if (load) loads.current.set(firstNear + i, load);
    });

    const load = loads.current.get(current);
    const open = read && !!load;
    const guess = guesses[booking.id];
    const chance = load?.chance;

    // New numbers may be waiting while the belt stands still
    useEffect(() => wake(), [chance, wake, current]);
    useEffect(() => keep(where()), [guesses, keep, where]);
    // Leaving while the belt still moves
    useEffect(() => {
        const leave = () => keep(where());
        window.addEventListener('pagehide', leave);
        return () => { window.removeEventListener('pagehide', leave); leave(); };
    }, [keep, where]);
    // Whoever comes back to a case finds it as it was booked, and stamped
    useEffect(() => {
        const still = <T extends { id: string }>(old?: T) => (open && old?.id === booking.id ? old : undefined);
        setWhatIf(still);
        setAnswered(still);
    }, [open, booking.id]);
    useEffect(() => { if (open && !invented && chance !== undefined) onRead?.(chance); }, [open, invented, chance, onRead]);

    const toBelt = () => handleRef.current?.focus({ preventScroll: true });
    const answer = (given: Outcome, from: { x: number; y: number }) => {
        setGuesses((old) => ({ ...old, [booking.id]: given }));
        setAnswered({ id: booking.id, guess: given, ...from });
        // The tag that was pressed is gone, so hand the keyboard on
        toBelt();
    };
    const next = () => {
        step(1);
        toBelt();
    };
    const startOver = () => {
        setGuesses({});
        onRead?.(undefined);
        restart();
        toBelt();
        const stage = stageRef.current?.parentElement;
        if (stage && stage.getBoundingClientRect().top < 0) stage.scrollIntoView({ block: 'start' });
    };

    const onKeyDown = (e: React.KeyboardEvent) => {
        if (e.target !== e.currentTarget) return;
        const by = { ArrowRight: 0.08, ArrowUp: 0.08, ArrowLeft: -0.08, ArrowDown: -0.08 }[e.key];
        if (by) nudge(by);
        else if (e.key === 'PageUp' || e.key === 'Enter' || e.key === ' ') step(1);
        else if (e.key === 'PageDown') step(-1);
        else if (e.key === 'Home') goTo(0);
        else if (e.key === 'End') goTo(last);
        else return;
        e.preventDefault();
    };

    const places = useMemo(() => placesOn(shape, unit), [shape, unit]);
    const tagPlace = { left: (shape.body.x + 58) * unit, top: (shape.body.y + 8) * unit, width: 118 * unit };
    // Small cases have tags that stand out above the handle
    const number = { bottom: size.height - size.bagTop + Math.max(size.phone ? 4 : 0, 4 - places.top), fontSize: size.digits };
    const digits = <><b data-number><small /><span /></b><small>%</small></>;
    const bagRow = (draw: (b: Booking, i: number) => React.ReactNode) => near.map((b, i) => (
        <div key={b.id} className="on-belt" style={{ left: (firstNear + i) * size.pitch - size.bag / 2, width: size.bag }}>
            {draw(b, firstNear + i)}
            {guesses[b.id] && !(b === booking && invented) && (
                <Stamped places={places} truth={outcomeOf(b)} now={answered?.id === b.id ? answered : undefined} />
            )}
        </div>
    ));

    // The computer is judged by what it said about the booking as it was made
    const computer: Outcome = (readings.get(booking.id)?.chance ?? 0) > 0.5 ? 'canceled' : 'stayed';
    const truth = outcomeOf(booking);
    const verdict = verdictOf(guess === truth, computer === truth);
    const alike = LIKE_THE_LAST[booking.line];
    let line = '';
    if (open) line = guess ? verdict : alike ? `${alike} What do you think?` : 'What do you think? Pull a tag.';

    const about = invented ? 'the computer’s new guess' : open ? 'the computer’s guess' : counted ? 'chance so far' : 'average chance of canceling';
    const soFar = showChance(load ? chanceAfter(load, counted) : START);
    const name = `Suitcase ${current + 1} of ${last + 1}`;
    /** For screen readers, always with the name of the case it is about */
    const heard = !open ? '' : guess && !invented ? `${name}: ${SAY[truth].toLowerCase()}. ${verdict}` : `${name}: ${soFar}%, ${about}. ${guess ? '' : line}`;

    return (
        <>
            <section
                className={`stage ${size.phone ? 'phone' : ''} ${size.stacked ? 'stacked' : ''} ${size.short ? 'short' : ''}`}
                aria-label="Baggage scanner"
                {...hand}
            >
                <div className="scene" ref={stageRef}>
                    <div
                        ref={handleRef}
                        className="handle"
                        role="slider"
                        tabIndex={0}
                        aria-label="Suitcases on the belt"
                        aria-valuemin={1}
                        aria-valuemax={last + 1}
                        aria-valuenow={current + 1}
                        aria-valuetext={`${name}, ${soFar}%, ${about}`}
                        onKeyDown={onKeyDown}
                    />
                    <div className="window" style={{ width: size.line }}>
                        {!touched && <p className="hint" style={{ bottom: size.belt + (shape.h * unit) / 2 }}>Pull the suitcase into the light.</p>}
                        <div className="row" data-row style={{ left: size.rest, bottom: size.belt }}>
                            {bagRow((_, i) => (
                                <>
                                    <BagInside place={i} shape={shape} things={loads.current.get(i)?.things} lit={i < current ? Infinity : i > current ? 0 : counted} />
                                    {i === current && open && !guess && <Answers places={places} onAnswer={answer} />}
                                </>
                            ))}
                        </div>
                        <p className="number" style={{ ...number, left: size.line }} aria-hidden="true">{digits}</p>
                        <p className="number-name" style={{ bottom: number.bottom + size.digits * 0.12, right: size.digits * 1.02 }}>{about}</p>
                    </div>
                    <div className="hall" style={{ left: size.line }}>
                        <div className="row" data-row style={{ left: size.rest - size.line, bottom: size.belt }}>
                            {bagRow((b, i) => (
                                <>
                                    <div onClick={() => goTo(i)}>
                                        <BagOutside place={i} shape={shape} nights={b.values.total_stay_nights} guests={b.values.guests_total} />
                                    </div>
                                    <div className="tag-hang" style={tagPlace}><BagTag days={b.values.lead_time} /></div>
                                </>
                            ))}
                        </div>
                        <p className="number" style={{ ...number, left: 0 }} aria-hidden="true">{digits}</p>
                    </div>
                    <div className="rubber" style={{ height: size.belt }}><i data-roll /></div>
                    <div className="beam" style={{ left: size.line }} />
                    <h1>Will they cancel?</h1>
                </div>

                <div className={`desk ${answered ? 'now' : ''}`} data-still>
                    <p className="say" key={line}>{line}</p>
                    {open && guess && (
                        <>
                            <Later booked={booked} days={days} onChange={(to) => { setAnswered(undefined); setWhatIf({ id: booking.id, days: to }); }} />
                            <button type="button" className="next" onClick={current < last ? next : startOver}>{current < last ? 'Next suitcase' : 'Start over'}</button>
                        </>
                    )}
                </div>
                <p className="sr-only" aria-live="polite" data-heard>{heard}</p>
                {failed && (
                    <div className="stuck" role="alert" data-still>
                        <p>{stuck ? 'Still no luck. A fresh copy of the page may help.' : 'The scanner could not start.'}</p>
                        <button type="button" onClick={stuck ? () => window.location.reload() : retry}>{stuck ? 'Reload the page' : 'Try again'}</button>
                    </div>
                )}
            </section>
            <p className="small-print">
                Real past bookings from two hotels in Portugal. Data: Antonio et al., CC BY 4.0. <a href="#about" onClick={onAbout}>About</a>
                {touched && <button type="button" onClick={startOver}>Start over</button>}
            </p>
        </>
    );
};
