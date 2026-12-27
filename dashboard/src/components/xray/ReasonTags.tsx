import React, { useMemo } from 'react';
import type { Placed } from './pack';

interface ReasonTagsProps {
    packed: Placed[];
    /** Screen pixels per drawing unit, and where the bag's corner is */
    unit: number;
    left: number;
    top: number;
    width: number;
    height: number;
    active?: string;
    /** A changed thing keeps its name on screen, however small it gets */
    picked?: string;
    /** How many of the biggest reasons are named without asking */
    named?: number;
}

const TAG_H = 24;
export const points = (value: number, digits = 1) => `${value >= 0 ? '+' : '−'}${Math.abs(value * 100).toFixed(digits)}`;

/** The scanner's own boxes: they name the biggest reasons, or the one being pointed at */
export const ReasonTags: React.FC<ReasonTagsProps> = ({ packed, unit, left, top, width, height, active, picked, named = 3 }) => {
    const tags = useMemo(() => {
        const wanted = active ? packed.filter((p) => p.factor.feature === active) : [...packed].sort((a, b) => Number(b.factor.feature === picked) - Number(a.factor.feature === picked)).slice(0, named);
        const taken: { x: number; y: number; w: number }[] = [];
        const boxes = wanted.map((p) => {
            const half = { w: (p.w * unit) / 2 + 5, h: (p.h * unit) / 2 + 5 };
            return { p, x: left + p.x * unit - half.w, y: top + p.y * unit - half.h, w: half.w * 2, h: half.h * 2 };
        });
        return boxes.map((box) => {
            const text = `${box.p.factor.featureLabel} ${points(box.p.factor.value)}`;
            const w = text.length * (width < 400 ? 6.5 : 7) + 18;
            const clampX = (x: number) => Math.min(width - w - 6, Math.max(6, x));
            // Anywhere along the top or bottom edge, as long as the tag still touches its box
            const slides = Array.from({ length: 9 }, (_, i) => box.x + ((box.w - w) * i) / 4 * (box.w < w ? 1 : 0.5))
                .filter((x) => x < box.x + box.w - 12 && x + w > box.x + 12);
            const spots = [box.x, ...slides, box.x - 24, box.x + box.w - w + 24].flatMap((x) => [box.y - TAG_H, box.y + box.h].map((y) => ({ x: clampX(x), y })))
                .filter((s) => s.y > 4 && s.y < height - TAG_H - 4);
            // Take the spot that hides the least of the other tags and boxes, the first one if several do
            const cost = (s: { x: number; y: number }) =>
                taken.filter((t) => s.x < t.x + t.w + 4 && t.x < s.x + w + 4 && Math.abs(t.y - s.y) < TAG_H + 3).length * 10
                + boxes.filter((b) => b !== box && s.x < b.x + b.w && b.x < s.x + w && s.y < b.y + b.h && b.y < s.y + TAG_H).length;
            const spot = [...spots].sort((a, b) => cost(a) - cost(b))[0] ?? { x: clampX(box.x), y: 6 };
            taken.push({ ...spot, w });
            return { ...box, spot, w: box.w, up: box.p.factor.value >= 0 };
        });
    }, [packed, unit, left, top, width, height, active, picked, named]);

    return (
        <div className="tags" aria-hidden="true">
            {tags.map(({ p, x, y, w, h, spot, up }, i) => (
                <div key={p.factor.feature} className={up ? 'tag up' : 'tag down'} style={{ '--i': active ? 0 : i } as React.CSSProperties}>
                    <i style={{ left: x, top: y, width: w, height: h }} />
                    <span style={{ left: spot.x, top: spot.y }}>
                        {p.factor.featureLabel} <b>{points(p.factor.value)}</b>
                    </span>
                </div>
            ))}
        </div>
    );
};
