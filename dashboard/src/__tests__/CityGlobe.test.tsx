import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render } from '@testing-library/react';
import CityGlobe from '../components/globe/CityGlobe';
import { useThemeStore } from '../stores';

const { update, maps } = vi.hoisted(() => ({ update: vi.fn(), maps: [] as HTMLImageElement[] }));
vi.mock('cobe', () => ({
    default: (canvas: HTMLCanvasElement) => {
        // Like the real one, it moves the canvas into a wrapper of its own and leaves it there
        const wrapper = document.createElement('div');
        canvas.parentElement!.insertBefore(wrapper, canvas);
        wrapper.append(canvas);
        maps.push(new Image());
        return { update, destroy: vi.fn() };
    },
}));

let report: (...visible: boolean[]) => void;
let disconnect: ReturnType<typeof vi.fn>;
let frames: Map<number, FrameRequestCallback>;
let clock: number;

/** Runs `count` animation frames, `ms` apart, and returns how many of them drew the globe */
function drawsIn(count: number, ms = 1000 / 60) {
    update.mockClear();
    for (let i = 0; i < count; i++) {
        const due = [...frames.values()];
        frames.clear();
        clock += ms;
        due.forEach((callback) => callback(clock));
    }
    return update.mock.calls.length;
}

beforeEach(() => {
    frames = new Map();
    clock = 1000;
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

    it('turns for ten seconds by the clock, also on a machine that draws only eight frames a second', () => {
        const { unmount } = render(<CityGlobe />);
        report(true);
        const drawn = drawsIn(1000, 125);
        expect(drawn).toBeGreaterThan(75);
        expect(drawn).toBeLessThan(90);
        unmount();
    });

    it('survives a change of theme and starts on a fresh canvas', () => {
        const { container, unmount } = render(<CityGlobe />);
        const before = container.querySelector('canvas');
        act(() => useThemeStore.getState().toggleTheme());
        const after = container.querySelector('canvas');
        expect(after).not.toBeNull();
        expect(after).not.toBe(before);
        expect(container.querySelectorAll('canvas')).toHaveLength(1);
        report(true);
        expect(drawsIn(3)).toBe(3);
        expect(() => unmount()).not.toThrow();
        act(() => useThemeStore.getState().toggleTheme());
    });

    it('draws the land even when the map arrives long after the globe came to rest', async () => {
        const nativeImage = window.Image;
        const { unmount } = render(<CityGlobe />);
        expect(window.Image).toBe(nativeImage);
        report(true);
        drawsIn(1000);
        expect(drawsIn(5)).toBe(0);
        maps.at(-1)!.dispatchEvent(new Event('load'));
        await Promise.resolve();
        expect(drawsIn(5)).toBe(1);
        unmount();
        maps.at(-1)!.dispatchEvent(new Event('load')); // too late for a globe that is gone
        await Promise.resolve();
        expect(drawsIn(5)).toBe(0);
    });
});
