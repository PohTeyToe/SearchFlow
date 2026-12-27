import React from 'react';
import { bookings, facts } from '../../model';

/** Where the bookings come from, and how the 40 on the belt were chosen */
export const Credit: React.FC = () => (
    <p className="credit">
        {bookings.length} past bookings from <a href={facts.source.url}>{facts.source.title}</a>, {facts.source.authors}, <a href={facts.source.licenseUrl}>{facts.source.license}</a>.
        The model never saw them in training. Six are picked examples, the rest a random sample. “Canceled” includes guests who never showed up.
    </p>
);
