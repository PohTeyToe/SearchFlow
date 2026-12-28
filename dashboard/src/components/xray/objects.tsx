import React from 'react';

/**
 * One thing to pack for every feature the booking model looks at, drawn the way a baggage scanner sees it:
 * d1 lets most of the rays through, d3 almost none, and `ln` is an edge. The colour comes from the parent.
 */
export interface PackedObject {
    w: number;
    h: number;
    draw: React.ReactNode;
}

const calendar: PackedObject = {
    w: 100, h: 94, draw: (
        <>
            <rect className="d1" x="4" y="12" width="92" height="78" rx="8" />
            <path className="d2" d="M4 34V20a8 8 0 0 1 8-8h76a8 8 0 0 1 8 8v14z" />
            {[24, 45, 66].map((x) => <rect key={x} className="d3" x={x} y="4" width="8" height="19" rx="4" />)}
            {[0, 1, 2, 3, 4].flatMap((c) => [0, 1, 2].map((r) => (
                <rect key={`${c}${r}`} className={c === 3 && r === 1 ? 'd3' : 'd2 thin'} x={13 + c * 15.5} y={42 + r * 15} width="11" height="10" rx="2" />
            )))}
            <circle className="ln" cx="65" cy="62" r="11" />
        </>
    ),
};

const alarmClock: PackedObject = {
    w: 92, h: 104, draw: (
        <>
            <path className="d2" d="M8 30A19 19 0 0 1 38 12z" />
            <path className="d2" d="M84 30A19 19 0 0 0 54 12z" />
            <path className="ln" d="M46 16V6M40 5h12M20 92l-9 9M72 92l9 9" />
            <circle className="d1" cx="46" cy="58" r="40" />
            <circle className="ln" cx="46" cy="58" r="33" />
            <circle className="gear" cx="37" cy="67" r="13" />
            <circle className="d2" cx="37" cy="67" r="9" />
            <circle className="gear" cx="60" cy="61" r="8" />
            <circle className="d3" cx="60" cy="61" r="3" />
            <path className="hv" d="M46 58V34M46 58l15-9" />
            <circle className="d3" cx="46" cy="58" r="4" />
        </>
    ),
};

const priceTag: PackedObject = {
    w: 116, h: 66, draw: (
        <>
            <path className="d1" d="M4 33 27 7a8 8 0 0 1 6-3h73a7 7 0 0 1 7 7v44a7 7 0 0 1-7 7H33a8 8 0 0 1-6-3z" />
            <circle className="d3 ring" cx="25" cy="33" r="7" />
            <path className="ln" d="M25 33C10 26 6 12 14 3" />
            <path className="hv" d="M70 20a14 14 0 1 0 0 26M44 29h19M44 37h17" />
            <path className="ln" d="M82 16v34M87 16v34M91 16v34M97 16v34M101 16v34" />
        </>
    ),
};

const roomKey: PackedObject = {
    w: 122, h: 56, draw: (
        <>
            <path className="d1" d="M4 28 20 6h28l14 22-14 22H20z" />
            <path className="ln" d="M12 28 24 12h20l10 16-10 16H24z" />
            <path className="hv" d="M27 21h5v14M40 21h-4v6h5v8h-5" />
            <circle className="ln" cx="66" cy="28" r="9" />
            <circle className="d3 ring" cx="82" cy="28" r="10" />
            <path className="d3" d="M91 25h28v11h-6v-5h-5v7h-6v-7H91z" />
        </>
    ),
};

const tornTicket: PackedObject = {
    w: 118, h: 66, draw: (
        <>
            <g transform="rotate(-5 30 34)">
                <path className="d1" d="M6 10h46l-6 9 8 8-9 9 9 9-7 11H6V42a8 8 0 0 0 0-16z" />
                <path className="ln" d="M16 22h22M16 31h16M16 40h20" />
            </g>
            <g transform="rotate(6 88 32)">
                <path className="d1" d="M66 9h47v16a8 8 0 0 0 0 16v15H62l7-11-9-9 9-9-8-8z" />
                <path className="ln thin" strokeDasharray="4 4" d="M98 12v42" />
                <path className="hv" d="m76 24 14 15M90 24 76 39" />
            </g>
        </>
    ),
};

const camera: PackedObject = {
    w: 112, h: 82, draw: (
        <>
            <path className="d2" d="M38 16 44 4h26l6 12z" />
            <rect className="d1" x="4" y="15" width="104" height="63" rx="9" />
            <rect className="d2" x="10" y="26" width="15" height="42" rx="4" />
            <path className="ln" d="M10 35h15M10 59h15M25 32h64M25 62h64" />
            <circle className="d2" cx="58" cy="47" r="25" />
            <circle className="ln" cx="58" cy="47" r="18" />
            <circle className="d3" cx="58" cy="47" r="10" />
            <rect className="d3" x="90" y="23" width="11" height="8" rx="2" />
            <rect className="d3" x="12" y="9" width="13" height="7" rx="2" />
        </>
    ),
};

const pencil: PackedObject = {
    w: 150, h: 26, draw: (
        <>
            <path className="d3" d="M14 5H9a5 5 0 0 0-5 5v6a5 5 0 0 0 5 5h5z" />
            <rect className="d2" x="14" y="4" width="16" height="18" />
            <path className="ln" d="M19 4v18M25 4v18" />
            <path className="d1" d="M30 4h88l28 9-28 9H30z" />
            <path className="hv" d="M30 13h114" />
            <path className="ln thin" d="M118 4v18" />
        </>
    ),
};

const serviceBell: PackedObject = {
    w: 104, h: 76, draw: (
        <>
            <rect className="d3" x="46" y="4" width="12" height="11" rx="4" />
            <path className="d2" d="M10 58a42 42 0 0 1 84 0z" />
            <path className="ln" d="M20 58a32 32 0 0 1 64 0M52 15v26" />
            <circle className="d3" cx="52" cy="45" r="6" />
            <path className="ln" d="m52 45 15 8" />
            <rect className="d3" x="4" y="59" width="96" height="12" rx="6" />
        </>
    ),
};

const hourglass: PackedObject = {
    w: 66, h: 104, draw: (
        <>
            <rect className="d3" x="4" y="4" width="58" height="9" rx="3" />
            <rect className="d3" x="4" y="91" width="58" height="9" rx="3" />
            <path className="ln" d="M10 13v78M56 13v78" />
            <path className="d1" d="M15 13h36c0 22-13 28-14 39 1 11 14 17 14 39H15c0-22 13-28 14-39-1-11-14-17-14-39z" />
            <path className="d2" d="M22 31h22c-3 8-9 13-11 19-2-6-8-11-11-19z" />
            <path className="d3" d="M17 90c2-10 10-15 16-19 6 4 14 9 16 19z" />
            <path className="ln" d="M33 48v26" />
        </>
    ),
};

const flipFlops: PackedObject = {
    w: 90, h: 96, draw: (
        <>
            {[-1, 1].map((s) => (
                <g key={s} transform={`translate(${s < 0 ? 23 : 67} 48) scale(${s} 1) rotate(5)`}>
                    <path className="d1" d="M-4-43c13-2 21 9 20 23-1 12-5 17-4 30 1 15-1 32-14 33-14 0-17-15-15-30 2-14-4-19-5-32-1-14 6-23 18-24z" />
                    <path className="ln thin" d="M-3-37c9-2 15 7 14 18-1 11-5 16-4 28 1 14 0 27-9 28-9 0-11-12-10-26 1-13-4-18-4-29 0-11 4-18 13-19z" />
                    <path className="hv" d="M2-24C-2-14-10-8-15 2M2-24c3 9 8 13 11 24" />
                    <circle className="d3" cx="2" cy="-24" r="4" />
                </g>
            ))}
        </>
    ),
};

const piggyBank: PackedObject = {
    w: 116, h: 88, draw: (
        <>
            <path className="ln" d="M12 40C2 40 2 28 9 28s5 8 0 8" />
            <path className="d2" d="M28 66h15v18H28zM70 66h15v18H70z" />
            <path className="d1" d="M54 14c17-1 27 4 33 12l12-7-2 17c4 4 6 8 6 8h9v17h-9c-8 14-24 18-45 17-27 0-46-11-46-32 0-20 18-31 42-32z" />
            <path className="hv" d="M44 17h20" />
            {[[36, 58, 9], [52, 64, 9], [68, 60, 9], [45, 47, 8], [61, 46, 8]].map(([x, y, r]) => (
                <circle key={x} className="d3 coin" cx={x} cy={y} r={r} />
            ))}
            <circle className="d3" cx="90" cy="38" r="3" />
        </>
    ),
};

const phone: PackedObject = {
    w: 58, h: 104, draw: (
        <>
            <rect className="d1" x="4" y="4" width="50" height="96" rx="9" />
            <rect className="ln thin" x="8" y="9" width="42" height="86" rx="5" />
            <rect className="d2" x="12" y="45" width="24" height="45" rx="3" />
            <path className="ln" d="M18 45v-4h12v4M40 20v66M44 34v52M12 38h28" />
            <rect className="d3" x="12" y="14" width="13" height="13" rx="4" />
            <rect className="d3" x="31" y="15" width="13" height="10" rx="1" />
            <rect className="d3" x="39" y="66" width="9" height="13" rx="1" />
            <circle className="ln thin" cx="24" cy="67" r="8" />
        </>
    ),
};

const passport: PackedObject = {
    w: 76, h: 100, draw: (
        <>
            <rect className="d1" x="4" y="4" width="68" height="92" rx="7" />
            <path className="d1" d="M9 8h58v84H9z" />
            <circle className="d2" cx="38" cy="42" r="20" />
            <path className="ln" d="M18 42h40M38 22c-13 11-13 29 0 40M38 22c13 11 13 29 0 40M22 31h32M22 53h32" />
            <path className="hv" d="M22 14h32M27 74h22" />
            <rect className="d3" x="31" y="81" width="14" height="8" rx="2" />
        </>
    ),
};

const sunglasses: PackedObject = {
    w: 122, h: 54, draw: (
        <>
            <path className="hv" d="M10 13C22 2 76 6 88 22M112 13C100 2 46 6 34 22" />
            <path className="d2" d="M6 14h46c4 18-6 35-23 35S3 32 6 14z" />
            <path className="d2" d="M70 14h46c3 18-6 35-23 35S66 32 70 14z" />
            <path className="ln" d="M13 20h32c1 12-6 22-16 22s-17-10-16-22zM77 20h32c1 12-6 22-16 22s-17-10-16-22z" />
            <path className="hv" d="M52 17q9-6 18 0" />
        </>
    ),
};

const magnifier: PackedObject = {
    w: 100, h: 92, draw: (
        <>
            <path className="d3" d="m62 60 30 24a5 5 0 0 1-7 7L56 66z" transform="translate(-1 -3)" />
            <circle className="d1" cx="40" cy="40" r="34" />
            <circle className="d3 ring" cx="40" cy="40" r="34" />
            <path className="ln" d="M20 40a20 20 0 0 1 20-20" />
        </>
    ),
};

/** A wash bag, for all that is too small to name */
const washBag: PackedObject = {
    w: 108, h: 84, draw: (
        <>
            <path className="d1" d="M10 26h88l6 46a8 8 0 0 1-8 8H12a8 8 0 0 1-8-8z" />
            <path className="d2" d="M14 12h80a6 6 0 0 1 6 6v8H8v-8a6 6 0 0 1 6-6z" />
            <path className="hv" d="M16 19h66" />
            <rect className="d3" x="80" y="14" width="13" height="10" rx="3" />
            <path className="ln" d="M28 72V48h10v24M52 72V42l5-6 5 6v30M76 72V52h12v20" />
        </>
    ),
};

const parcel: PackedObject = {
    w: 90, h: 80, draw: (
        <>
            <rect className="d1" x="4" y="4" width="82" height="72" rx="4" />
            <path className="ln" d="M4 28h82M45 4v72" />
        </>
    ),
};

const OBJECTS: Record<string, PackedObject> = {
    lead_time: calendar,
    total_stay_nights: alarmClock,
    adr: priceTag,
    is_repeated_guest: roomKey,
    previous_cancellations: tornTicket,
    previous_bookings_not_canceled: camera,
    booking_changes: pencil,
    total_of_special_requests: serviceBell,
    days_in_waiting_list: hourglass,
    guests_total: flipFlops,
    deposit_type_encoded: piggyBank,
    market_segment_encoded: phone,
    customer_type_encoded: passport,
    weekend_stay_ratio: sunglasses,

    rest: washBag,

    // The three rules behind a traveler's demo score
    segment: passport,
    inactivity: hourglass,
    unclicked: magnifier,
};

/** A feature the drawings do not know yet travels as a parcel */
export const objectFor = (feature: string): PackedObject => OBJECTS[feature] ?? parcel;

/** The same drawing as a small picture beside a label */
export const ObjectIcon = React.memo(({ feature, up, size = 30 }: { feature: string; up: boolean; size?: number }) => {
    const { w, h, draw } = objectFor(feature);
    const side = Math.max(w, h);
    return (
        <svg
            className={`xo icon ${up ? 'up' : 'down'}`}
            width={size}
            height={size}
            viewBox={`${(w - side) / 2} ${(h - side) / 2} ${side} ${side}`}
            aria-hidden="true"
        >
            {draw}
        </svg>
    );
});
