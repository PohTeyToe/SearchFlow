import React, { useRef, useState } from 'react';
import { motion, useInView } from 'framer-motion';
import { Card, CardHeader, CardContent } from '../ui/Card';
import { ScanLine } from '../effects/ScanLine';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import type { ScoreFactor } from '../../types';

interface ScoreBreakdownProps {
    factors: ScoreFactor[];
    baseValue: number;
    finalScore: number;
}

export const ScoreBreakdown: React.FC<ScoreBreakdownProps> = ({
    factors,
    baseValue,
    finalScore,
}) => {
    const ref = useRef<HTMLDivElement>(null);
    const inView = useInView(ref, { once: true, margin: '-40px' });
    const [scanDone, setScanDone] = useState(false);
    const reducedMotion = useReducedMotion();
    // The scan line never runs, so never finishes, with reduced motion
    const revealed = scanDone || reducedMotion;


    const sorted = [...factors].sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
    const maxAbsValue = Math.max(...sorted.map(s => Math.abs(s.value)), 0.01);


    return (
        <Card className="noise-overlay">
            <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 w-full">
                    <div>
                        <h3 className="text-lg font-semibold text-[var(--text-primary)]">
                            How the demo score works
                        </h3>
                        <p className="text-sm text-[var(--text-secondary)] mt-1">
                            The score uses activity rules for the last 60 days. It is not a prediction of booking cancellation.
                        </p>
                        <p className="text-sm text-[var(--text-muted)] mt-1">
                            Base: {(baseValue * 100).toFixed(0)} pts &rarr; Final: {(finalScore * 100).toFixed(0)} pts
                        </p>
                    </div>
                    <div className="flex items-center gap-4 text-xs text-[var(--text-secondary)]">
                        <span className="flex items-center gap-1.5">
                            <span className="w-3 h-3 rounded" style={{ background: 'rgba(16, 185, 129, 0.75)' }} />
                            Decreases score
                        </span>
                        <span className="flex items-center gap-1.5">
                            <span className="w-3 h-3 rounded" style={{ background: 'rgba(239, 68, 68, 0.75)' }} />
                            Increases score
                        </span>
                    </div>
                </div>
            </CardHeader>
            <CardContent>
                <div ref={ref} className="relative">
                    <ScanLine isActive={inView && !scanDone} onComplete={() => setScanDone(true)} />

                    <div className="space-y-2">
                        {sorted.map((sv, i) => {
                            const pct = (Math.abs(sv.value) / maxAbsValue) * 100;
                            const isPositive = sv.value >= 0;

                            return (
                                <div key={sv.feature} className="flex items-center gap-3 h-9">
                                    {/* Label column */}
                                    <div className="w-28 md:w-44 flex-shrink-0 text-right pr-2">
                                        <span className="block text-xs sm:text-sm leading-tight text-[var(--text-secondary)]">
                                            {sv.featureLabel}
                                        </span>
                                    </div>

                                    {/* Bar area - split center */}
                                    <div className="flex-1 flex items-center h-full">
                                        {/* Left half (decreases score) */}
                                        <div className="flex-1 flex justify-end">
                                            {!isPositive && (
                                                <motion.div
                                                    className="h-6 rounded-l-md"
                                                    style={{
                                                        background: 'rgba(16, 185, 129, 0.75)',
                                                        originX: 1,
                                                    }}
                                                    initial={{ width: 0 }}
                                                    animate={revealed ? { width: `${pct}%` } : { width: 0 }}
                                                    transition={{
                                                        delay: i * 0.06,
                                                        duration: 0.5,
                                                        type: 'spring',
                                                        stiffness: 80,
                                                        damping: 15,
                                                    }}
                                                />
                                            )}
                                        </div>

                                        {/* Center line */}
                                        <div className="w-px h-full bg-[var(--border-subtle)] flex-shrink-0" />

                                        {/* Right half (increases score) */}
                                        <div className="flex-1 flex justify-start">
                                            {isPositive && (
                                                <motion.div
                                                    className="h-6 rounded-r-md"
                                                    style={{
                                                        background: 'rgba(239, 68, 68, 0.75)',
                                                        originX: 0,
                                                    }}
                                                    initial={{ width: 0 }}
                                                    animate={revealed ? { width: `${pct}%` } : { width: 0 }}
                                                    transition={{
                                                        delay: i * 0.06,
                                                        duration: 0.5,
                                                        type: 'spring',
                                                        stiffness: 80,
                                                        damping: 15,
                                                    }}
                                                />
                                            )}
                                        </div>
                                    </div>

                                    {/* Value annotation */}
                                    <motion.span
                                        className={`w-16 flex-shrink-0 text-xs font-mono tabular-nums ${isPositive
                                            ? 'text-red-700 dark:text-red-500/90'
                                            : 'text-emerald-800 dark:text-emerald-500/90'}`}
                                        initial={{ opacity: 0 }}
                                        animate={revealed ? { opacity: 1 } : { opacity: 0 }}
                                        transition={{ delay: i * 0.06 + 0.4, duration: 0.3 }}
                                    >
                                        {sv.value > 0 ? '+' : ''}{Math.round(sv.value * 100)} pts
                                    </motion.span>
                                </div>
                            );
                        })}
                    </div>

                </div>
            </CardContent>
        </Card>
    );
};
