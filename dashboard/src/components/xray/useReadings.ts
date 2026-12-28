import { useCallback, useEffect, useRef, useState } from 'react';
import { explain, load, type BookingValues } from '../../model';
import { toReading, type Reading } from './reading';

interface Wanted {
    id: string;
    values: BookingValues;
    /** As it was booked. Its reading is kept apart, so nothing about the real booking is ever read off a changed one. */
    original: BookingValues;
}

/** A failure this fast is a hiccup worth one quiet second try. A slow one already used up the visitor's patience. */
const HICCUP = 5000;

/**
 * Keeps a reading for every wanted booking. While a slider moves only the newest position is asked for next,
 * and the last answer stays on screen until the new one arrives.
 */
export function useReadings(wanted: Wanted[]) {
    const [readings, setReadings] = useState<Map<string, Reading>>(new Map());
    const [originals, setOriginals] = useState<Map<string, Reading>>(new Map());
    const [failures, setFailures] = useState(0);
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const latest = useRef(new Map<string, { key: string; values: BookingValues; original: BookingValues }>());
    const known = useRef(new Set<string>());
    const asked = useRef(new Map<string, string>());
    const busy = useRef(new Set<string>());
    const alive = useRef(true);

    useEffect(() => {
        alive.current = true;
        return () => { alive.current = false; };
    }, []);

    const ask = useCallback(async (id: string) => {
        if (busy.current.has(id)) return;
        busy.current.add(id);
        const began = Date.now();
        try {
            let next = latest.current.get(id);
            while (alive.current && next && asked.current.get(id) !== next.key) {
                const { key, values, original } = next;
                // Also for a booking that comes back changed after a reload: what it is compared with has to be there first
                const first = !known.current.has(id);
                const about = first ? original : values;
                const answer = await explain(about).catch((error) => {
                    if (Date.now() - began > HICCUP) throw error;
                    return explain(about);
                });
                const reading = toReading(answer);
                if (first) known.current.add(id);
                const same = JSON.stringify(about) === key;
                if (same) asked.current.set(id, key);
                if (alive.current) {
                    if (first) setOriginals((old) => new Map(old).set(id, reading));
                    if (same) setReadings((old) => new Map(old).set(id, reading));
                }
                next = latest.current.get(id);
            }
        } catch {
            if (alive.current) setFailed(true);
        } finally {
            busy.current.delete(id);
        }
    }, []);

    const signature = wanted.map(({ id, values }) => id + JSON.stringify(values)).join('|');
    useEffect(() => {
        for (const { id, values, original } of wanted) {
            const key = JSON.stringify(values);
            latest.current.set(id, { key, values, original });
            void ask(id);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps -- the signature stands for the list
    }, [signature, attempt, ask]);

    const retry = useCallback(async () => {
        setFailed(false);
        try {
            await load();
            setAttempt((n) => n + 1);
            setFailures(0);
        } catch {
            setFailed(true);
            setFailures((n) => n + 1);
        }
    }, []);

    /** `stuck`: trying again did not help, so the page itself may be older than the files on the server */
    return { readings, originals, failed, stuck: failures > 0, retry };
}
