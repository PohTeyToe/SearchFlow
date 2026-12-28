/** A suitcase in its own units */
export interface Shape {
    w: number;
    h: number;
    body: { x: number; y: number; width: number; height: number };
}
export const LYING: Shape = { w: 500, h: 312, body: { x: 20, y: 46, width: 460, height: 250 } };
