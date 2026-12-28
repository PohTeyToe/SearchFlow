import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Booking } from '../../model';
import { BagInside, BagOutside, BagTag } from './Bag';
import { Bar } from './Bar';
import { factsOf, LIKE_THE_LAST, SUITCASES } from './contents';
import { START, showChance } from './reading';
import { usePull } from './usePull';
import { useReadings } from './useReadings';

type Outcome = 'canceled' | 'stayed';
interface Kept { n: number; done: boolean; guesses: Record<string, Outcome> }

const last = SUITCASES.length - 1;
const KEPT = 'searchflow-suitcase';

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
    /** The chance of the real booking that was seen last, or nothing after starting over */
    onRead?: (chance: number | undefined) => void;
    onAbout?: () => void;
}

/** Pull a suitcase into the scanner, guess, see. Then the next one, the same three steps. */
export const Scanner: React.FC<ScannerProps> = ({ onRead, onAbout }) => {
    const [before] = useState(kept);
    const [guesses, setGuesses] = useState(before.guesses ?? {});
    /** The case that was guessed just now, so its stamp comes down. Later it is simply there. */
    const [justGuessed, setJustGuessed] = useState<string>();
    /** Another date, for the case in the scanner */
    const [date, setDate] = useState<number>();
    const handleRef = useRef<HTMLDivElement>(null);
    const sayRef = useRef<HTMLParagraphElement>(null);

    const { sceneRef, size, n, done, leaving, through, hand, finish, next, nudge } = usePull({ last, from: before.n === undefined ? undefined : { n: before.n, done: !!before.done } });
    const booking = SUITCASES[n];
    const booked = booking.values.lead_time;
    const days = date ?? booked;
    const invented = days !== booked;
    const { readings, failed, stuck, retry } = useReadings([
        // The next one too, so that it is ready when it comes
        ...SUITCASES.slice(n, n + 2).map(({ id, values }) => ({ id, values })),
        ...(invented ? [{ id: `what if ${booking.id}`, values: { ...booking.values, lead_time: days } }] : []),
    ]);
    const real = readings.get(booking.id);
    const reading = (invented && readings.get(`what if ${booking.id}`)) || real;
    const facts = useMemo(() => (real ? factsOf(real.factors, booking.values) : []), [real, booking]);

    /** In the scanner, and the computer has answered */
    const seen = done && !!real;
    const guess = seen ? guesses[booking.id] : undefined;
    const truth = outcomeOf(booking);

    useEffect(() => {
        try {
            sessionStorage.setItem(KEPT, JSON.stringify({ n, done, guesses }));
        } catch { /* Private windows may refuse. The page then starts over. */ }
    }, [n, done, guesses]);
    useEffect(() => { if (seen) onRead?.(real.chance); }, [seen, real, onRead]);

    const answer = (given: Outcome) => {
        setGuesses((old) => ({ ...old, [booking.id]: given }));
        setJustGuessed(booking.id);
        // The button that was pressed is gone, so hand the keyboard on
        sayRef.current?.focus({ preventScroll: true });
    };
    const goOn = useCallback((to?: number) => {
        setDate(undefined);
        next(to);
        handleRef.current?.focus({ preventScroll: true });
    }, [next]);
    const startOver = () => {
        setGuesses({});
        onRead?.(undefined);
        goOn(0);
        const stage = sceneRef.current?.parentElement;
        if (stage && stage.getBoundingClientRect().top < 0) stage.scrollIntoView({ block: 'start' });
    };

    const onKeyDown = (e: React.KeyboardEvent) => {
        const by = { ArrowRight: 0.1, ArrowUp: 0.1, PageUp: 0.25, End: 1, Enter: 1, ' ': 1, ArrowLeft: -0.1, ArrowDown: -0.1, PageDown: -0.25, Home: -1 }[e.key];
        if (!by) return;
        e.preventDefault();
        if (by === 1) { if (!done) finish(); } else nudge(by);
    };

    const { shape, unit, bag, belt } = size;
    const name = `Suitcase ${n + 1} of ${last + 1}`;
    const chance = showChance(seen && reading ? reading.chance : START);
    const about = !seen ? 'starting chance of canceling' : invented ? 'the computer’s guess for that date' : 'the computer’s guess';
    let line = 'Drag the suitcase into the scanner.';
    if (guess) line = verdictOf(guess === truth, (real!.chance > 0.5 ? 'canceled' : 'stayed') === truth);
    else if (seen) line = `${LIKE_THE_LAST[booking.line] ?? ''} What do you think?`.trim();
    else if (done) line = 'One moment.';

    /** For screen readers, always with the name of the case it is about */
    let heard = '';
    if (guess && invented) heard = `${name}: ${chance}%, ${about}.`;
    else if (guess) heard = `${name}: they ${truth}. ${line}`;
    else if (seen) heard = `${name}: ${facts.map((f) => `${f.label}, ${f.up ? 'more' : 'less'} likely to cancel`).join('. ')}. ${chance}%, ${about}. ${line}`;

    const place = { width: bag, bottom: belt };

    return (
        <>
            <section className={`stage ${size.phone ? 'phone' : ''}`} aria-label="Suitcase scanner">
                <div className={`scene ${done ? '' : 'ready'} ${invented ? 'invented' : ''}`} ref={sceneRef} {...hand}>
                    <div
                        ref={handleRef}
                        className="handle"
                        role="slider"
                        tabIndex={0}
                        aria-label="Suitcase into the scanner"
                        aria-valuemin={0}
                        aria-valuemax={shape.slots.length}
                        aria-valuenow={through}
                        aria-valuetext={`${name}, booked ${booked} days ahead, ${seen ? 'in the scanner' : through ? `part way in, ${through} of ${shape.slots.length} facts seen` : 'waiting'}`}
                        onKeyDown={onKeyDown}
                    />
                    <div className="scanner">
                        <p className="sign" data-sign style={{ width: size.line.from, bottom: belt + (shape.h * unit) / 2 }} aria-hidden="true">Scanner</p>
                        <div className="case" data-case style={place}>
                            <BagInside place={n} shape={shape} facts={facts} through={through} />
                        </div>
                    </div>
                    <div className="hall" data-line>
                        <div className="hall-view" data-back>
                            <div className="case" data-case style={place}>
                                <BagOutside place={n} shape={shape} />
                                <div className="tag-place" style={{ left: shape.w * unit * 0.5, top: (shape.body.y + 14) * unit, width: (shape.h > shape.w ? 158 : 138) * unit }}><BagTag days={booked} /></div>
                            </div>
                        </div>
                    </div>
                    <div className="rubber" style={{ height: belt }}><i data-roll /></div>
                    <div className="beam" data-line />
                    {(guess || (leaving && guesses[booking.id])) && (
                        <div className="case" data-case style={place} aria-hidden="true">
                            <p className={`outcome ${justGuessed === booking.id ? 'now' : ''}`} style={{ bottom: (shape.h - shape.body.y - (shape.h > shape.w ? 24 : 12)) * unit, fontSize: Math.min(38 * unit, bag / 8.4) }}><b>They {truth}</b></p>
                        </div>
                    )}
                </div>

                <div className="counter">
                    <div className="question">
                        <h1>Will they cancel?</h1>
                        {/* A new number is there in one move */}
                        <p className={seen ? 'number new' : 'number'} key={seen ? booking.id : 'start'} aria-hidden="true">{chance}<small>%</small></p>
                        <p className="about">{about}</p>
                    </div>
                    <div className="act">
                        <p className="say" ref={sayRef} tabIndex={-1}>{line}</p>
                        {seen && !guess && (
                            <div className="guess" role="group" aria-label="Your guess">
                                <button type="button" onClick={() => answer('canceled')}>Canceled</button>
                                <button type="button" onClick={() => answer('stayed')}>Stayed</button>
                            </div>
                        )}
                        {guess && (
                            <>
                                <Bar booked={booked} days={days} onChange={setDate} />
                                <button type="button" className="next" onClick={() => (n < last ? goOn() : startOver())}>{n < last ? 'Next suitcase' : 'Start over'}</button>
                            </>
                        )}
                    </div>
                </div>
                {seen && (
                    <ul className="sr-only" aria-label={`What counts most for ${name.toLowerCase()}`}>
                        {facts.map(({ id, label, up }) => <li key={id}>{label}: makes canceling {up ? 'more' : 'less'} likely</li>)}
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
                {(n > 0 || seen) && <button type="button" onClick={startOver}>Start over</button>}
            </p>
        </>
    );
};
