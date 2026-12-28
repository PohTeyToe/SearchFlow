import React, { startTransition, useCallback, useLayoutEffect, useRef, useState } from 'react';
import { MainLayout } from '../components/layout';
import { HowGood } from '../components/xray/HowGood';
import { Scanner } from '../components/xray/Scanner';

// The staircase follows when there is time. The belt never waits for it, and is not drawn again for it.
const Belt = React.memo(Scanner);
const Stairs = React.memo(HowGood);

export const ScannerPage: React.FC = () => {
    const [chance, setChance] = useState<number>();
    const onRead = useCallback((read: number | undefined) => startTransition(() => setChance(read)), []);
    const about = useRef<HTMLDetailsElement>(null);
    const onAbout = useCallback(() => { if (about.current) about.current.open = true; }, []);

    // index.html sets this before anything is drawn, so the page starts as dark as it stays
    useLayoutEffect(() => {
        document.documentElement.classList.add('at-belt');
        return () => document.documentElement.classList.remove('at-belt');
    }, []);

    return (
        <MainLayout over origin={null}>
            <Belt onRead={onRead} onAbout={onAbout} />
            <Stairs chance={chance} aboutRef={about} />
        </MainLayout>
    );
};
