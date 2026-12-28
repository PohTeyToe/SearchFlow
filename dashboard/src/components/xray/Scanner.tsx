import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Booking } from '../../model';
import { BagInside, BagOutside, BagTag } from './Bag';
import { Bar } from './Bar';
import { chanceSoFar, effectOf, factsOf, LIKE_THE_LAST, namesOf, SUITCASES } from './contents';
import { showChance, START } from './reading';
import { usePull } from './usePull';
import { useReadings } from './useReadings';

type Outcome = 'canceled' | 'stayed';
/** What the visitor said, and whether the computer was right about that one */
interface Guess { said: Outcome; computer: boolean }
interface Kept { n: number; done: boolean; guesses: Record<string, Guess> }

const last = SUITCASES.length - 1;
const KEPT = 'searchflow-cases';
/** After the stamp, before the sentence: one thing after the other */
const REST = 750;

/** Where the visitor was before a reload or a visit to another page */
function kept(): Partial<Kept> {
    try {
        const found = JSON.parse(sessionStorage.getItem(KEPT) ?? '{}') as Partial<Kept>;
        return Number.isInteger(found.n) && SUITCASES[found.n!] ? found : {};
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
    /** The real booking that was seen last, or nothing after starting over */
    onRead?: (read: { chance: number } | undefined) => void;
    onAbout?: () => void;
}

/** Drag a suitcase into the scanner, guess, see. Then the next one, the same three steps. */
export const Scanner: React.FC<ScannerProps> = ({ onRead, onAbout }) => {
    const [before] = useState(kept);
    const [guesses, setGuesses] = useState(before.guesses ?? {});
    /** The stamp came down just now. What to say about it follows. */
    const [stamping, setStamping] = useState(false);
    /** The case that was stamped in front of the visitor. Later its stamp is simply there. */
    const [stamped, setStamped] = useState<string>();
    /** Another date, for one of the cases */
    const [date, setDate] = useState<{ id: string; days: number }>();
    const handleRef = useRef<HTMLDivElement>(null);
    const sayRef = useRef<HTMLParagraphElement>(null);

    // Known before the hook that needs it: nothing is left to do with the case in the scanner
    const [ready, setReady] = useState(false);
    const { sceneRef, size, n, leaving, done, through, hand, finish, push, nudge } = usePull({
        last, ready, from: before.n === undefined ? undefined : { n: before.n, done: !!before.done },
    });
    const booking = SUITCASES[n];
    const booked = booking.values.lead_time;
    const daysOf = (b: Booking) => (date?.id === b.id ? date.days : b.values.lead_time);
    const days = daysOf(booking);
    const invented = days !== booked;
    const { readings, failed, stuck, retry } = useReadings([
        // The next ones too, so that they are ready when they come
        ...SUITCASES.slice(n, n + 3).map(({ id, values }) => ({ id, values })),
        ...(invented ? [{ id: `what if ${booking.id}`, values: { ...booking.values, lead_time: days } }] : []),
    ]);
    const readingOf = (b: Booking) => (daysOf(b) !== b.values.lead_time && readings.get(`what if ${b.id}`)) || readings.get(b.id);
    /** Which four stays as it was booked, what they do is as the model sees it now */
    const factsIn = (b: Booking) => {
        const real = readings.get(b.id);
        return real ? factsOf(namesOf(real.factors), readingOf(b)!, { ...b.values, lead_time: daysOf(b) }) : [];
    };
    const real = readings.get(booking.id);
    const reading = readingOf(booking);
    const facts = factsIn(booking);

    /** In the scanner, and the computer has answered */
    const seen = done && !!real;
    const guess = seen ? guesses[booking.id] : undefined;
    const told = !!guess && !stamping;
    const truth = outcomeOf(booking);
    useEffect(() => setReady(told), [told]);

    const score = useMemo(() => {
        const all = SUITCASES.filter((b) => guesses[b.id]);
        return { all: all.length, you: all.filter((b) => guesses[b.id].said === outcomeOf(b)).length, computer: all.filter((b) => guesses[b.id].computer).length };
    }, [guesses]);

    useEffect(() => {
        try {
            sessionStorage.setItem(KEPT, JSON.stringify({ n, done, guesses }));
        } catch { /* Private windows may refuse. The page then starts over. */ }
    }, [n, done, guesses]);
    useEffect(() => { if (seen) onRead?.({ chance: real.chance }); }, [seen, real, onRead]);

    const answer = (said: Outcome) => {
        if (stamping || !real) return;
        setGuesses((old) => ({ ...old, [booking.id]: { said, computer: (real.chance > 0.5) === booking.canceled } }));
        setStamped(booking.id);
        setStamping(true);
    };
    useEffect(() => {
        if (!stamping) return;
        const timer = setTimeout(() => {
            setStamping(false);
            // The button that was pressed is about to go, so hand the keyboard on
            if (sayRef.current?.parentElement?.contains(document.activeElement)) sayRef.current.focus({ preventScroll: true });
        }, REST);
        return () => clearTimeout(timer);
    }, [stamping]);
    const goOn = useCallback((to?: number) => {
        push(to);
        handleRef.current?.focus({ preventScroll: true });
    }, [push]);
    const startOver = () => {
        setGuesses({});
        setStamping(false);
        setDate(undefined);
        onRead?.(undefined);
        goOn(0);
        const stage = sceneRef.current?.parentElement;
        if (stage && stage.getBoundingClientRect().top < 0) stage.scrollIntoView({ block: 'start' });
    };

    const onKeyDown = (e: React.KeyboardEvent) => {
        const by = { ArrowRight: 0.1, ArrowUp: 0.1, PageUp: 0.25, End: 1, Enter: 1, ' ': 1, ArrowLeft: -0.1, ArrowDown: -0.1, PageDown: -0.25, Home: -1 }[e.key];
        if (!by) return;
        e.preventDefault();
        // A key that is still down from "Next suitcase" does not pull the next one in
        if (by === 1 && e.repeat) return;
        if (by === 1) { if (!done) finish(); } else nudge(by);
    };

    const { shape, unit, bag, belt } = size;
    const name = `Suitcase ${n + 1} of ${last + 1}`;
    // One step for each fact that has come through, and the last one when the case is in
    const chance = showChance(seen ? reading!.chance : real ? chanceSoFar(real.base, facts, through) : START);
    let about = 'starting chance of canceling';
    if (seen) about = invented ? 'the computer’s guess for that date' : 'the computer’s guess';
    else if (through && real) about = 'chance so far';
    let line = 'Drag the suitcase into the scanner.';
    if (told) line = verdictOf(guess.said === truth, guess.computer);
    else if (seen) line = `${LIKE_THE_LAST[booking.line] ?? ''} What do you think?`.trim();
    else if (done) line = 'One moment.';
    const points = score.all > 0 && `You ${score.you}, computer ${score.computer}`;

    /** For screen readers, always with the name of the case it is about */
    const weighed = facts.map((f) => `${f.label} ${effectOf(f.value)}`);
    let heard = '';
    if (told && invented) heard = `${name}: ${chance}%, ${about}. ${weighed.join('. ')}.`;
    else if (told) heard = `${name}: they ${truth}. ${line} ${points}.`;
    else if (seen && !guess) heard = `${name}: ${weighed.join('. ')}. ${chance}%, ${about}. ${line}`;

    const style = { width: bag, bottom: belt };
    const inside = leaving === undefined ? [n] : [leaving, n];

    return (
        <>
            <section className={`stage ${size.phone ? 'phone' : ''}`} aria-label="Suitcase scanner">
                <div className={`scene ${done && !(told && n < last) ? '' : 'ready'}`} ref={sceneRef} {...hand}>
                    <div
                        ref={handleRef}
                        className="handle"
                        role="slider"
                        tabIndex={0}
                        aria-label="Suitcase into the scanner"
                        aria-valuemin={0}
                        aria-valuemax={shape.slots.length}
                        aria-valuenow={through}
                        aria-valuetext={`${name}, booked ${booked} days ahead, ${seen ? 'in the scanner' : through ? `part way in, ${through} of ${shape.slots.length} facts seen, ${chance}% so far` : 'waiting'}`}
                        onKeyDown={onKeyDown}
                    />
                    <div className="scanner" style={{ width: size.line }}>
                        <p className="sign" data-sign style={{ bottom: belt + (shape.h * unit) / 2 }} aria-hidden="true">Scanner</p>
                        {inside.map((i) => (
                            <div className="case" data-case={i} key={i} style={style}>
                                <BagInside place={i} shape={shape} facts={factsIn(SUITCASES[i])} days={daysOf(SUITCASES[i])} through={i === n ? through : undefined} />
                            </div>
                        ))}
                    </div>
                    <div className="hall" style={{ left: size.line }}>
                        <div className="hall-view" style={{ left: -size.line }}>
                            {[n, n + 1].filter((i) => i <= last).map((i) => (
                                <div className="case" data-case={i} key={i} style={style}>
                                    <BagOutside place={i} shape={shape} />
                                    <div className="tag-place" style={{ left: shape.w * unit * (shape.narrow ? 0.17 : 0.5), top: (shape.body.y + 14) * unit, width: (shape.narrow ? 150 : 138) * unit }}><BagTag days={SUITCASES[i].values.lead_time} /></div>
                                </div>
                            ))}
                        </div>
                    </div>
                    <div className="rubber" style={{ height: belt }}><i data-roll /></div>
                    <div className="beam" style={{ left: size.line }} />
                    {inside.filter((i) => guesses[SUITCASES[i].id] && (i !== n || seen)).map((i) => (
                        <div className="case" data-case={i} key={i} style={style} aria-hidden="true">
                            <p
                                className={`outcome ${stamped === SUITCASES[i].id ? 'now' : ''} ${daysOf(SUITCASES[i]) !== SUITCASES[i].values.lead_time ? 'faded' : ''}`}
                                style={{ bottom: (shape.h - shape.body.y - (shape.narrow ? 13 : 12)) * unit, fontSize: Math.min(38 * unit, bag / 8.4) }}
                            >
                                <b>They {outcomeOf(SUITCASES[i])}</b>
                            </p>
                        </div>
                    ))}
                </div>

                <div className="counter">
                    <div className="question">
                        <div className="top"><h1>Will they cancel?</h1>{points && !stamping && <p className="score">{points}</p>}</div>
                        <p className="number">{chance}<small>%</small></p>
                        <p className="about">{about}</p>
                    </div>
                    <div className="act">
                        <p className="say" ref={sayRef} tabIndex={-1}>{line}</p>
                        {seen && !told && (
                            <div className="guess" role="group" aria-label="Your guess">
                                {(['canceled', 'stayed'] as const).map((said) => (
                                    <button key={said} type="button" aria-pressed={guess?.said === said} aria-disabled={stamping} onClick={() => answer(said)}>{said === 'canceled' ? 'Canceled' : 'Stayed'}</button>
                                ))}
                            </div>
                        )}
                        {told && (
                            <>
                                <Bar booked={booked} days={days} onChange={(to) => setDate({ id: booking.id, days: to })} />
                                <button type="button" className="next" onClick={() => (n < last ? goOn() : startOver())}>{n < last ? 'Next suitcase' : 'Start over'}</button>
                            </>
                        )}
                    </div>
                </div>
                {seen && (
                    <ul className="sr-only" aria-label={`What the scanner shows of ${name.toLowerCase()}`}>
                        {facts.map(({ id, label, value }) => <li key={id}>{label}: {effectOf(value)}</li>)}
                    </ul>
                )}
                <p className="sr-only" aria-live="polite" data-heard>{heard}</p>
                {failed && (
                    <div className="stuck" role="alert">
                        <p>{stuck ? 'Still no luck. A fresh copy of the page may help.' : 'The scanner could not start.'}</p>
                        <button type="button" onClick={stuck ? () => window.location.reload() : retry}>{stuck ? 'Reload the page' : 'Try again'}</button>
                    </div>
                )}
            </section>
            <p className="small-print">
                Real past bookings from two hotels in Portugal. Data: Antonio et al., CC BY 4.0. <a href="#about" onClick={onAbout}>About</a>
                {(n > 0 || done) && <button type="button" onClick={startOver}>Start over</button>}
            </p>
        </>
    );
};
