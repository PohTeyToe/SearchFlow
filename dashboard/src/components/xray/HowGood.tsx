import React, { useState } from 'react';
import { facts } from '../../model';
import type { LastRead } from './Scanner';

const bands = facts.calibration;
export const bandOf = (chance: number) => Math.min(bands.length - 1, Math.floor(chance * 10));
const n = (value: number) => value.toLocaleString('en-US');
const percent = (share: number) => Math.round(share * 100);
const { source, heldOut, nonRefund, accuracy } = facts;

/** How often bookings with this kind of score were canceled, over all bookings the model was tested on */
export function trackRecord(band: number) {
    const { count, canceled, from, to } = bands[band];
    return `Of ${n(count)} that scored ${percent(from)} to ${percent(to)}%, ${n(canceled)} canceled.`;
}

const CASE = 'M9 6V3.5A1.5 1.5 0 0 1 10.5 2h5A1.5 1.5 0 0 1 17 3.5V6h4.5A2.5 2.5 0 0 1 24 8.5v10a2.5 2.5 0 0 1-2.5 2.5h-17A2.5 2.5 0 0 1 2 18.5v-10A2.5 2.5 0 0 1 4.5 6zM11 6h4V4h-4z';
const W = 26;
const H = 21.5;

interface HowGoodProps {
    /** The bag that was read last */
    read?: LastRead;
    aboutRef: React.Ref<HTMLDetailsElement>;
}

/** Ten columns of ten suitcases. What the model said goes across, what really happened fills them up. */
export const HowGood: React.FC<HowGoodProps> = ({ read, aboutRef }) => {
    const [touched, setTouched] = useState<number>();
    const mine = read && bandOf(read.chance);
    const band = touched ?? mine ?? 7;

    return (
        <section className="good">
            <div className="good-text">
                <h2>When it says 70%, about 7 in 10 cancel.</h2>
                <p>
                    Checked on {n(heldOut.count)} bookings it had never seen. It was right about {percent(accuracy)}% of them.
                    Always answering “stayed” gets {percent(1 - heldOut.canceled / heldOut.count)}%.
                </p>
            </div>
            <figure onPointerLeave={(e) => e.pointerType === 'mouse' && setTouched(undefined)}>
                <div className="stairs">
                    {bands.map(({ observed }, i) => (
                        <button
                            key={i}
                            type="button"
                            className={i === band ? 'on' : ''}
                            aria-label={trackRecord(i)}
                            onClick={() => setTouched(i)}
                            onPointerEnter={(e) => e.pointerType === 'mouse' && setTouched(i)}
                            onFocus={() => setTouched(i)}
                        >
                            <svg viewBox={`0 0 ${W} ${H * 10}`} aria-hidden="true">
                                <clipPath id={`filled-${i}`}><rect y={H * 10 * (1 - observed)} width={W} height={H * 10} /></clipPath>
                                {Array.from({ length: 10 }, (_, row) => <path key={row} className="stayed" d={CASE} transform={`translate(0 ${row * H})`} />)}
                                <g clipPath={`url(#filled-${i})`}>{Array.from({ length: 10 }, (_, row) => <path key={row} d={CASE} transform={`translate(0 ${row * H})`} />)}</g>
                            </svg>
                            <span aria-hidden="true">{i * 10}{i === 0 ? '%' : ''}</span>
                        </button>
                    ))}
                </div>
                <figcaption>{trackRecord(band)}{read && band === mine && (read.real ? ' Your last suitcase is one of these.' : ' Your what-if lands here.')}</figcaption>
            </figure>
            <details id="about" ref={aboutRef}>
                <summary>About the bookings and the model</summary>
                <div>
                    <p>
                        The {facts.sample.count} suitcases are real past bookings from a resort in the Algarve and a city hotel in Lisbon. The model never saw them in training.
                        Six are picked examples: two pairs to compare, and its worst miss in each direction. The other {facts.sample.count - 6} are a random draw that mirrors the scores and outcomes of all {n(heldOut.count)} test bookings.
                        “Canceled” includes guests who never showed up.
                    </p>
                    <p>
                        The number starts at what the model says before it looks at anything. Orange things push it up, blue ones down, and bigger ones push harder.
                        While a suitcase is part way through, it is only the sum so far. Change a thing and you get the model’s answer to your own what-if, not what the guest would have done.
                    </p>
                    <p>
                        The model does not know why anyone cancels, and it was not tested on bookings from a later time. Many of its surest answers are stays marked non-refundable:
                        {' '}{n(nonRefund.heldOut.canceled)} of {n(nonRefund.heldOut.count)} in the test were canceled.
                        That mark was worked out afterwards from the payments, for stays paid in full before arrival or before they were canceled.
                        Booking changes and time on the waiting list may also only be known later than the day of booking.
                    </p>
                    <p>
                        Data: <a href={source.url}>{source.title}</a> by {source.authors}, <a href={source.licenseUrl}>{source.license}</a>, by way of <a href={source.csv}>TidyTuesday</a>. {source.changes}
                        {' '}<a href="https://github.com/PohTeyToe/SearchFlow/blob/main/docs/BROWSER_MODEL.md">How the model runs in your browser</a>. The other pages show simulated traffic.
                    </p>
                </div>
            </details>
        </section>
    );
};
