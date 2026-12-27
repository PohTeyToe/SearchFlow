import React from 'react';
import { churnRiskLevel, cn } from '../../utils';

/** Orange and blue as everywhere: high scores were raised, low ones lowered */
const COLORS = {
    low: 'bg-blue-500/10 text-blue-800 dark:text-blue-300',
    medium: 'bg-gray-500/10 text-gray-700 dark:text-gray-300',
    high: 'bg-orange-500/10 text-orange-800 dark:text-orange-300',
};

export const ChurnBadge: React.FC<{ probability: number }> = ({ probability }) => (
    <span className={cn('inline-flex rounded-sm px-2 py-1 text-[15px] font-bold tabular-nums whitespace-nowrap', COLORS[churnRiskLevel(probability)])}>
        {Math.round(probability * 100)} pts
    </span>
);
