import React from 'react';
import { objectFor } from './objects';
import { DAYS, HARDLY, saysOf, type Fact } from './contents';
import { drawnAt, inLines, LINE, type Shape } from './shape';
import { Sticker } from './stickers';

/** Main, shade, trim. No orange or blue: those mean something here. */
const COLORS = [
    ['#7B2B4A', '#5C1E37', '#F2E4C3'],
    ['#1F6350', '#164A3C', '#F2E4C3'],
    ['#EFE3C8', '#D6C6A2', '#7A3B2E'],
    ['#363B47', '#252932', '#C9CDD4'],
    ['#A32F2A', '#7E221F', '#F7E9CC'],
    ['#8FB8A8', '#6E9A89', '#2B3B36'],
];
type Style = 'trunk' | 'ribbed' | 'cabin';
const STYLES: Style[] = ['trunk', 'ribbed', 'cabin'];

const handle = (w: number, style: Style) => {
    const m = w / 2;
    return style === 'cabin' ? `M${m - 44} 48V22a10 10 0 0 1 10-10h68a10 10 0 0 1 10 10v26` : `M${m - 50} 50V34a18 18 0 0 1 18-18h64a18 18 0 0 1 18 18v16`;
};

interface CaseProps { place: number; shape: Shape }

/** What everyone can see */
export const BagOutside = React.memo(({ place, shape }: CaseProps) => {
    const [main, shade, trim] = COLORS[place % COLORS.length];
    const style = STYLES[place % STYLES.length];
    const { w, h, body } = shape;
    const { x, y, width, height } = body;
    const right = x + width;
    const bottom = y + height;
    const lid = y + height * 0.42;
    const straps = [x + width * 0.17, right - width * 0.17 - 28];

    return (
        <svg className="bag" viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
            <path d={handle(w, style)} fill="none" stroke={style === 'trunk' ? '#6B3A22' : style === 'cabin' ? '#8C929C' : '#23262D'} strokeWidth={style === 'cabin' ? 9 : 14} />
            {style === 'cabin'
                ? [x + 48, right - 48].map((cx) => <g key={cx}><circle cx={cx} cy={bottom + 2} r="12" fill="#17191E" /><circle cx={cx} cy={bottom + 2} r="4" fill="#8C929C" /></g>)
                : [x + 40, right - 66].map((fx) => <rect key={fx} x={fx} y={bottom - 4} width="26" height="16" rx="4" fill="#23262D" />)}
            <rect {...body} rx={style === 'trunk' ? 18 : 34} fill={main} />

            {style === 'trunk' && (
                <>
                    <path d={`M${x} ${lid}h${width}v10h${-width}z`} fill={shade} />
                    {straps.map((sx) => (
                        <g key={sx}>
                            <rect x={sx} y={y} width="28" height={height} fill="#8A5230" />
                            <path d={`M${sx + 5} ${y}V${bottom}M${sx + 23} ${y}V${bottom}`} stroke="#C08A5A" strokeWidth="1.6" strokeDasharray="6 5" />
                            <rect x={sx - 5} y={lid + 14} width="38" height="28" rx="5" fill="none" stroke="#D9B65D" strokeWidth="6" />
                            <path d={`M${sx + 14} ${lid + 14}v18`} stroke="#D9B65D" strokeWidth="5" />
                        </g>
                    ))}
                    {/* Leather corners */}
                    {[[1, 1], [-1, 1], [1, -1], [-1, -1]].map(([sx, sy]) => (
                        <g key={`${sx}${sy}`} transform={`translate(${sx > 0 ? x : right} ${sy > 0 ? y : bottom}) scale(${sx} ${sy})`}>
                            <path d="M0 52V18A18 18 0 0 1 18 0h34C50 28 28 50 0 52z" fill="#8A5230" />
                            <circle cx="15" cy="15" r="3.4" fill="#D9B65D" />
                        </g>
                    ))}
                </>
            )}
            {style === 'ribbed' && (
                <>
                    {ribs(shape).map((rx) => <rect key={rx} x={rx - 5} y={y + 12} width="10" height={height - 24} rx="5" fill={shade} />)}
                    <path d={`M${x} ${lid + 14}h${width}v10h${-width}z`} fill={shade} />
                    {straps.map((sx) => (
                        <g key={sx}>
                            <rect x={sx} y={lid + 2} width="36" height="34" rx="6" fill="#C9CDD4" />
                            <rect x={sx + 8} y={lid + 9} width="20" height="13" rx="3" fill="#8C929C" />
                        </g>
                    ))}
                </>
            )}
            {style === 'cabin' && (
                <>
                    <rect x={x + 18} y={y + 18} width={width - 36} height={height - 36} rx="22" fill="none" stroke={shade} strokeWidth="9" />
                    <path d={`M${x + 38} ${bottom - 72}h${width - 76}v38a16 16 0 0 1-16 16H${x + 54}a16 16 0 0 1-16-16z`} fill={shade} />
                    <path d={`M${x + 38} ${bottom - 72}h${width - 76}`} stroke={trim} strokeWidth="3" strokeDasharray="5 3" />
                    <rect x={x + 66} y={bottom - 76} width="22" height="9" rx="3" fill={trim} />
                </>
            )}
            {/* Light from above */}
            <path d={`M${x + 28} ${y + 7}h${width - 56}`} stroke="#fff" strokeOpacity=".28" strokeWidth="4" strokeLinecap="round" />
            <g transform={h > w ? `translate(96 ${bottom - height * 0.2}) rotate(-8) scale(1.1)` : `translate(${x + width * 0.56} ${bottom - 60}) rotate(-8) scale(1.12)`}><Sticker which={place} /></g>
        </svg>
    );
});

const ribs = ({ body: { x, width } }: Shape) => {
    const count = Math.round(width / 30) - 1;
    return Array.from({ length: count }, (_, i) => x + (width / (count + 1)) * (i + 1));
};

interface FactProps {
    fact: Fact;
    shape: Shape;
    index: number;
    days: number;
    /** It has come through. Before that it is only a shape. */
    shown: boolean;
    /** Another date is tried, and this is not the calendar */
    quiet: boolean;
}

/** One thing: its drawing, its name, and in words what it does to the chance of canceling */
const FactInside: React.FC<FactProps> = ({ fact, shape: { slots, text: size }, index, days, shown, quiet }) => {
    const { id, label, value, equal } = fact;
    const { x, foot, letters } = slots[index];
    const { scale, w, h } = drawnAt(fact, slots[index], days);
    const lines = [...inLines(label, letters), ...inLines(saysOf(fact), letters)];
    const named = inLines(label, letters).length;
    return (
        <g data-fact={id} className={`xo item ${!shown || quiet || equal || Math.abs(value) < HARDLY ? '' : value > 0 ? 'up' : 'down'} ${shown ? '' : 'coming'} ${quiet ? 'quiet' : equal ? 'equal' : ''}`}>
            {/* It stands on its name, whatever its size */}
            <g className="drawing" style={{ transform: `translate(${x - w / 2}px, ${foot - h}px) scale(${scale})` }}>{objectFor(id).draw}</g>
            {lines.map((text, i) => (
                <text key={i} className={i < named ? 'name' : 'effect'} x={x} y={foot + 4 + size * (0.85 + i * LINE)} textAnchor="middle" fontSize={size}>{text}</text>
            ))}
        </g>
    );
};

interface BagInsideProps extends CaseProps {
    facts?: Fact[];
    /** Booked ahead, for the size of the calendar */
    days?: number;
    /** Another date than the one that was booked */
    invented?: boolean;
    /** How many have come through the scanner */
    through?: number;
    children?: React.ReactNode;
}

/** What the scanner sees: the outline of the same case, and in it what counts */
export const BagInside = React.memo(({ place, shape, facts = [], days = 0, invented = false, through = Infinity, children }: BagInsideProps) => {
    const style = STYLES[place % STYLES.length];
    const { w, h, body } = shape;
    const { x, y, width, height } = body;
    return (
        <svg className="bag" viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
            <g className="xo shell">
                <path className="ln" strokeWidth="9" d={handle(w, style)} />
                <rect className="d0" {...body} rx={style === 'trunk' ? 18 : 34} />
                <rect className="ln" x={x + 9} y={y + 9} width={width - 18} height={height - 18} rx={style === 'trunk' ? 11 : 26} />
            </g>
            {facts.map((fact, i) => <FactInside key={fact.id} fact={fact} days={days} shape={shape} index={i} shown={fact.equal || i < through} quiet={invented && fact.id !== DAYS} />)}
            {children}
        </svg>
    );
});

/** The paper tag on the case: how long before the stay it was booked */
export const BagTag = React.memo(({ days }: { days: number }) => (
    <svg className="tag" viewBox="-50 -8 100 126" aria-hidden="true">
        <path className="tag-string" d="M0 0C-5 8-4 14 0 22" />
        <path className="tag-paper" d="M-28 12h56l18 18v76a8 8 0 0 1-8 8h-76a8 8 0 0 1-8-8V30z" />
        <circle className="tag-hole" cy="24" r="6" />
        <text y="46" textAnchor="middle" fontSize="14">booked</text>
        <text y="83" textAnchor="middle" fontSize="44" fontWeight="700" letterSpacing="-.04em">{days}</text>
        <text y="102" textAnchor="middle" fontSize="14">{days === 1 ? 'day ahead' : 'days ahead'}</text>
    </svg>
));
