import { useCallback, useEffect, useRef, useState } from 'react';
import { explain, load, type BookingValues } from '../../model';
import { toReading, type Reading } from './reading';

interface Wanted {
    id: string;
    values: BookingValues;
}

/**
 * Keeps a reading for every wanted booking. While a slider moves only the newest position is asked for next,
 * and the last answer stays on screen until the new one arrives.
 */
export function useReadings(wanted: Wanted[]) {
    const [readings, setReadings] = useState<Map<string, Reading>>(new Map());
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const latest = useRef(new Map<string, { key: string; values: BookingValues }>());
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
        try {
            let next = latest.current.get(id);
            while (alive.current && next && asked.current.get(id) !== next.key) {
                const { key, values } = next;
                const reading = toReading(await explain(values));
                asked.current.set(id, key);
                if (alive.current) setReadings((old) => new Map(old).set(id, reading));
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
        for (const { id, values } of wanted) {
            latest.current.set(id, { key: JSON.stringify(values), values });
            void ask(id);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps -- the signature stands for the list
    }, [signature, attempt, ask]);

    const retry = useCallback(async () => {
        setFailed(false);
        try {
            await load();
            setAttempt((n) => n + 1);
        } catch {
            setFailed(true);
        }
    }, []);

    return { readings, failed, retry };
}
