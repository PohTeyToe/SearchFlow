import type { Guest } from './night';
import { LIT, person, room, seedOf, sheet, type Pen } from './sprites';

export interface Sizes { winW: number; winH: number; stackW: number; stackH: number; tall: number }
export type Pose = 'window' | 'down' | 'up' | 'street';
const POSES: Pose[] = ['window', 'down', 'up', 'street'];
const ACROSS = 20;
/** Two nights are on stage at most: the one before leaves while the next one comes */
const NIGHTS = 3;

interface Sheet {
    strips: Pen[];
    /** Which of them belong to this night already. The others are made or wiped when they are needed, one at a time. */
    ready: boolean[];
    w: number;
    h: number;
    drawn: Uint8Array;
}

/**
 * Every figure of a night, drawn once in each pose, twenty to a canvas. A canvas for each would be more than a thousand,
 * and the browser stops for 50 ms whenever it looks through them. One for all is copied as a whole whenever it changes.
 */
export class Cast {
    private nights = new Map<number, Record<Pose, Sheet>>();

    constructor(private sizes: Sizes, private scale: number, private most: number) {}

    private size(pose: Pose): [number, number] {
        const { winW, winH, stackW, stackH, tall } = this.sizes;
        return pose === 'window' ? [winW, winH] : pose === 'street' ? [tall * 1.1, tall * 1.14] : [stackW, stackH];
    }
    private of(night: number) {
        let sheets = this.nights.get(night);
        if (sheets) return sheets;
        if (this.nights.size >= NIGHTS) {
            // The one that has been away longest hands over its canvases
            const [oldest] = this.nights.keys();
            sheets = this.nights.get(oldest)!;
            this.nights.delete(oldest);
            for (const pose of POSES) { const s = sheets[pose]; s.ready = []; s.drawn.fill(0); }
        } else {
            const empty = (pose: Pose): Sheet => {
                const [w, h] = this.size(pose);
                return { strips: [], ready: [], w, h, drawn: new Uint8Array(this.most) };
            };
            sheets = { window: empty('window'), down: empty('down'), up: empty('up'), street: empty('street') };
        }
        this.nights.set(night, sheets);
        return sheets;
    }
    /** On stage now, so not to be handed over */
    keep(night: number) {
        const sheets = this.nights.get(night);
        if (sheets) { this.nights.delete(night); this.nights.set(night, sheets); }
    }
    /** Returns whether there was anything to do */
    make(guest: Guest, pose: Pose): boolean {
        const s = this.of(guest.night)[pose], i = guest.place;
        if (s.drawn[i]) return false;
        s.drawn[i] = 1;
        const n = Math.floor(i / ACROSS);
        if (!s.ready[n]) {
            const old = s.strips[n];
            if (old) old.clearRect(0, 0, old.canvas.width, old.canvas.height);
            else s.strips[n] = sheet((s.w + 2) * ACROSS, s.h + 2, this.scale)[1];
            s.ready[n] = true;
        }
        const g = s.strips[n], seed = seedOf(guest.id), { w, h } = s, { tall, stackW, stackH } = this.sizes;
        g.save();
        g.translate((i % ACROSS) * (w + 2), 0);
        g.beginPath(); g.rect(0, 0, w + 0.6, h + 0.6); g.clip();
        if (pose === 'window') room(g, w, h, seed % 6, [seed]);
        else if (pose === 'street') {
            g.fillStyle = 'rgba(35,26,58,.3)'; g.beginPath(); g.ellipse(tall * 0.52, tall * 1.08, tall * 0.4, tall * 0.045, 0, 0, 7); g.fill();
            person(g, seed, tall * 0.4, tall * 1.09, tall, 'bag');
        } else {
            g.fillStyle = LIT; g.fillRect(0, 0, w + 0.6, h + 0.6);
            person(g, seed, stackW / 2, stackH, stackH * (pose === 'up' ? 0.94 : 0.98), pose);
        }
        g.restore();
        return true;
    }
    /** Puts a figure there. `part` is how much of the picture, from its top left. */
    put(to: Pen, guest: Guest, pose: Pose, x: number, y: number, w: number, h: number, part: [number, number] = [1, 1]) {
        this.make(guest, pose);
        const s = this.of(guest.night)[pose], i = guest.place, k = this.scale;
        to.drawImage(s.strips[Math.floor(i / ACROSS)].canvas, (i % ACROSS) * (s.w + 2) * k, 0, s.w * k * part[0], s.h * k * part[1], x, y, w, h);
    }
}
