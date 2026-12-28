import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Booking, BookingValues } from '../../model';
import { BagInside, BagOutside, BagTag } from './Bag';
import { applyEdit, changedFacts, type Edit } from './edits';
import { BELT, isPicked, noteOn } from './notes';
import { packBag, swell, type Packing, type Placed, type Shape } from './pack';
import { shortFact, showChance, type Reading } from './reading';
import { Tape } from './Tape';
import { useBelt } from './useBelt';
import { useReadings } from './useReadings';

export type Guess = 'canceled' | 'stayed';
interface Kept {
    pos: number;
    guesses: Record<string, Guess>;
    /** Whether the model was right about a bag that was guessed */
    verdicts: Record<string, boolean>;
    changes: Record<string, Edit>;
}

const last = BELT.length - 1;
const NOTHING: Placed[] = [];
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

/**
 * One belt across the page and one line of light. The same row of suitcases is drawn twice, painted on the right of
 * the line and as an X-ray on the left, and both move together, so a case turns see-through exactly at the line.
 */
export const Scanner: React.FC<{ onRead?: (chance: number | undefined) => void }> = ({ onRead }) => {
    const [before] = useState(kept);
    const [guesses, setGuesses] = useState(before.guesses ?? {});
    const [verdicts, setVerdicts] = useState(before.verdicts ?? {});
    const [changes, setChanges] = useState(before.changes ?? {});
    const [picked, setPicked] = useState<{ id: string; feature: string }>();
    const answerRef = useRef<HTMLDivElement>(null);
    const handleRef = useRef<HTMLDivElement>(null);

    const loads = useRef(new Map<number, { base: number; chance: number; packed: Placed[] }>());
    const memory = useRef({ guesses, verdicts, changes });
    memory.current = { guesses, verdicts, changes };
    const keep = useCallback((pos: number) => {
        try {
            sessionStorage.setItem(KEPT, JSON.stringify({ pos, ...memory.current }));
        } catch { /* Private windows may refuse. The belt then starts over. */ }
    }, []);
    const { stageRef, size, index, current, read, touched, hand, goTo, step, nudge, restart, wake, where } = useBelt({
        last, from: before.pos, loadOf: (n) => loads.current.get(n), onRest: keep,
    });
    const { shape, unit } = size;

    const firstNear = Math.max(0, index - 1);
    const near = BELT.slice(firstNear, index + 3);
    const valuesOf = useCallback((b: Booking): BookingValues => (changes[b.id] ? applyEdit(b.values, changes[b.id]) : b.values), [changes]);
    const isChanged = useCallback((b: Booking) => changedFacts(b.values, valuesOf(b)).length > 0, [valuesOf]);

    const { readings, originals, failed, stuck, retry } = useReadings(near.map((b) => ({ id: b.id, values: valuesOf(b), original: b.values })));
    // Packed once per booking and shape. A change only swells or shrinks what is already in there.
    const packs = useRef(new Map<string, Packing>());
    const swelled = useRef(new WeakMap<Reading, { shape: Shape; things: Placed[] }>());
    const pack = (b: Booking, reading: Reading): Placed[] => {
        const own = originals.get(b.id);
        if (!own) return NOTHING;
        const key = `${b.id} ${shape.w}`;
        const packing = packs.current.get(key) ?? packBag(own.factors, { shape, label: (f) => shortFact(f, b.values) });
        packs.current.set(key, packing);
        if (reading === own) return packing.things;
        const old = swelled.current.get(reading);
        if (old?.shape === shape) return old.things;
        const now = valuesOf(b);
        const things = swell(packing, reading.factors, changedFacts(b.values, now), { shape, label: (f) => shortFact(f, now) });
        swelled.current.set(reading, { shape, things });
        return things;
    };
    // A booking put back shows its own reading at once, not the last one of the changed booking
    const readingOf = (b: Booking) => (isChanged(b) ? readings.get(b.id) : originals.get(b.id));
    loads.current.clear();
    near.forEach((b, i) => {
        const reading = readingOf(b);
        if (reading) loads.current.set(firstNear + i, { base: reading.base, chance: reading.chance, packed: pack(b, reading) });
    });

    const booking = BELT[current];
    const values = valuesOf(booking);
    const reading = readingOf(booking);
    const changed = isChanged(booking);
    const open = read && !!reading;
    const chosen = picked?.id === booking.id ? picked.feature : 'lead_time';
    const guess = guesses[booking.id];
    const score = reading ? showChance(reading.chance) : '';

    // New numbers may be waiting while the belt stands still
    const chance = reading?.chance;
    useEffect(() => wake(), [chance, wake, current]);
    useEffect(() => keep(where()), [guesses, verdicts, changes, keep, where]);
    // Leaving while the belt still moves
    useEffect(() => {
        const leave = () => keep(where());
        window.addEventListener('pagehide', leave);
        return () => { window.removeEventListener('pagehide', leave); leave(); };
    }, [keep, where]);
    useEffect(() => onRead?.(open ? chance : undefined), [open, chance, onRead]);

    // Judged by what the model says about the booking as it was made, whatever is on the screen by now
    const modelSaid = (b: Booking): Guess => ((originals.get(b.id)?.chance ?? 0) > 0.5 ? 'canceled' : 'stayed');
    const outcome = (b: Booking): Guess => (b.canceled ? 'canceled' : 'stayed');
    const tally = useMemo(() => {
        const done = BELT.filter((b) => guesses[b.id]);
        return {
            all: done.length,
            you: done.filter((b) => guesses[b.id] === outcome(b)).length,
            model: done.filter((b) => verdicts[b.id]).length,
        };
    }, [guesses, verdicts]);

    const pick = (feature: string) => setPicked({ id: booking.id, feature });
    const setValue = (value: number | string) => {
        const key = chosen === 'weekend_stay_ratio' ? 'weekendNights' : chosen;
        pick(chosen);
        setChanges((old) => ({ ...old, [booking.id]: { ...old[booking.id], [key]: value } }));
        // Whatever is changed has to be inside the machine to count
        if (!read) goTo(current);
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

    const bagRow = (draw: (b: Booking, i: number) => React.ReactNode, xray: boolean) => near.map((b, i) => {
        const n = firstNear + i;
        return (
            <div key={b.id} className="on-belt" style={{ left: n * size.pitch - size.bag / 2, width: size.bag }}>
                {draw(b, n)}
                {!xray && <div className="tag-hang" style={tagPlace}><div data-swing><BagTag days={b.values.lead_time} /></div></div>}
            </div>
        );
    });
    const tagPlace = { left: (shape.body.x + 58) * unit, top: (shape.body.y + 8) * unit, width: 118 * unit };
    const numberSize = size.phone ? Math.min(104, size.line * 0.37) : Math.min(210, (size.floor - shape.h * unit) * 0.8);
    const bagTop = size.floor - shape.h * unit;
    const number = { bottom: size.floor + size.belt - bagTop + (size.phone ? 4 : 0), fontSize: numberSize };

    return (
        <section
            ref={stageRef}
            className={`stage ${size.phone ? 'phone' : ''} ${size.compact ? 'compact' : ''} ${size.short ? 'short' : ''}`}
            aria-label="Baggage scanner"
            {...hand}
        >
            <div
                ref={handleRef}
                className="handle"
                role="slider"
                tabIndex={0}
                aria-label="Suitcases on the belt"
                aria-valuemin={1}
                aria-valuemax={last + 1}
                aria-valuenow={current + 1}
                aria-valuetext={`${booking.id}, ${open ? `${score}% chance of canceling` : 'part way through'}`}
                onKeyDown={onKeyDown}
            />
            <div className="window" style={{ width: size.line, height: size.floor + size.belt }}>
                <div className="row" data-row style={{ left: size.rest, bottom: size.belt }}>
                    {bagRow((b, i) => {
                        const own = readingOf(b);
                        return (
                            <>
                                <BagInside place={i} shape={shape} packed={own ? pack(b, own) : NOTHING} active={i === current && open ? chosen : undefined} onPick={i === current ? pick : undefined} />
                                {guesses[b.id] && !isChanged(b) && <strong className="stamp" style={{ fontSize: 36 * unit }}>{b.canceled ? 'Canceled' : 'Stayed'}</strong>}
                            </>
                        );
                    }, true)}
                </div>
                <p className="number" style={{ ...number, left: size.line }} aria-hidden="true"><b data-number /><small>%</small></p>
                <p className="number-name" style={{ bottom: number.bottom + numberSize * 0.12, right: numberSize * 1.02 }}>{changed ? 'chance in your what-if' : 'chance of canceling'}</p>
            </div>
            <div className="hall" style={{ left: size.line, height: size.floor + size.belt }}>
                <div className="row" data-row style={{ left: size.rest - size.line, bottom: size.belt }}>
                    {bagRow((b, i) => (
                        <div onClick={() => goTo(i)}>
                            <BagOutside place={i} shape={shape} hotel={b.hotel} nights={b.values.total_stay_nights} guests={b.values.guests_total} />
                        </div>
                    ), false)}
                </div>
                <p className="number" style={{ ...number, left: 0 }} aria-hidden="true"><b data-number /><small>%</small></p>
            </div>
            <div className="rubber" style={{ top: size.floor, height: size.belt }}><i data-roll /></div>
            <div className="beam" style={{ left: size.line, height: size.floor + size.belt }}><i data-beam="up" /><i data-beam="down" /></div>

            <div className="ask">
                <h1>Will they cancel?</h1>
                <p>{touched ? noteOn(booking, { guessed: !!guess, changed: isChanged }) : 'Pull the suitcase through.'}</p>
            </div>

            <div className="desk" data-still style={{ top: size.floor + size.belt, '--line': `${size.line}px` } as React.CSSProperties}>
                {reading && <Tape factors={reading.factors} chosen={chosen} values={values} original={booking.values} onPick={pick} onChange={setValue} />}
                <div className="answer" ref={answerRef} tabIndex={-1} role="group" aria-label="What really happened">
                    {!open ? null : changed ? (
                        <><p>Your what-if. <span>It was {showChance(originals.get(booking.id)?.chance ?? 0)}%.</span></p><button type="button" onClick={() => { setChanges((old) => ({ ...old, [booking.id]: {} })); answerRef.current?.focus({ preventScroll: true }); }}>Put it back</button></>
                    ) : guess ? (
                        <p role="status"><span className="verdict">{verdictOf(guess === outcome(booking), modelSaid(booking) === outcome(booking))}</span> <span>You {tally.you}, model {tally.model} of {tally.all}.</span></p>
                    ) : (
                        <>
                            <p className="guess">Guess:</p>
                            {(['canceled', 'stayed'] as const).map((g) => (
                                <button
                                    key={g}
                                    type="button"
                                    onClick={() => {
                                        setGuesses((old) => ({ ...old, [booking.id]: g }));
                                        setVerdicts((old) => ({ ...old, [booking.id]: modelSaid(booking) === outcome(booking) }));
                                        answerRef.current?.focus({ preventScroll: true });
                                    }}
                                >
                                    {g === 'canceled' ? 'Canceled' : 'Stayed'}
                                </button>
                            ))}
                        </>
                    )}
                </div>
                <div className="turn">
                    <button type="button" onClick={() => step(-1)} aria-disabled={current === 0} aria-label="Previous bag"><svg viewBox="0 0 12 20" aria-hidden="true"><path d="m10 2-8 8 8 8" /></svg></button>
                    <span>{current + 1} of {last + 1}</span>
                    <button type="button" onClick={() => step(1)} aria-disabled={current === last && open} aria-label="Next bag"><svg viewBox="0 0 12 20" aria-hidden="true"><path d="m2 2 8 8-8 8" /></svg></button>
                    <small>{isPicked(booking) ? 'picked example' : 'random draw'}</small>
                    {touched && <button type="button" className="over" onClick={() => { setGuesses({}); setChanges({}); setVerdicts({}); setPicked(undefined); restart(); handleRef.current?.focus({ preventScroll: true }); }}>Start over</button>}
                </div>
            </div>
            <p className="sr-only" aria-live="polite">{open ? `${booking.id}: ${score}% chance of canceling` : ''}</p>
            {failed && (
                <div className="stuck" role="alert" data-still>
                    <p>{stuck ? 'Still no luck. A fresh copy of the page may help.' : 'The scanner could not start.'}</p>
                    <button type="button" onClick={stuck ? () => window.location.reload() : retry}>{stuck ? 'Reload the page' : 'Try again'}</button>
                </div>
            )}
        </section>
    );
};

const verdictOf = (you: boolean, model: boolean) => {
    if (you) return model ? 'You both got it.' : 'You got it, the model didn’t.';
    return model ? 'The model got it, you didn’t.' : 'You both missed.';
};

