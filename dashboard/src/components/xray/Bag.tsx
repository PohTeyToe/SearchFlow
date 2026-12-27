import React from 'react';
import { objectFor } from './objects';
import { BAG, type Placed } from './pack';
import { GuestsSticker, HotelSticker, NightsSticker } from './stickers';

const idNumber = (id: string) => parseInt(id.replace(/\D/g, ''), 10) || 1;

/** Main, shade, trim. No orange or blue: those mean something here. */
const COLORS = [
    ['#1F6350', '#164A3C', '#F2E4C3'],
    ['#EFE3C8', '#D6C6A2', '#7A3B2E'],
    ['#7B2B4A', '#5C1E37', '#F2E4C3'],
    ['#363B47', '#252932', '#C9CDD4'],
    ['#A32F2A', '#7E221F', '#F7E9CC'],
    ['#8FB8A8', '#6E9A89', '#2B3B36'],
];
type Style = 'trunk' | 'ribbed' | 'cabin';
const STYLES: Style[] = ['cabin', 'trunk', 'ribbed'];

/** On the belt the place decides how a case looks, so that no two in a row look alike. Elsewhere the owner does. */
const styleOf = (id: string, place = idNumber(id)) => STYLES[(place + 1) % STYLES.length];
const colorsOf = (id: string, place = idNumber(id)) => COLORS[[2, 0, 4, 5, 3, 1][place % COLORS.length]];

const BODY = { x: 20, y: 46, width: 420, height: 250 };
const RIBS = Array.from({ length: 13 }, (_, i) => 50 + i * 30);

/** What everyone can see: the case, its name tag, and stickers with what the front desk knows */
export const BagOutside = React.memo(({ id, place, hotel, nights, guests }: {
    id: string;
    place?: number;
    hotel: string;
    nights: number;
    guests: number;
}) => {
    const [main, shade, trim] = colorsOf(id, place);
    const style = styleOf(id, place);

    return (
        <svg className="bag" viewBox={`0 0 ${BAG.w} ${BAG.h}`} aria-hidden="true">
            {/* Handle */}
            {style === 'cabin'
                ? <path d="M186 48V22a10 10 0 0 1 10-10h68a10 10 0 0 1 10 10v26" fill="none" stroke="#8C929C" strokeWidth="9" />
                : <path d="M180 50V34a18 18 0 0 1 18-18h64a18 18 0 0 1 18 18v16" fill="none" stroke={style === 'trunk' ? '#6B3A22' : '#23262D'} strokeWidth="14" />}
            {/* Feet or wheels */}
            {style === 'cabin'
                ? [70, 390].map((x) => <g key={x}><circle cx={x} cy="296" r="11" fill="#17191E" /><circle cx={x} cy="296" r="4" fill="#8C929C" /></g>)
                : [64, 372].map((x) => <rect key={x} x={x} y="292" width="26" height="14" rx="4" fill="#23262D" />)}
            <rect {...BODY} rx={style === 'trunk' ? 18 : 34} fill={main} />

            {style === 'trunk' && (
                <>
                    <path d="M20 150h420v10H20z" fill={shade} />
                    {[94, 340].map((x) => (
                        <g key={x}>
                            <rect x={x} y="46" width="28" height="250" fill="#8A5230" />
                            <path d={`M${x + 5} 46v250M${x + 23} 46v250`} stroke="#C08A5A" strokeWidth="1.6" strokeDasharray="6 5" />
                            <rect x={x - 5} y="164" width="38" height="28" rx="5" fill="none" stroke="#D9B65D" strokeWidth="6" />
                            <path d={`M${x + 14} 164v18`} stroke="#D9B65D" strokeWidth="5" />
                        </g>
                    ))}
                    {/* Leather corners */}
                    {[[1, 1], [-1, 1], [1, -1], [-1, -1]].map(([sx, sy]) => (
                        <g key={`${sx}${sy}`} transform={`translate(${sx > 0 ? 20 : 440} ${sy > 0 ? 46 : 296}) scale(${sx} ${sy})`}>
                            <path d="M0 52V18A18 18 0 0 1 18 0h34C50 28 28 50 0 52z" fill="#8A5230" />
                            <circle cx="15" cy="15" r="3.4" fill="#D9B65D" />
                        </g>
                    ))}
                </>
            )}
            {style === 'ribbed' && (
                <>
                    {RIBS.map((x) => <rect key={x} x={x - 5} y="58" width="10" height="226" rx="5" fill={shade} />)}
                    <path d="M20 166h420v10H20z" fill={shade} />
                    {[120, 312].map((x) => (
                        <g key={x}>
                            <rect x={x} y="154" width="36" height="34" rx="6" fill="#C9CDD4" />
                            <rect x={x + 8} y="161" width="20" height="13" rx="3" fill="#8C929C" />
                        </g>
                    ))}
                </>
            )}
            {style === 'cabin' && (
                <>
                    <rect x="38" y="64" width="384" height="214" rx="22" fill="none" stroke={shade} strokeWidth="9" />
                    <path d="M58 226h344v36a16 16 0 0 1-16 16H74a16 16 0 0 1-16-16z" fill={shade} />
                    <path d="M58 226h344" stroke={trim} strokeWidth="3" strokeDasharray="5 3" />
                    <rect x="86" y="222" width="22" height="9" rx="3" fill={trim} />
                </>
            )}
            {/* Light from above */}
            <path d="M48 53h364" stroke="#fff" strokeOpacity=".28" strokeWidth="4" strokeLinecap="round" />

            <g transform="translate(150 148) rotate(-9) scale(1.12)"><HotelSticker hotel={hotel} /></g>
            <g transform="translate(364 118) rotate(7) scale(1.05)">{nights > 0 && <NightsSticker nights={nights} />}</g>
            <g transform="translate(300 222) rotate(-4) scale(1.05)">{guests > 0 && <GuestsSticker guests={guests} />}</g>

            {/* Name tag on the handle */}
            <path d="M206 20c-4 18-6 26-6 36" stroke="#17191E" strokeWidth="3" fill="none" />
            <g transform="translate(158 54) rotate(-5)">
                <rect width="96" height="38" rx="5" fill="#fff" />
                <circle cx="10" cy="10" r="3.5" fill="#17191E" />
                <text x="52" y="17" textAnchor="middle" className="mono" fontSize="12.5" fill="#17191E">{id.slice(0, 11)}</text>
                <path d="M14 24v9M18 24v9M20 24v9M26 24v9M30 24v9M32 24v9M38 24v9M41 24v9M47 24v9M50 24v9M56 24v9M58 24v9M63 24v9M69 24v9M72 24v9M78 24v9M81 24v9" stroke="#17191E" strokeWidth="1.8" />
            </g>
        </svg>
    );
});

interface BagInsideProps {
    id: string;
    place?: number;
    packed: Placed[];
    /** The biggest few are drawn in full, the rest faint until touched */
    named?: number;
    /** Write their rank on them, to match the labels */
    ranked?: boolean;
    active?: string;
    onActive?: (feature: string | undefined) => void;
    onPick?: (feature: string) => void;
}

/** What the scanner sees: the same case, and in it the reasons for the score */
export const BagInside = React.memo(({ id, place, packed, named = 4, ranked, active, onActive, onPick }: BagInsideProps) => {
    const style = styleOf(id, place);
    return (
        <svg className="bag" viewBox={`0 0 ${BAG.w} ${BAG.h}`} aria-hidden="true">
            <g className="xo shell">
                <path
                    className="ln"
                    strokeWidth="9"
                    d={style === 'cabin' ? 'M186 48V22a10 10 0 0 1 10-10h68a10 10 0 0 1 10 10v26' : 'M180 50V34a18 18 0 0 1 18-18h64a18 18 0 0 1 18 18v16'}
                />
                <rect className="d0" {...BODY} rx={style === 'trunk' ? 18 : 34} />
                <rect className="ln" x="29" y="55" width="402" height="232" rx={style === 'trunk' ? 11 : 26} />
                {style === 'trunk' && [94, 340].map((x) => (
                    <g key={x}>
                        <rect className="d0" x={x} y="46" width="28" height="250" />
                        <rect className="ln" x={x - 5} y="164" width="38" height="28" rx="5" />
                    </g>
                ))}
                {style === 'ribbed' && RIBS.map((x) => <path key={x} className="ln thin" d={`M${x} 58v226`} />)}
                {style === 'cabin' && <path className="ln" d="M206 48v236M254 48v236M206 170h48" />}
                {style === 'cabin'
                    ? [70, 390].map((x) => <g key={x}><circle className="d2" cx={x} cy="296" r="11" /><circle className="d3" cx={x} cy="296" r="4" /></g>)
                    : [64, 372].map((x) => <rect key={x} className="d2" x={x} y="292" width="26" height="14" rx="4" />)}
                {style !== 'cabin' && [126, 318].map((x) => <rect key={x} className="d2" x={x} y="44" width="22" height="14" rx="3" />)}
                <path className="zip" d="M40 60h380" />
                {/* Name tag, seen edge on */}
                <g transform="translate(158 54) rotate(-5)"><rect className="d0" width="96" height="38" rx="5" /></g>
            </g>
            <g className="contents">
                {packed.map(({ factor, x, y, w, h }, i) => {
                    const { feature, value } = factor;
                    const object = objectFor(feature);
                    const on = active === feature;
                    return (
                        <g
                            key={feature}
                            data-feature={feature}
                            className={`xo item ${value >= 0 ? 'up' : 'down'} ${on ? 'on' : i < named ? '' : 'faint'}`}
                            // Not on enter: things that slide under a resting pointer were not pointed at
                            onPointerMove={onActive && ((e) => e.pointerType === 'mouse' && (e.movementX || e.movementY) && onActive(feature))}
                            onPointerLeave={onActive && ((e) => e.pointerType === 'mouse' && onActive(undefined))}
                            onClick={onPick && (() => onPick(feature))}
                        >
                            <g className="thing" style={{ transform: `translate(${x - w / 2}px, ${y - h / 2}px) scale(${w / object.w})` }}>
                                <rect className="touch" x="-4" y="-4" width={object.w + 8} height={object.h + 8} />
                                {object.draw}
                            </g>
                            {on && <rect className="mark" x={x - w / 2 - 4} y={y - h / 2 - 4} width={w + 8} height={h + 8} rx="4" />}
                            {ranked && i < named && (
                                <g className="rank" transform={`translate(${x - w / 2 + 3} ${y - h / 2 + 3})`}>
                                    <circle r="11" />
                                    <text y="5" textAnchor="middle" fontSize="14.5" fontWeight="700">{i + 1}</text>
                                </g>
                            )}
                        </g>
                    );
                })}
            </g>
        </svg>
    );
});
