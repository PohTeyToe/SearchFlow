import React, { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { ScoreFactor } from '../../types';

export const ScoreExplanation: React.FC<{ factors: ScoreFactor[] }> = ({ factors }) => {
    const [isOpen, setIsOpen] = useState(false);
    const explanation = factors.map(f =>
        `${f.featureLabel} ${f.value < 0 ? 'subtracts' : 'adds'} ${Math.round(Math.abs(f.value * 100))} pts.`
    ).join(' ');

    return (
        <div className="explain">
            <button type="button" aria-expanded={isOpen} onClick={() => setIsOpen(prev => !prev)}>
                What does this mean? <ChevronDown style={{ rotate: isOpen ? '180deg' : undefined }} />
            </button>
            {isOpen && (
                <div>
                    The demo starts at 40 pts. Each full day away adds 1 pt, up to 45 pts.
                    Searches without a click adjust the score from −15 pts (none) to +15 pts (all).
                    A high demo score starts at 70 pts. The segment has no effect.
                    <p>{explanation}</p>
                </div>
            )}
        </div>
    );
};
