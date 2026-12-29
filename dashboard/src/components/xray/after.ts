/** Calls back after this much time in a tab that is looked at. Returns how to call it off. */
export function after(ms: number, then: () => void) {
    let frame = 0;
    let last = 0;
    let spent = 0;
    const tick = (time: number) => {
        if (last) spent += Math.min(50, time - last);
        last = time;
        if (spent >= ms) return then();
        frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
}
