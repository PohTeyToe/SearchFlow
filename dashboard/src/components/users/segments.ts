import type { UserSegment2 } from '../../types';

export const SEGMENT_LABELS: Record<UserSegment2, string> = {
    high_value: 'High Value',
    at_risk: 'Inactive',
    new_user: 'New User',
    regular: 'Regular',
    abandoned_search: 'Abandoned',
};

/** The rules behind the segments, in the order they are checked */
export const SEGMENT_RULES: Record<UserSegment2, string> = {
    high_value: 'Booked for more than $500 in the last 60 days, at an assumed $450 a booking.',
    new_user: 'Seen for the first time in the last 7 days.',
    at_risk: 'Booked before, and away for more than 30 days.',
    abandoned_search: 'Searched in the last 2 days without booking.',
    regular: 'Everyone else.',
};
