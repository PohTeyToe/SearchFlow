import React from 'react';

/** Travel stickers for the places the simulated travelers look at. Each is drawn around 0,0, about 100 wide. */
const INK = '#17191E';
const PAPER = '#FBF7EA';
const RED = '#C93A2E';
const GREEN = '#1E6B55';
const SKY = '#9CCFD0';
const SUN = '#FFC91F';

const name = (text: string, y: number, fill: string, size = 14) => (
    <text y={y} textAnchor="middle" fontSize={size} fontWeight="700" fill={fill} letterSpacing=".04em">{text}</text>
);

const STICKERS: Record<string, React.ReactNode> = {
    Cancun: (
        <>
            <circle r="42" fill={PAPER} /><circle r="38" fill={SKY} />
            <circle cx="14" cy="-14" r="11" fill={SUN} />
            <path d="M-36 10q9-7 18 0t18 0 18 0 18 0A38 38 0 0 1-36 10z" fill={GREEN} />
            <path d="M-14 12c0-14 2-22 6-29" stroke={INK} strokeWidth="4" fill="none" />
            <path d="M-8-17c-8-8-18-5-21 2 7-3 14-3 21-2zM-8-17c-2-10 6-15 14-13-6 3-11 7-14 13zM-8-17c8-4 17 0 18 8-5-5-11-8-18-8z" fill={INK} />
            {name('CANCUN', 28, PAPER, 13)}
        </>
    ),
    Tokyo: (
        <>
            <rect x="-44" y="-32" width="88" height="64" rx="4" fill={PAPER} />
            <circle cy="-7" r="19" fill={RED} />
            <path d="M-20-12h40M-16-4h32M-11-12V12M11-12V12" stroke={INK} strokeWidth="4" />
            {name('TOKYO', 26, INK)}
        </>
    ),
    Barcelona: (
        <>
            <path d="M0-42 40-8 26 36h-52L-40-8z" fill={RED} stroke={PAPER} strokeWidth="4" strokeLinejoin="round" />
            <path d="M-15 8v-26l4-9 4 9V8zM-4 8v-34l4-10 4 10V8zM7 8v-26l4-9 4 9V8z" fill={PAPER} />
            {name('BARCELONA', 23, PAPER, 10.5)}
        </>
    ),
    Bali: (
        <>
            <ellipse rx="46" ry="32" fill={PAPER} /><ellipse rx="42" ry="28" fill={GREEN} />
            <path d="M-24 4-13-14l5 7 8-13 8 13 5-7L24 4z" fill={SUN} />
            {name('BALI', 20, PAPER)}
        </>
    ),
    Paris: (
        <>
            <rect x="-30" y="-42" width="60" height="84" rx="4" fill={PAPER} />
            <path d="M-2-34h4l3 24 11 30H8Q0 6-8 20h-8l11-30z" fill={INK} />
            <path d="M-9-2H9M-6-12H6" stroke={PAPER} strokeWidth="2.5" />
            {name('PARIS', 35, RED, 13)}
        </>
    ),
    Lisbon: (
        <>
            <rect x="-46" y="-28" width="92" height="56" rx="6" fill={SUN} stroke={PAPER} strokeWidth="4" />
            <rect x="-24" y="-18" width="48" height="24" rx="4" fill={INK} />
            <path d="M-19-13h9v8h-9zM-5-13H5v8H-5zM10-13h9v8h-9z" fill={SUN} />
            <circle cx="-13" cy="6" r="4" fill={INK} /><circle cx="13" cy="6" r="4" fill={INK} />
            {name('LISBON', 22, INK, 12)}
        </>
    ),
    Reykjavik: (
        <>
            <circle r="42" fill={PAPER} /><circle r="38" fill={INK} />
            <path d="M-26-20c10 8 18-8 30-2s10-6 20-6M-30-8c12 8 22-6 32-1s16-4 28-4" stroke="#6BE0A8" strokeWidth="5" fill="none" strokeLinecap="round" />
            <path d="m-30 16 14-16 8 9 10-14 24 21z" fill={PAPER} />
            {name('REYKJAVIK', 27, PAPER, 9.5)}
        </>
    ),
    Santorini: (
        <>
            <rect x="-44" y="-34" width="88" height="68" rx="34" fill={SKY} stroke={PAPER} strokeWidth="4" />
            <path d="M-22 8v-14h14a14 14 0 0 1 28 0h8V8z" fill={PAPER} />
            <path d="M-8-6a14 14 0 0 1 28 0z" fill={GREEN} />
            {name('SANTORINI', 22, INK, 10.5)}
        </>
    ),
    Banff: (
        <>
            <path d="M0-44 42 30h-84z" fill={PAPER} strokeLinejoin="round" stroke={PAPER} strokeWidth="6" />
            <path d="M0-38 37 28h-74z" fill={GREEN} />
            <path d="M0-38 13-14 5-19 0-11l-6-8-7 5z" fill={PAPER} />
            {name('BANFF', 22, PAPER, 14)}
        </>
    ),
};

export const PlaceSticker: React.FC<{ place: string }> = ({ place }) => {
    const city = place.split(',')[0];
    return (
        <svg viewBox="-50 -48 100 96" aria-hidden="true" fontFamily="B612, system-ui, sans-serif">
            {STICKERS[city] ?? (
                <>
                    <rect x="-46" y="-16" width="92" height="32" rx="4" fill={PAPER} />
                    {name(city.slice(0, 11).toUpperCase(), 5, INK, 11)}
                </>
            )}
        </svg>
    );
};
