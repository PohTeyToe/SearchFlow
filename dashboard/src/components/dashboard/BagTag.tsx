import React from 'react';

/** City codes from the airline world, as printed on real bag tags */
const CODES: Record<string, string> = {
    'New York': 'NYC', London: 'LON', Toronto: 'YTO', Chicago: 'CHI', 'Los Angeles': 'LAX', Dublin: 'DUB',
    Cancun: 'CUN', Tokyo: 'TYO', Barcelona: 'BCN', Bali: 'DPS', Paris: 'PAR', Lisbon: 'LIS', Reykjavik: 'REK',
    Santorini: 'JTR', Banff: 'YBA',
};
export const codeOf = (city: string) => CODES[city] ?? city.replace(/[^a-z]/gi, '').slice(0, 3).toUpperCase();

/** Bars that depend only on the text, so the same route always prints the same tag */
const bars = (text: string) => {
    let x = 0;
    return Array.from({ length: 30 }, (_, i) => {
        const c = text.charCodeAt(i % text.length) * (i + 7);
        const bar = { x, w: 1 + (c % 3) };
        x += bar.w + 1.5 + ((c >> 3) % 3);
        return bar;
    });
};

export const Barcode: React.FC<{ text: string }> = ({ text }) => (
    <svg className="barcode" viewBox="0 0 130 40" preserveAspectRatio="none" aria-hidden="true">
        {bars(text).map(({ x, w }) => <rect key={x} x={x} width={w} height="40" fill="currentColor" />)}
    </svg>
);

export const BagTag: React.FC<{ from: string; to: string; searches: number }> = ({ from, to, searches }) => (
    <li className="bagtag">
        <Barcode text={from + to} />
        <p className="bagtag-code" aria-hidden="true"><span>{codeOf(from)}</span> {codeOf(to)}</p>
        <p className="bagtag-route"><span>{from} to <b>{to}</b></span><span>{searches} searches</span></p>
    </li>
);
