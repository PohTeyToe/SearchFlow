import React, { useLayoutEffect, useRef, useState } from 'react';
import { MainLayout } from '../components/layout';
import { HowGood } from '../components/xray/HowGood';
import { Scanner, type LastRead } from '../components/xray/Scanner';

export const ScannerPage: React.FC = () => {
    const [read, setRead] = useState<LastRead>();
    const about = useRef<HTMLDetailsElement>(null);

    // index.html sets this before anything is drawn, so the page starts as dark as it stays
    useLayoutEffect(() => {
        document.documentElement.classList.add('at-belt');
        return () => document.documentElement.classList.remove('at-belt');
    }, []);

    return (
        <MainLayout over origin={null}>
            <Scanner onRead={setRead} />
            <p className="small-print">
                Real past bookings from two hotels in Portugal. Data: Antonio et al., CC BY 4.0. <a href="#about" onClick={() => { if (about.current) about.current.open = true; }}>About</a>
            </p>
            <HowGood read={read} aboutRef={about} />
        </MainLayout>
    );
};
