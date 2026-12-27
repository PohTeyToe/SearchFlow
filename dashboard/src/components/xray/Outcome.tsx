import React from 'react';
import { facts } from '../../model';

export type Guess = 'canceled' | 'stayed';
export interface Tally { guesses: number; you: number; model: number }

interface OutcomeProps {
    canceled: boolean;
    chance: number;
    changed: boolean;
    guess?: Guess;
    tally: Tally;
    onGuess: (guess: Guess) => void;
    onUndo: () => void;
}

const count = (n: number) => n.toLocaleString('en-US');

/** How often bookings with this kind of score were canceled, over all bookings the model was tested on */
export function trackRecord(chance: number) {
    const band = facts.calibration[Math.min(facts.calibration.length - 1, Math.floor(chance * 10))];
    return {
        ...band,
        text: `Of ${count(band.count)} test bookings that scored ${Math.round(band.from * 100)} to ${Math.round(band.to * 100)}%, ${count(band.canceled)} were canceled.`,
    };
}

/** What really happened. It stays covered until someone has made a guess, and it leaves once the booking is changed. */
export const Outcome: React.FC<OutcomeProps> = ({ canceled, chance, changed, guess, tally, onGuess, onUndo }) => {
    const record = trackRecord(chance);
    const truth: Guess = canceled ? 'canceled' : 'stayed';
    const youRight = guess === truth;
    const modelRight = (chance > 0.5) === canceled;
    const verdict = youRight
        ? modelRight ? 'You and the model both got it.' : 'You got it. The model did not.'
        : modelRight ? 'The model got it. You did not.' : 'You and the model both missed.';

    return (
        <div className="outcome">
            {changed ? (
                <div className="outcome-changed">
                    <strong>Changed by you</strong>
                    <p>This is no longer the booking that was made, so there is no real outcome.</p>
                    <button type="button" onClick={onUndo}>Put it back</button>
                </div>
            ) : guess ? (
                <div className="outcome-known" role="status">
                    <strong className="stamp">{canceled ? 'Canceled' : 'Stayed'}</strong>
                    <p>
                        {verdict}{' '}
                        <span>On these bags: you {tally.you} of {tally.guesses}, model {tally.model} of {tally.guesses}. Over all {count(facts.heldOut.count)} test bookings the model was right {Math.round(facts.accuracy * 100)}% of the time.</span>
                    </p>
                </div>
            ) : (
                <div className="outcome-guess" role="group" aria-label="What really happened? Guess first.">
                    <p><b>What really happened?</b> Guess first.</p>
                    <button type="button" onClick={() => onGuess('canceled')}>They canceled</button>
                    <button type="button" onClick={() => onGuess('stayed')}>They stayed</button>
                </div>
            )}
            <p className="record">
                <span className="record-bar" aria-hidden="true"><i style={{ width: `${record.observed * 100}%` }} /></span>
                {record.text}
            </p>
        </div>
    );
};
