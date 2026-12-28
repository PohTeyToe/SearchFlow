import React from 'react';
import { facts } from '../../model';
import { averageOf, modelAverage, USUAL } from './night';

const n = (value: number) => value.toLocaleString('en-US');
const { source, heldOut, nonRefund, accuracy } = facts;

/** How it was measured and where the bookings come from */
export const About: React.FC = () => (
    <details className="about">
        <summary>Where the numbers come from</summary>
        <p>
            {n(facts.rawCount)} past bookings of two hotels in Portugal. The model learned from most of them. Everything here uses the {n(heldOut.count)} it never saw, and it is right about {Math.round(accuracy * 100)}% of those.
            Always answering “they come” gets {Math.round((1 - heldOut.canceled / heldOut.count) * 100)}%.
        </p>
        <p>
            A night is 220 of these bookings drawn at random, in the order they are sold. The first six rounds use four nights we picked: a usual one, two on which the model helps a lot and one on which it does worse. Then come all the others in order.
            Each booking needs one room, however many people it is for. With the model the hotel sells until 98 bookings are likely to come. Over 20,000 nights that leaves {modelAverage.dark.toFixed(1)} rooms dark and {modelAverage.outside.toFixed(1)} bookings outside. Always selling {USUAL} leaves {averageOf(USUAL).dark.toFixed(1)} and {averageOf(USUAL).outside.toFixed(1)}.
            Figures, rooms, the bus and the other hotel are drawn. A real hotel would also look at the season and the price.
        </p>
        <p>
            {n(nonRefund.all.canceled)} of {n(nonRefund.all.count)} bookings marked non-refundable were canceled. The label was worked out later from payments, so it does not show that a deposit makes people cancel.
        </p>
        <p>
            Data: <a href={source.url}>{source.title}</a> by {source.authors}, <a href={source.licenseUrl}>{source.license}</a>. {source.changes}{' '}
            <a href="https://github.com/PohTeyToe/SearchFlow/blob/main/docs/BROWSER_MODEL.md">How it is built</a>
        </p>
    </details>
);
