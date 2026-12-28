import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { explain, facts, type Explanation } from '../../model';
import { clamp } from '../../utils';
import { twinOf, type Guest, type Nights, type Place } from './night';
import { aboutGuest, howMany, inHundred, whatHappened, whyOf } from './words';
import { LOW, type Rect } from './painter';
import { room, seedOf } from './sprites';

/** The room behind the window. Dark means that nobody came, as everywhere on this page. */
const Pane: React.FC<{ guest: Guest }> = ({ guest }) => {
    const ref = useRef<HTMLCanvasElement>(null);
    const seed = seedOf(guest.id);
    const many = Math.min(guest.values.guests_total, 7);
    useLayoutEffect(() => {
        const c = ref.current!;
        const w = c.clientWidth || 300, h = c.clientHeight || 130;
        c.width = w * 2; c.height = h * 2;
        const g = c.getContext('2d');
        if (!g) return;
        g.scale(2, 2);
        room(g, w, h, 9, Array.from({ length: many }, (_, i) => seed + i * 37));
    }, [seed, many]);
    return <div className="pane"><canvas ref={ref} aria-hidden="true" />{!guest.came && <i />}</div>;
};

/** What the model says about these facts. Undefined until it has answered, and if it never does. */
function useAnswer(guest: Guest, days: number) {
    const [answer, setAnswer] = useState<Explanation>();
    const asked = useRef(false);
    useEffect(() => {
        let here = true;
        const ask = () => explain({ ...guest.values, lead_time: days }).then((a) => { if (here) setAnswer(a); }).catch(() => { if (here) setAnswer(undefined); });
        // The model starts once the card has opened, so that it opens smoothly
        const wait = asked.current ? 0 : setTimeout(ask, 250);
        if (asked.current) void ask();
        asked.current = true;
        return () => { here = false; clearTimeout(wait); };
    }, [guest, days]);
    return answer;
}

interface CardProps {
    guest: Guest;
    /** Where they are tonight */
    place?: Place;
    from: Rect;
    nights?: Nights;
    twin: boolean;
    onTwin: (open: boolean) => void;
    onClose: () => void;
}

/** One booking: who, how far ahead, what the model thought and why, and whether they came. One step further is its twin. */
export const BookingCard: React.FC<CardProps> = ({ guest, place, from, nights, twin, onTwin, onClose }) => {
    const card = useRef<HTMLDivElement>(null);
    const [days, setDays] = useState(guest.values.lead_time);
    const [why, setWhy] = useState<string[]>();
    const answer = useAnswer(guest, days);
    const moved = days !== guest.values.lead_time;
    const risk = moved && answer ? answer.chance : guest.risk;
    const other = useMemo(() => nights && twinOf(guest, nights), [guest, nights]);

    // The reasons belong to the booking as it was made
    useEffect(() => { if (answer && !moved) setWhy(whyOf(answer, guest)); }, [answer, moved, guest]);

    // It grows out of its own window and lies beside it
    const { x, y, w, h } = from;
    const grown = useRef(false);
    useLayoutEffect(() => {
        const el = card.current!, box = el.parentElement!, cw = el.offsetWidth, ch = el.offsetHeight;
        // The reasons come later and make it taller, and a phone can be turned. It must still fit.
        const place = () => {
            const W = box.clientWidth, H = box.clientHeight, wide = el.offsetWidth, tall = el.offsetHeight, right = x + w + 18;
            const left = W < 700 ? (W - wide) / 2 : right + wide < W - 12 ? right : Math.max(12, x - 18 - wide);
            el.style.left = `${left}px`;
            const least = H < LOW ? 8 : 60, edge = H < LOW ? 8 : 14;
            const top = clamp(W < 700 ? (y > H / 2 ? y - tall - 14 : y + h + 14) : y - tall * 0.35, least, Math.max(least, H - tall - edge));
            el.style.top = `${top}px`;
            return [left, top];
        };
        const [left, top] = place(), size = new ResizeObserver(place);
        size.observe(el);
        size.observe(box);
        const stop = () => size.disconnect();
        if (grown.current || matchMedia('(prefers-reduced-motion: reduce)').matches) return stop;
        grown.current = true;
        el.animate?.([{ transform: `translate(${x - left}px, ${y - top}px) scale(${w / cw}, ${h / ch})` }, { transform: 'none' }], { duration: 240, easing: 'cubic-bezier(.2,.8,.2,1)' });
        return stop;
    }, [x, y, w, h]);

    // Escape closes it wherever the focus is, and the focus follows when the card turns to the twin and back
    useEffect(() => { card.current?.focus({ preventScroll: true }); }, [twin]);
    useEffect(() => {
        const close = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
        document.addEventListener('keydown', close);
        return () => document.removeEventListener('keydown', close);
    }, [onClose]);

    // By the number that is shown, so that 40 never stands beside "30 to 40"
    const band = facts.calibration[Math.floor(inHundred(guest.risk) / 10)];
    const alike = other && inHundred(other.risk) === inHundred(guest.risk);
    const risks = other && [guest, other].map((g) => inHundred(g.risk)).sort((a, b) => b - a);
    const far = risks && risks[0] - risks[1] > 1;
    const step = far ? `The closest one that ${guest.came ? 'never came' : 'came'}` : `${alike ? 'Same' : 'Nearly the same'} risk, but they ${guest.came ? 'never came' : 'came'}`;
    const first = guest.came ? guest : other;
    const second = guest.came ? other : guest;

    return (
        <div
            className={`booking ${guest.came || twin ? '' : 'dark-room'}`} ref={card} role="dialog" aria-label={!twin ? 'One booking' : alike ? 'Two bookings with the same risk' : `Two bookings, ${risks?.join(' and ')} in 100`} tabIndex={-1}
        >
            <button type="button" className="shut" onClick={onClose} aria-label="Close"><svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path d="M4 4l12 12M16 4L4 16" stroke="currentColor" strokeWidth="2.6" /></svg></button>
            {twin && first && second ? (
                <>
                    <div className="twins">
                        {[first, second].map((g) => (
                            <div key={g.id}>
                                <Pane guest={g} />
                                <h2>{g.came ? 'They came.' : 'They didn’t.'}</h2>
                                <p>{aboutGuest(g)}</p>
                            </div>
                        ))}
                    </div>
                    <div className="said">
                        <p className="big">{alike ? `To the model, both had a ${inHundred(guest.risk)} in 100 chance of canceling.` : `To the model, ${risks?.join(' and ')} in 100.${far ? ` In its test, nobody above ${risks[1]} came.` : ''}`}</p>
                        <p>It can’t know about one booking. {howMany(band)}</p>
                        <button type="button" className="step" onClick={() => onTwin(false)}>Back to the booking</button>
                    </div>
                </>
            ) : (
                <>
                    <Pane guest={guest} />
                    <div className="said">
                        <h2>{whatHappened(guest, place)}</h2>
                        <p>{aboutGuest(guest)}</p>
                        <p className="big" aria-live="polite">{moved
                            ? `Booked ${days === 1 ? '1 day' : `${days} days`} ahead, it would say ${inHundred(risk)} in 100.`
                            : `The model gave them a ${inHundred(risk)} in 100 chance of canceling.`}</p>
                        {answer && (
                            <label className="try-date">
                                <span>Try another date</span>
                                <input type="range" min={0} max={Math.max(400, guest.values.lead_time)} value={days} aria-valuetext={`Booked ${days} days ahead`} onChange={(e) => setDays(Number(e.target.value))} />
                            </label>
                        )}
                        <ul>{why?.map((line) => <li key={line}>{line}</li>)}</ul>
                        {other && <button type="button" className="step" onClick={() => onTwin(true)}>{step}</button>}
                    </div>
                </>
            )}
        </div>
    );
};
