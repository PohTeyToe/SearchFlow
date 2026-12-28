import React, { useCallback, useLayoutEffect, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { MainLayout } from '../components/layout';
import { About } from '../components/hotel/About';
import { BookingCard } from '../components/hotel/BookingCard';
import type { Nights } from '../components/hotel/night';
import { Stage } from '../components/hotel/Stage';
import { YourHotel } from '../components/hotel/YourHotel';

export const HotelPage: React.FC = () => {
    const [params] = useSearchParams();
    const navigate = useNavigate();
    const { state, hash } = useLocation() as { state: { deep?: number } | null; hash: string };
    const [nights, setNights] = useState<Nights>();
    const booking = params.get('booking') ?? undefined;
    const sold = Number(params.get('sold')) || undefined;
    const twin = params.has('twin');
    const deep = state?.deep ?? 0;

    // index.html sets this before anything is drawn, so the page starts in the color of its sky
    useLayoutEffect(() => {
        document.documentElement.classList.add('at-hotel');
        return () => document.documentElement.classList.remove('at-hotel');
    }, []);

    // An open booking has an address, so Back closes it and a reload brings it back
    const open = useCallback((id: string, n: number) => navigate({ search: `?booking=${id}&sold=${n}`, hash }, { state: { deep: 1 } }), [navigate, hash]);
    const close = useCallback(() => {
        if (deep) navigate(-deep);
        else navigate({ search: '', hash }, { replace: true });
    }, [navigate, deep, hash]);
    const toTwin = useCallback((there: boolean) => {
        const search = `?booking=${booking}${sold ? `&sold=${sold}` : ''}`;
        if (there) navigate({ search: `${search}&twin`, hash }, { state: { deep: deep && deep + 1 } });
        else if (deep) navigate(-1);
        else navigate({ search, hash }, { replace: true });
    }, [navigate, booking, sold, deep, hash]);

    return (
        <MainLayout over origin={null}>
            <Stage booking={booking} sold={sold} onOpen={open} onClose={close} onNights={setNights}>
                {({ index, film, from }) => (
                    <BookingCard key={film.night[index].id} guest={film.night[index]} place={film.plan[index]} from={from} nights={nights} twin={twin} onTwin={toTwin} onClose={close} />
                )}
            </Stage>
            <YourHotel />
            <About />
        </MainLayout>
    );
};
