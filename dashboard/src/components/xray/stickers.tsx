import React from 'react';

/** Souvenirs. They say nothing about the booking, they only belong to the case. Drawn around 0,0, about 80 wide. */
const INK = '#1d1016';
const PAPER = '#fffdf6';
const SUN = '#ffc91f';
const SEA = '#1e6b55';
const RED = '#c2352b';

const STICKERS: React.ReactNode[] = [
    // A boat
    <>
        <circle r="40" fill={PAPER} /><circle r="35" fill="#bfe3dc" />
        <path d="M-3-26V8h-20z" fill={RED} /><path d="M2-20V8h17z" fill={PAPER} />
        <path d="M-25 11h50l-9 12h-32z" fill={INK} />
        <path d="M-32 23q8-6 16 0t16 0 16 0 16 0a35 35 0 0 1-64 0z" fill={SEA} />
    </>,
    // Sun over the hills
    <>
        <rect x="-43" y="-31" width="86" height="62" rx="8" fill={PAPER} /><rect x="-38" y="-26" width="76" height="52" rx="4" fill="#f7a9bb" />
        <circle cx="10" cy="-4" r="14" fill={SUN} />
        <path d="M-38 26V8l18-15 17 18L12 0l26 17v9z" fill={SEA} />
    </>,
    // A lemon
    <>
        <circle r="38" fill={PAPER} />
        <path d="M-27 6c-3-15 10-26 25-24 7 1 10 4 17 3 2 7 7 9 8 17 2 15-11 25-26 23-7-1-10-4-17-3-2-6-6-9-7-16z" fill={SUN} />
        <path d="M-3-20c4-11 15-13 23-10-4 9-13 14-23 10z" fill={SEA} />
        <path d="M-14 0c2-6 6-9 12-9" stroke={PAPER} strokeWidth="4" strokeLinecap="round" fill="none" />
    </>,
    // A cat that came along
    <>
        <circle r="39" fill={PAPER} /><circle r="34" fill={RED} />
        <path d="M-20 24V-4l-3-19 13 9q10-4 20 0l13-9-3 19v28z" fill={INK} />
        <circle cx="-8" cy="2" r="3.6" fill={SUN} /><circle cx="9" cy="2" r="3.6" fill={SUN} />
        <path d="M-3 11h7l-3.5 4zM-28 9l12 2M-28 17l12-2M29 9l-12 2M29 17l-12-2" stroke={PAPER} strokeWidth="2" strokeLinecap="round" fill={PAPER} />
    </>,
    // A palm
    <>
        <rect x="-33" y="-41" width="66" height="82" rx="33" fill={PAPER} /><rect x="-28" y="-36" width="56" height="72" rx="28" fill={SUN} />
        <path d="M-3 31c-1-19 0-32 6-43" stroke={INK} strokeWidth="6" fill="none" strokeLinecap="round" />
        <path d="M3-12c-10-10-20-6-24 3 9-3 17-3 24-3zM3-12C1-25 10-31 19-27c-7 3-12 8-16 15zM3-12c11-4 21 1 22 11-7-6-14-10-22-11z" fill={SEA} />
    </>,
];

export const Sticker: React.FC<{ which: number }> = ({ which }) => <>{STICKERS[which % STICKERS.length]}</>;
