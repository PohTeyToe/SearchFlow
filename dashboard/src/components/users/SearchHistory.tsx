import React from 'react';
import { formatDate } from '../../utils';
import type { UserSearchEvent } from '../../types';
import { Barcode, codeOf } from '../dashboard/BagTag';

interface SearchHistoryProps {
    searches: UserSearchEvent[];
}

/** One bag tag per search. A search that opened nothing has no destination, so its tag stays blank. */
export const SearchHistory: React.FC<SearchHistoryProps> = ({ searches }) => {
    const newestFirst = [...searches].sort(
        (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
    );

    return (
        <section>
            <h2>Recent Search History</h2>
            <p className="lead">{searches.length === 1 ? 'Latest search' : `Latest ${searches.length} searches`}</p>
            <ul className="history">
                {newestFirst.map((s) => {
                    const city = s.destination?.split(',')[0];
                    return (
                        <li key={s.timestamp + s.query} className={s.clicked ? 'bagtag' : 'bagtag blank'}>
                            <Barcode text={s.query} />
                            <p className="bagtag-code" aria-hidden="true">{city ? codeOf(city) : '···'}</p>
                            <p className="bagtag-route">
                                <b>{s.query}</b>
                                <span>{s.clicked ? `Opened ${s.destination || '—'}` : 'No click'} · {s.resultsCount} results</span>
                            </p>
                            <time dateTime={s.timestamp}>{formatDate(s.timestamp)}</time>
                        </li>
                    );
                })}
            </ul>
        </section>
    );
};
