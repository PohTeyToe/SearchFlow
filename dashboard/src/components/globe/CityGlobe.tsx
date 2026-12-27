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

interface CityGlobeProps {
  size?: number;
  className?: string;
}

export default function CityGlobe({ size = 500, className }: CityGlobeProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const phiRef = useRef(0);
  const pointerDown = useRef(false);
  const pointerX = useRef(0);
  const reducedMotion = useReducedMotion();
  const dark = useThemeStore((state) => state.resolvedTheme === 'dark');

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let animationId = 0;
    let turns = 0;

    const globe = createGlobe(canvas, {
      devicePixelRatio: 2,
      width: size * 2,
      height: size * 2,
      phi: 0,
      theta: 0.25,
      dark: 1,
      diffuse: 1.2,
      mapSamples: 16000,
      mapBrightness: 5,
      baseColor: [0.3, 0.33, 0.38],
      markerColor: [1, 0.79, 0.12],
      glowColor: dark ? [0.09, 0.1, 0.12] : [0.93, 0.95, 0.93],
      markers: MARKERS,
    });

    function animate() {
      // Turns for about ten seconds, then rests until someone drags it
      if (!pointerDown.current && !reducedMotion && turns++ < 600) {
        phiRef.current += 0.003;
      }
      globe.update({ phi: phiRef.current });
      animationId = requestAnimationFrame(animate);
    }

    // Without a graphics card every frame costs a lot of CPU, enough to stall leaving the page,
    // so draw only while the globe is in view
    const observer = new IntersectionObserver((entries) => {
      cancelAnimationFrame(animationId);
      if (entries.at(-1)?.isIntersecting) animationId = requestAnimationFrame(animate);
    });
    observer.observe(canvas);

    return () => {
      observer.disconnect();
      cancelAnimationFrame(animationId);
      globe.destroy();
    };
  }, [size, reducedMotion, dark]);

  const handlePointerDown = (e: React.PointerEvent) => {
    pointerDown.current = true;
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
  );
}
