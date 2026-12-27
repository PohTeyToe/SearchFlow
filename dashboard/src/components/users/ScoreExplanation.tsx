import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ChevronDown, Lightbulb } from 'lucide-react';
import type { ScoreFactor } from '../../types';

export const ScoreExplanation: React.FC<{ factors: ScoreFactor[] }> = ({ factors }) => {
    const [isOpen, setIsOpen] = useState(false);
    const explanation = factors.map(f =>
        `${f.featureLabel} ${f.value < 0 ? 'subtracts' : 'adds'} ${Math.round(Math.abs(f.value * 100))} pts.`
    ).join(' ');

    return (
        <div className="mt-2">
            <button
                aria-expanded={isOpen}
                onClick={() => setIsOpen(prev => !prev)}
                className="flex items-center gap-2 text-sm text-[var(--accent)] hover:underline transition-colors"
            >
                <Lightbulb className="w-4 h-4" />
                What does this mean?
                <ChevronDown
                    className="w-3.5 h-3.5 transition-transform duration-200"
                    style={{ transform: isOpen ? 'rotate(180deg)' : undefined }}
                />
            </button>

            <AnimatePresence>
                {isOpen && (
                    <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.25, ease: 'easeInOut' }}
                        className="overflow-hidden"
                    >
                        <div className="mt-3 p-4 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] text-sm text-[var(--text-secondary)] leading-relaxed">
                            The demo starts at 40 pts. Each full day away adds 1 pt, up to 45 pts.
                            Searches without a click adjust the score from −15 pts (none) to +15 pts (all).
                            A high demo score starts at 70 pts. The segment has no effect.
                            <p className="mt-2">{explanation}</p>
                        </div>
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    );
};
