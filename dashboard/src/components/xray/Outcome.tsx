import React from 'react';
import { ArrowRight } from 'lucide-react';
import { facts } from '../../model';

export type Guess = 'canceled' | 'stayed';
export interface Tally { guesses: number; you: number; model: number }

const count = (n: number) => n.toLocaleString('en-US');

interface VerdictProps {
    /** What really happened, and what the model said about the booking as it was made */
    canceled: boolean;
    modelSaid: boolean;
    changed: boolean;
    /** The next bag is still on its way. The box stays, so a quick second press on Next still lands on Next. */
    waiting?: boolean;
    guess?: Guess;
    onGuess: (guess: Guess) => void;
    onUndo: () => void;
    /** On small screens this sits at the thumb, together with the way to the next bag */
    onNext?: () => void;
    hasNext?: boolean;
}

/** What really happened. It stays covered until someone has made a guess, and it leaves once the booking is changed. */
export const Verdict = React.forwardRef<HTMLDivElement, VerdictProps>(({ canceled, modelSaid, changed, waiting, guess, onGuess, onUndo, onNext, hasNext }, ref) => {
    const youRight = guess === (canceled ? 'canceled' : 'stayed');
    const modelRight = modelSaid === canceled;
    const verdict = youRight
        ? modelRight ? 'You and the model both got it.' : 'You got it. The model did not.'
        : modelRight ? 'The model got it. You did not.' : 'You and the model both missed.';

    return (
        <div className="verdict-box" ref={ref} tabIndex={-1} role="group" aria-label="What really happened">
            {waiting ? (
                <p className="outcome-wait" aria-hidden="true">Reading the bag…</p>
            ) : changed ? (
                <div className="outcome-changed">
                    <strong>Changed by you</strong>
                    <p>This is no longer the booking that was made, so there is no real outcome.</p>
                    <button type="button" onClick={onUndo}>Put it back</button>
                </div>
            ) : guess ? (
                <div className="outcome-known" role="status">
                    <strong className="stamp">{canceled ? 'Canceled' : 'Stayed'}</strong>
                    <p>{verdict}</p>
                </div>
            ) : (
                <div className="outcome-guess">
                    <p><b>What really happened?</b> Guess first.</p>
                    <button type="button" onClick={() => onGuess('canceled')}>They canceled</button>
                    <button type="button" onClick={() => onGuess('stayed')}>They stayed</button>
                </div>
            )}
            {onNext && (
                <button type="button" className="thumb-next" onClick={onNext} aria-disabled={!hasNext}>Next <ArrowRight /></button>
            )}
        </div>
    );
});

/** How often bookings with this kind of score were canceled, over all bookings the model was tested on */
export function trackRecord(chance: number) {
    const band = facts.calibration[Math.min(facts.calibration.length - 1, Math.floor(chance * 10))];
    return {
        ...band,
        text: `Of ${count(band.count)} test bookings that scored ${Math.round(band.from * 100)} to ${Math.round(band.to * 100)}%, ${count(band.canceled)} were canceled.`,
    };
}

/** How well the score, the visitor and the model have done */
export const Record: React.FC<{ chance: number; tally: Tally }> = ({ chance, tally }) => {
    const record = trackRecord(chance);
    return (
        <div className="record">
            <p>
                <span className="record-bar" aria-hidden="true"><i style={{ width: `${record.observed * 100}%` }} /></span>
                {record.text}
            </p>
            {tally.guesses > 0 && (
                <p>
                    On these bags: you {tally.you} of {tally.guesses}, model {tally.model} of {tally.guesses}. Over
                    all {count(facts.heldOut.count)} test bookings the model was right {Math.round(facts.accuracy * 100)}% of the time.
                </p>
            )}
        </div>
    );
};
