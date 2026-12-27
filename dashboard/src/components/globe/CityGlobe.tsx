import { useEffect, useRef } from 'react';
import createGlobe from 'cobe';
import type { Marker } from 'cobe';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { useThemeStore } from '../../stores';

const MARKERS: Marker[] = [
  { location: [40.71, -74.01], size: 0.06 },   // NYC
  { location: [21.16, -86.85], size: 0.05 },   // Cancun
  { location: [35.68, 139.69], size: 0.06 },   // Tokyo
  { location: [-8.65, 115.22], size: 0.04 },   // Bali
  { location: [41.39, 2.17], size: 0.05 },     // Barcelona
  { location: [38.72, -9.14], size: 0.04 },    // Lisbon
  { location: [51.51, -0.13], size: 0.06 },    // London
  { location: [48.86, 2.35], size: 0.05 },     // Paris
  { location: [43.65, -79.38], size: 0.06 },   // Toronto
  { location: [36.39, 25.46], size: 0.04 },    // Santorini
  { location: [41.88, -87.63], size: 0.06 },   // Chicago
  { location: [34.05, -118.24], size: 0.06 },  // Los Angeles
  { location: [53.35, -6.26], size: 0.06 },    // Dublin
  { location: [64.15, -21.94], size: 0.04 },   // Reykjavik
  { location: [51.18, -115.57], size: 0.04 },  // Banff
];

/** Turns this long before it rests, by the clock: counted in frames, a slow machine would turn it for over a minute */
const TURN_SECONDS = 10;
const RADIANS_A_SECOND = 0.18;

/**
 * The library loads its map as an image and paints a black one until then, but does not say when it is there.
 * It asks for the image while it is being created, so that is when to catch it.
 */
function createWithMap(create: () => ReturnType<typeof createGlobe>, onMap: () => void) {
  const NativeImage = window.Image;
  window.Image = class extends NativeImage {
    constructor() {
      super();
      this.addEventListener('load', () => queueMicrotask(onMap)); // after the library has taken it over
    }
  };
  try {
    return create();
  } finally {
    window.Image = NativeImage;
  }
}

interface CityGlobeProps {
  size?: number;
  className?: string;
}

export default function CityGlobe({ size = 500, className }: CityGlobeProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const phiRef = useRef(0);
  const pointerDown = useRef(false);
  const pointerX = useRef(0);
  /** Starts drawing again after a rest */
  const wake = useRef(() => {});
  const reducedMotion = useReducedMotion();
  const dark = useThemeStore((state) => state.resolvedTheme === 'dark');

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let animationId = 0;
    let inView = false;
    let turned = 0;
    let last = 0;
    let gone = false;

    const globe = createWithMap(() => createGlobe(canvas, {
      devicePixelRatio: 2,
      width: size * 2,
      height: size * 2,
      phi: 0,
      theta: 0.25,
      dark: 1,
      diffuse: 1.2,
      mapSamples: 16000,
      mapBrightness: dark ? 9 : 5,
      baseColor: dark ? [0.42, 0.45, 0.5] : [0.3, 0.33, 0.38],
      markerColor: [1, 0.79, 0.12],
      glowColor: dark ? [0.34, 0.36, 0.4] : [0.93, 0.95, 0.93],
      markers: MARKERS,
    }), () => draw());

    function animate(now: number) {
      animationId = 0;
      const passed = last ? Math.min((now - last) / 1000, 0.25) : 0;
      last = now;
      // Then it rests until someone drags it
      const turning = !pointerDown.current && !reducedMotion && turned < TURN_SECONDS;
      if (turning) {
        turned += passed;
        phiRef.current += passed * RADIANS_A_SECOND;
      }
      globe.update({ phi: phiRef.current });
      // At rest nothing changes, so nothing is drawn
      if (turning || pointerDown.current) draw();
      else last = 0;
    }
    function draw() {
      if (inView && !animationId && !gone) animationId = requestAnimationFrame(animate);
    }
    wake.current = draw;

    // Without a graphics card every frame costs a lot of CPU, enough to stall leaving the page,
    // so draw only while the globe is in view
    const observer = new IntersectionObserver((entries) => {
      cancelAnimationFrame(animationId);
      animationId = 0;
      last = 0;
      inView = !!entries.at(-1)?.isIntersecting;
      draw(); // also at rest: a browser may have dropped the picture while it was out of sight
    });
    observer.observe(canvas);

    return () => {
      gone = true;
      observer.disconnect();
      cancelAnimationFrame(animationId);
      globe.destroy();
    };
  }, [size, reducedMotion, dark]);

  const handlePointerDown = (e: React.PointerEvent) => {
    pointerDown.current = true;
    wake.current();
    pointerX.current = e.clientX;
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!pointerDown.current) return;
    const delta = e.clientX - pointerX.current;
    pointerX.current = e.clientX;
    phiRef.current += delta * 0.005;
  };

  const handlePointerUp = () => {
    pointerDown.current = false;
  };

  return (
    <div
      className={className}
      style={{
        position: 'relative',
        width: size,
        height: size,
        maxWidth: '100%',
        aspectRatio: '1',
      }}
    >
      {/* Without a working graphics card the canvas stays empty and the cities would float in the air */}
      <span className="globe-body" />
      {/*
        A canvas of its own for each globe: a second globe on the same one finds the first one's leftovers and loses
        its land. The library moves the canvas into a wrapper of its own, so the box around both is what gets replaced.
      */}
      <div key={`${dark} ${reducedMotion} ${size}`} style={{ position: 'relative', width: '100%', height: '100%' }}>
        <canvas
          ref={canvasRef}
          width={size * 2}
          height={size * 2}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerOut={handlePointerUp}
          style={{
            width: '100%',
            height: '100%',
            cursor: 'grab',
          }}
        />
      </div>
    </div>
  );
}
