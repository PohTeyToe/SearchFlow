import React from 'react';
import type { UserRecommendation } from '../../types';
import { PlaceSticker } from './PlaceSticker';

interface RecommendationsListProps {
    recommendations: UserRecommendation[];
}

export const RecommendationsList: React.FC<RecommendationsListProps> = ({ recommendations }) => (
    <section>
        <h2>Recommended Destinations</h2>
        <p className="lead">From their own searches, then from what everyone looked for.</p>
        <ul className="places">
            {recommendations.map((rec) => (
                <li key={rec.destination}>
                    <PlaceSticker place={rec.destination} />
                    <p><b>{rec.destination}</b><span>{rec.reason}</span></p>
                </li>
            ))}
        </ul>
    </section>
);
