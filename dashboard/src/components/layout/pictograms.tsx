import React from 'react';

/** Sign pictures, one per page, in the sign's own two colours */
const PICTURES: Record<string, React.ReactNode> = {
    bag: <><path d="M16 15v-4a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v4" fill="none" stroke="currentColor" strokeWidth="4" /><rect x="5" y="15" width="38" height="26" rx="4" /></>,
    search: <><circle cx="20" cy="20" r="12" fill="none" stroke="currentColor" strokeWidth="5" /><path d="m29 29 13 13" stroke="currentColor" strokeWidth="7" /></>,
    people: <><circle cx="16" cy="13" r="7" /><path d="M5 43V31a11 11 0 0 1 22 0v12z" /><circle cx="35" cy="17" r="5.5" /><path d="M31 43h12V32a8 8 0 0 0-12-7z" /></>,
    belt: <><rect x="3" y="31" width="42" height="10" rx="5" /><rect x="8" y="17" width="13" height="11" rx="2" /><rect x="26" y="12" width="15" height="16" rx="2" /></>,
    stamp: <><path d="M17 5h14l-3 16h13v9H7v-9h13z" /><rect x="7" y="35" width="34" height="7" /></>,
    switch: <><rect x="4" y="9" width="40" height="13" rx="6.5" /><circle cx="37" cy="15.5" r="4" fill="var(--on-sign)" /><rect x="4" y="27" width="40" height="13" rx="6.5" /><circle cx="11" cy="33.5" r="4" fill="var(--on-sign)" /></>,
    lost: <><path d="M16 15v-4a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v4" fill="none" stroke="currentColor" strokeWidth="4" /><rect x="5" y="15" width="38" height="26" rx="4" /><path d="M20 24a4 4 0 1 1 5 4c-1 .5-1 1-1 2" fill="none" stroke="var(--on-sign)" strokeWidth="3" /><circle cx="24" cy="35" r="2" fill="var(--on-sign)" /></>,
};
export type Pictogram = 'bag' | 'search' | 'people' | 'belt' | 'stamp' | 'switch' | 'lost';

export const SignMark: React.FC<{ picture: Pictogram }> = ({ picture }) => (
    <span className="sign-mark" aria-hidden="true"><svg viewBox="0 0 48 48" fill="currentColor">{PICTURES[picture]}</svg></span>
);
