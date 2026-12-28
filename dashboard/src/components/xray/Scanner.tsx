import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Booking } from '../../model';
import { after } from './after';
import { Answers, placesOn, Stamped, type Outcome, type Way } from './Answers';
import { BagInside, BagOutside, BagTag } from './Bag';
import { Bar } from './Bar';
import { chanceSoFar, effectOf, factsOf, LIKE_THE_LAST, SUITCASES } from './contents';
import { showChance, START } from './reading';
import { spansOf } from './shape';
import { usePull } from './usePull';
import { useReadings } from './useReadings';

/** What the visitor said, if anything, and whether the computer was right about that one */
interface Guess { said?: Outcome; computer: boolean }
interface Kept { n: number; done: boolean; guesses: Record<string, Guess>; mine: boolean }

const last = SUITCASES.length - 1;
const KEPT = 'searchflow-cases';
/** From the tag to the sentence. The stamp lands half way, one thing after the other. */
const REST = 1100;
/** By itself the page shows the first two, which are there to be compared */
const SHOWN = 1;
const PAUSE = { before: 700, compare: 1500, question: 2200, sentence: 2400, asked: 7000 };
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Where the visitor was before a reload or a visit to another page */
function kept(): Partial<Kept> {
    try {
        const found = JSON.parse(sessionStorage.getItem(KEPT) ?? '{}') as Partial<Kept>;
        if (Number.isInteger(found.n) && SUITCASES[found.n!]) return found;
    } catch { /* Nothing was kept */ }
    // For less motion the first one is finished at once
    return reducedMotion() ? { n: 0, done: true, guesses: { [SUITCASES[0].id]: { computer: true } } } : {};
}

const outcomeOf = (b: Booking): Outcome => (b.canceled ? 'canceled' : 'stayed');
const verdictOf = (you: boolean | undefined, computer: boolean) => {
    if (you === undefined) return `The computer was ${computer ? 'right' : 'wrong'}.`;
    if (you) return computer ? 'You and the computer were right.' : 'You were right. The computer was wrong.';
    return computer ? 'You were wrong. The computer was right.' : 'You and the computer were wrong.';
};

interface ScannerProps {
    /** The real booking that was seen last, or nothing after starting over */
    onRead?: (read: { chance: number } | undefined) => void;
    onAbout?: () => void;
}

/**
 * A suitcase goes through the scanner, a guess, and what really happened. The page shows the first two by itself.
 * A hand, a tag or a key takes over at any point, and nobody has to.
 */
export const Scanner: React.FC<ScannerProps> = ({ onRead, onAbout }) => {
    const [before] = useState(kept);
    const [guesses, setGuesses] = useState(before.guesses ?? {});
    /** The stamp is coming down. What to say about it follows. */
    const [stamping, setStamping] = useState(false);
    /** The answer given just now, and where its tag was let go. Later the stamp is simply there. */
    const [answered, setAnswered] = useState<Way & { id: string; guess?: Outcome }>();
    /** The page goes on by itself, up to this case */
    const [playing, setPlaying] = useState(() => !before.mine && !(before.done && before.guesses?.[SUITCASES[before.n!].id]));
    const [until, setUntil] = useState(Math.max(SHOWN, before.n ?? 0));
    /** The visitor has pulled a case. From then on they wait for the hand. */
    const [mine, setMine] = useState(!!before.mine);
    /** Another date, for one of the cases */
    const [date, setDate] = useState<{ id: string; days: number }>();
    const handleRef = useRef<HTMLDivElement>(null);
    const sayRef = useRef<HTMLParagraphElement>(null);

    // Known before the hook that needs it: nothing is left to do with the case in the scanner
    const [ready, setReady] = useState(false);
    const factsRef = useRef<{ id: string }[]>([]);
    const { sceneRef, size, n, leaving, done, through, beam, hand, glide, halt, finish, push, nudge } = usePull({
        last, ready, playing,
        onHand: (pulls) => {
            setPlaying(false);
            if (pulls) setMine(true);
            else halt();
        }, from: before.n === undefined ? undefined : { n: before.n, done: !!before.done },
        spansIn: (shape) => spansOf(factsRef.current, shape, booked),
    });
    const booking = SUITCASES[n];
    const booked = booking.values.lead_time;
    const daysOf = (b: Booking) => (date?.id === b.id ? date.days : b.values.lead_time);
    const days = daysOf(booking);
    const invented = days !== booked;
    const { readings, failed, stuck, retry } = useReadings([
        // The next one too, so that it is ready when it comes
        ...SUITCASES.slice(n, n + 2).map(({ id, values }) => ({ id, values })),
        ...(invented ? [{ id: `what if ${booking.id}`, values: { ...booking.values, lead_time: days } }] : []),
    ]);
    const readingOf = (b: Booking) => (daysOf(b) !== b.values.lead_time && readings.get(`what if ${b.id}`)) || readings.get(b.id);
    /** What was booked. Another date speaks through the calendar alone. */
    const factsIn = (b: Booking) => {
        const real = readings.get(b.id);
        if (!real) return [];
        const facts = factsOf(real, b.values);
        const other = readingOf(b)!;
        if (other !== real) facts[0] = factsOf(other, { ...b.values, lead_time: daysOf(b) })[0];
        return facts;
    };
    const real = readings.get(booking.id);
    const reading = readingOf(booking);
    const facts = factsIn(booking);
    factsRef.current = facts;

    /** In the scanner, and the computer has answered */
    const seen = done && !!real;
    const guess = seen ? guesses[booking.id] : undefined;
    const told = !!guess && !stamping;
    const truth = outcomeOf(booking);
    useEffect(() => setReady(told), [told]);

    const score = useMemo(() => {
        const all = SUITCASES.filter((b) => guesses[b.id]?.said);
        return { all: all.length, you: all.filter((b) => guesses[b.id].said === outcomeOf(b)).length, computer: all.filter((b) => guesses[b.id].computer).length };
    }, [guesses]);

    useEffect(() => {
        try {
            sessionStorage.setItem(KEPT, JSON.stringify({ n, done, guesses, mine }));
        } catch { /* Private windows may refuse. The page then starts over. */ }
    }, [n, done, guesses, mine]);
    useEffect(() => { if (seen) onRead?.({ chance: real.chance }); }, [seen, real, onRead]);

    const answer = useCallback((guess?: Outcome, from: Way = { x: 0, y: 0 }) => {
        if (!real) return;
        setGuesses((old) => ({ ...old, [booking.id]: { said: guess, computer: (real.chance > 0.5) === booking.canceled } }));
        setAnswered({ id: booking.id, guess, ...from });
        setStamping(true);
        // The tag that was pressed is gone, so hand the keyboard on
        if (guess) sayRef.current?.focus({ preventScroll: true });
    }, [booking, real]);
    useEffect(() => {
        if (!stamping) return;
        return after(REST, () => setStamping(false));
    }, [stamping]);

    // One step after the other, each from what is on the page. So it can stop anywhere and go on from there.
    useEffect(() => {
        if (!playing || !real || stamping || leaving !== undefined) return;
        if (!done) return after(LIKE_THE_LAST[booking.line] ? PAUSE.compare : PAUSE.before, glide);
        if (!guess) return after(until > SHOWN ? PAUSE.asked : PAUSE.question, () => answer());
        if (n >= until) return setPlaying(false);
        return after(PAUSE.sentence, () => push());
    }, [playing, real, booking, stamping, leaving, done, guess, n, until, glide, answer, push]);
    useEffect(() => {
        if (!playing) return;
        const onKey = (e: KeyboardEvent) => {
            // Moving around the page is not taking over, and the button has a mind of its own
            if (['Tab', 'Shift', 'Control', 'Alt', 'Meta'].includes(e.key) || (e.target as Element).closest?.('[data-run]')) return;
            setPlaying(false);
            halt();
        };
        // Before the key does what it is there for
        window.addEventListener('keydown', onKey, true);
        return () => window.removeEventListener('keydown', onKey, true);
    }, [playing, halt]);
    const goOn = useCallback((to?: number) => {
        push(to);
        setPlaying(to !== undefined || !mine);
        setUntil(to === undefined ? n + 1 : SHOWN);
        handleRef.current?.focus({ preventScroll: true });
    }, [push, mine, n]);
    const startOver = () => {
        setGuesses({});
        setMine(false);
        setStamping(false);
        setDate(undefined);
        setAnswered(undefined);
        onRead?.(undefined);
        goOn(0);
        const stage = sceneRef.current?.parentElement;
        if (stage && stage.getBoundingClientRect().top < 0) stage.scrollIntoView({ block: 'start' });
    };

    const onKeyDown = (e: React.KeyboardEvent) => {
        const by = { ArrowRight: 0.1, ArrowUp: 0.1, PageUp: 0.25, End: 1, Enter: 1, ' ': 1, ArrowLeft: -0.1, ArrowDown: -0.1, PageDown: -0.25, Home: -1 }[e.key];
        if (!by) return;
        e.preventDefault();
        setMine(true);
        // A key that is still down from "Next suitcase" does not pull the next one in
        if (by === 1 && e.repeat) return;
        if (by === 1) { if (!done) finish(); } else nudge(by);
    };

    const { shape, unit, bag, belt } = size;
    const places = useMemo(() => placesOn(shape, size), [shape, size]);
    const name = `Suitcase ${n + 1} of ${last + 1}`;
    // One step for each thing that has come through. With the last one it is the computer's guess.
    const chance = showChance(seen ? reading!.chance : real ? chanceSoFar(real, facts, through) : START);
    let about = 'starting chance of canceling';
    if (seen) about = invented ? 'its guess for that date' : 'the computer’s guess';
    else if (through && real) about = 'chance so far';
    const alike = LIKE_THE_LAST[booking.line] ?? '';
    let line = leaving === undefined && !done ? alike : '';
    if (told) line = verdictOf(guess.said && guess.said === truth, guess.computer);
    else if (seen && !guess) line = `${alike} What do you think? Pull a tag.`.trim();
    else if (done && !guess) line = 'One moment.';
    // It was stopped on the way. A hand that has pulled one knows.
    else if (!done && !playing && !mine && through) line = 'Drag the suitcase into the scanner.';
    const points = score.all > 0 && `You ${score.you}, computer ${score.computer}`;

    /** For screen readers, always with the name of the case it is about */
    const weighed = facts.map((f) => `${f.label} ${effectOf(f.value)}`);
    let heard = '';
    if (told && invented) heard = `${name}: ${chance}%, ${about}. ${weighed[0]}.`;
    else if (told) heard = `${name}: they ${truth}. ${line}${points ? ` ${points}.` : ''}`;
    else if (seen && !guess) heard = `${name}: ${weighed.join('. ')}. ${chance}%, ${about}. ${line}`;

    const style = { width: bag, bottom: belt };
    const glow = beam === undefined || !facts[beam] ? '' : facts[beam].value > 0 ? 'up' : 'down';
    // Twice, dark on one side of the beam and light on the other
    const number = <p className="number" style={{ left: size.line, bottom: size.number, fontSize: size.digits }}>{chance}<small>%</small></p>;

    return (
        <>
            <section className={`stage ${size.phone ? 'phone' : ''} ${size.stacked ? 'stacked' : ''} ${size.short ? 'short' : ''}`} aria-label="Suitcase scanner">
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
                        aria-valuetext={`${name}, booked ${booked} days ahead, ${seen ? 'in the scanner' : through ? `part way in, ${through} of ${shape.slots.length} things seen, ${chance}% so far` : 'waiting'}`}
                        onKeyDown={onKeyDown}
                    />
                    <div className="scanner" style={{ width: size.line }}>
                        <div className={`glow ${glow}`}><i /><i /></div>
                        {!playing && <p className="hint" data-hint style={{ right: bag * 0.065, bottom: belt + (shape.h * unit) / 2 }}>Drag the suitcase into the scanner.</p>}
                        {(leaving === undefined ? [n] : [leaving, n]).map((i) => {
                            const b = SUITCASES[i];
                            const current = i === n;
                            const other = daysOf(b) !== b.values.lead_time;
                            return (
                                <div className="case" data-case={i} key={i} style={style}>
                                    <BagInside place={i} shape={shape} facts={factsIn(b)} days={daysOf(b)} invented={other} through={current ? through : undefined} />
                                    {current && seen && !guess && <Answers places={places} onTouch={() => setPlaying(false)} onAnswer={answer} />}
                                    {guesses[b.id] && (!current || seen) && (
                                        <Stamped places={places} truth={outcomeOf(b)} faded={other} now={answered?.id === b.id ? answered : undefined} />
                                    )}
                                </div>
                            );
                        })}
                        {number}
                        <p className="about" style={{ bottom: size.number + size.digits * 0.26, right: size.digits * 1.04 }}>{about}</p>
                    </div>
                    <div className="hall" style={{ left: size.line }} aria-hidden="true">
                        <div className="hall-view" style={{ left: -size.line }}>
                            {[n, n + 1].filter((i) => i <= last).map((i) => (
                                <div className="case" data-case={i} key={i} style={style}>
                                    <BagOutside place={i} shape={shape} />
                                    {i === n && <div className="tag-place" style={{ left: shape.w * unit * 0.2, top: (shape.body.y + 14) * unit, width: 150 * unit }}><BagTag days={booked} /></div>}
                                </div>
                            ))}
                            {number}
                        </div>
                    </div>
                    <div className="rubber" style={{ height: belt }}><i data-roll /></div>
                    <div className="beam" style={{ left: size.line }} />
                    <div className="what">
                        <h1>Will they cancel?</h1>
                        <p>Real hotel bookings. A computer guesses who will cancel.</p>
                    </div>
                </div>

                <div className="desk" style={{ '--line': `${size.line}px` } as React.CSSProperties}>
                    <p className="say" ref={sayRef} tabIndex={-1}>{line}</p>
                    {told && !playing && (
                        <>
                            <Bar booked={booked} days={days} onChange={(to) => setDate({ id: booking.id, days: to })} />
                            <div className="on">
                                {points && <p className="score">{points}</p>}
                                <button type="button" className="next" onClick={() => (n < last ? goOn() : startOver())}>{n < last ? 'Next suitcase' : 'Start over'}</button>
                            </div>
                        </>
                    )}
                    {(playing || (!mine && !told)) && (
                        <button type="button" className="run" data-run onClick={() => { if (playing) halt(); setPlaying(!playing); }}>{playing ? 'Pause' : 'Play'}</button>
                    )}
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
