import React from 'react';
import { Link } from 'react-router-dom';
import type { User } from '../../types';
import { formatRelativeTime } from '../../utils';
import { ScoreBreakdown } from './ScoreBreakdown';
import { ScoreExplanation } from './ScoreExplanation';
import { SEGMENT_LABELS } from './segments';

/** One person's score, opened beside or below their row */
export const BagReport: React.FC<{ user: User }> = ({ user }) => {
    const { score, baseValue, topFactors } = user.riskScore;
    return (
        <article className="report" aria-label={`Demo score of ${user.userId}`}>
            <header>
                <p>
                    <strong>Bag of {user.userId}</strong>
                    <span>{SEGMENT_LABELS[user.segment]} segment · last active {formatRelativeTime(user.lastActive)}</span>
                </p>
                <p className="report-score"><strong>{Math.round(score * 100)}</strong><span>pts demo score</span></p>
            </header>
            <div>
                <ScoreBreakdown factors={topFactors} baseValue={baseValue} finalScore={score} userId={user.userId} />
                <ScoreExplanation key={user.userId} factors={topFactors} />
                <Link className="button" to={`/users/${user.userId}`}>Full profile of {user.userId}</Link>
            </div>
        </article>
    );
};
