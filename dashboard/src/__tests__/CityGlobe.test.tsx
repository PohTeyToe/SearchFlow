import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { fireEvent, render } from '@testing-library/react';
import CityGlobe from '../components/globe/CityGlobe';

const { update } = vi.hoisted(() => ({ update: vi.fn() }));
vi.mock('cobe', () => ({ default: () => ({ update, destroy: vi.fn() }) }));

let report: (...visible: boolean[]) => void;
let disconnect: ReturnType<typeof vi.fn>;
let frames: Map<number, FrameRequestCallback>;

/** Runs `count` animation frames and returns how many of them drew the globe */
function drawsIn(count: number) {
    update.mockClear();
    for (let i = 0; i < count; i++) {
        const due = [...frames.values()];
        frames.clear();
        due.forEach((callback) => callback(0));
    }
    return update.mock.calls.length;
}

beforeEach(() => {
    frames = new Map();
    let id = 0;
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { frames.set(++id, callback); return id; });
    vi.stubGlobal('cancelAnimationFrame', (frame: number) => frames.delete(frame));
    disconnect = vi.fn();
    vi.stubGlobal('IntersectionObserver', class {
        constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
            report = (...visible) => callback(visible.map((isIntersecting) => ({ isIntersecting })));
        }
        observe() {}
        disconnect = disconnect;
    });
});
afterEach(() => vi.unstubAllGlobals());

describe('CityGlobe', () => {
    it('draws only while it is in view', () => {
        const { unmount } = render(<CityGlobe />);
        expect(drawsIn(3)).toBe(0);
        report(true);
        expect(drawsIn(3)).toBe(3);
        report(true); // a second report must not start a second loop
        expect(drawsIn(3)).toBe(3);
        report(false);
        expect(drawsIn(3)).toBe(0);
        report(false, true); // the newest entry counts
        expect(drawsIn(3)).toBe(3);
        unmount();
        expect(disconnect).toHaveBeenCalledOnce();
        expect(drawsIn(3)).toBe(0);
    });

    it('stops drawing once it has come to rest, and draws again while it is dragged', () => {
        const { container } = render(<CityGlobe />);
        report(true);
        drawsIn(1000);
        expect(drawsIn(5)).toBe(0);
        const canvas = container.querySelector('canvas')!;
        fireEvent.pointerDown(canvas, { clientX: 0 });
        expect(drawsIn(5)).toBe(5);
        fireEvent.pointerUp(canvas);
        drawsIn(3);
        expect(drawsIn(5)).toBe(0);
    });
});
