import React, { useCallback, useRef, useState } from 'react';
import { MainLayout } from '../components/layout';
import { HowGood } from '../components/xray/HowGood';
import { Scanner } from '../components/xray/Scanner';

export const ScannerPage: React.FC = () => {
    const [chance, setChance] = useState<number>();
    const about = useRef<HTMLDetailsElement>(null);
    const onRead = useCallback((read: number | undefined) => { if (read !== undefined) setChance(read); }, []);

    return (
        <MainLayout over origin={null}>
            <Scanner onRead={onRead} />
            <p className="small-print">
                Real past bookings from two hotels in Portugal. Data: Antonio et al., CC BY 4.0. <a href="#about" onClick={() => { if (about.current) about.current.open = true; }}>About</a>
            </p>
            <HowGood chance={chance} aboutRef={about} />
        </MainLayout>
    );
};
