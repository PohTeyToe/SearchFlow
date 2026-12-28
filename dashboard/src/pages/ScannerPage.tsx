import React, { startTransition, useCallback, useLayoutEffect, useRef, useState } from 'react';
import { MainLayout } from '../components/layout';
import { HowGood } from '../components/xray/HowGood';
import { Scanner, type LastRead } from '../components/xray/Scanner';

// The staircase follows when there is time. The belt never waits for it, and is not drawn again for it.
const Belt = React.memo(Scanner);
const Stairs = React.memo(HowGood);

export const ScannerPage: React.FC = () => {
    const [read, setRead] = useState<LastRead>();
    const onRead = useCallback((next: LastRead | undefined) => startTransition(() => setRead(next)), []);
    const about = useRef<HTMLDetailsElement>(null);

    // index.html sets this before anything is drawn, so the page starts as dark as it stays
    useLayoutEffect(() => {
        document.documentElement.classList.add('at-belt');
        return () => document.documentElement.classList.remove('at-belt');
    }, []);

    return (
        <MainLayout over origin={null}>
            <Belt onRead={onRead} />
            <p className="small-print">
                Real past bookings from two hotels in Portugal. Data: Antonio et al., CC BY 4.0. <a href="#about" onClick={() => { if (about.current) about.current.open = true; }}>About</a>
            </p>
            <Stairs read={read} aboutRef={about} />
        </MainLayout>
    );
};
