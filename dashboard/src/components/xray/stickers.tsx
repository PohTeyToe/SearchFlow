import React from 'react';

/** What the front desk knows about a booking, as stickers on its case. Drawn around 0,0, about 90 wide. */
const INK = '#17191E';
const PAPER = '#FBF7EA';
const GREEN = '#1E6B55';
const SUN = '#FFC91F';

const name = (text: string, y: number, fill: string, size = 14) => (
    <text y={y} textAnchor="middle" fontSize={size} fontWeight="700" fill={fill} letterSpacing=".04em">{text}</text>
);

/** Both hotels in the data are in Portugal. Which one it was, the model is not told. */
export const PortugalSticker: React.FC = () => (
    <>
        <rect x="-50" y="-33" width="100" height="66" rx="6" fill={SUN} stroke={PAPER} strokeWidth="4" />
        <path d="M-10-20 0-29l10 9" fill="none" stroke={INK} strokeWidth="2.5" />
        <rect x="-28" y="-20" width="56" height="28" rx="4" fill={INK} />
        <path d="M-23-15h11v9h-11zM-5.5-15h11v9h-11zM12-15h11v9H12z" fill={SUN} />
        <circle cx="-15" cy="8" r="4.5" fill={INK} /><circle cx="15" cy="8" r="4.5" fill={INK} />
        <path d="M-40 13h80" stroke={INK} strokeWidth="2" />
        {name('PORTUGAL', 27, INK, 12)}
    </>
);

export const NightsSticker: React.FC<{ nights: number }> = ({ nights }) => (
    <>
        <circle r="38" fill={PAPER} /><circle r="34" fill={INK} />
        <path d="M20-24a11 11 0 1 0 8 14A9 9 0 0 1 20-24z" fill={SUN} />
        <circle cx="-22" cy="-13" r="1.8" fill={PAPER} /><circle cx="-13" cy="-24" r="1.3" fill={PAPER} />
        {name(String(nights), 9, PAPER, 30)}
        {name(nights === 1 ? 'NIGHT' : 'NIGHTS', 23, PAPER, 10)}
    </>
);

/** One figure per guest */
export const GuestsSticker: React.FC<{ guests: number }> = ({ guests }) => {
    const shown = Math.min(guests, 6);
    const width = shown * 17 + 16;
    return (
        <>
            <rect x={-width / 2} y="-23" width={width} height="46" rx="5" fill={PAPER} />
            {Array.from({ length: shown }, (_, i) => (
                <g key={i} transform={`translate(${(i - (shown - 1) / 2) * 17} 0)`} fill={i % 2 ? GREEN : INK}>
                    <circle cy="-10" r="5.5" />
                    <path d="M-7 15V4a7 7 0 0 1 14 0v11z" />
                </g>
            ))}
        </>
    );
};
