import { hash, palette, random } from '../lib/cover';

type Palette = ReturnType<typeof palette>;
type Rng = () => number;

const PATTERNS = 6;

function pattern(kind: number, p: Palette, rng: Rng, id: string) {
  switch (kind) {
    case 0: // retro sunset
      return (
        <>
          <rect width="100" height="100" fill={`url(#${id})`} />
          <circle cx="50" cy="44" r="25" fill={p.b} />
          {[0, 1, 2, 3, 4].map((i) => (
            <rect key={i} y={50 + i * 7} width="100" height={1.5 + i * 1.5} fill={p.ink} />
          ))}
          <rect y="84" width="100" height="16" fill={p.ink} />
        </>
      );
    case 1: {
      // layered waves
      const waves = [0, 1, 2, 3].map((i) => {
        const y = 38 + i * 13;
        const amp = 6 + rng() * 8;
        const shift = rng() * 20;
        return (
          <path
            key={i}
            d={`M-10 ${y} q${20 + shift / 2} ${-amp} 30 0 t30 0 t30 0 t30 0 V110 H-10 Z`}
            fill={[p.b, p.c, p.d, p.e][i]}
            opacity={0.92}
          />
        );
      });
      return (
        <>
          <rect width="100" height="100" fill={`url(#${id})`} />
          {waves}
        </>
      );
    }
    case 2: {
      // ripples from an off-centre point
      const cx = 25 + rng() * 50;
      const cy = 25 + rng() * 50;
      return (
        <>
          <rect width="100" height="100" fill={p.ink} />
          {[80, 64, 50, 37, 25, 14, 6].map((radius, i) => (
            <circle key={radius} cx={cx} cy={cy} r={radius} fill={[p.a, p.b, p.e, p.c, p.d, p.b, p.a][i]} />
          ))}
        </>
      );
    }
    case 3: {
      // bauhaus blocks
      const flip = rng() > 0.5;
      return (
        <>
          <rect width="100" height="100" fill={p.ink} />
          <rect x="0" y="0" width="50" height="50" fill={p.a} />
          <path d={flip ? 'M50 0 H100 V50 A50 50 0 0 1 50 0Z' : 'M50 50 V0 A50 50 0 0 1 100 50Z'} fill={p.c} />
          <circle cx="25" cy="75" r="25" fill={p.b} />
          <rect x="50" y="50" width="50" height="50" fill={p.e} />
          <circle cx="75" cy="75" r="11" fill={p.ink} />
          <rect x="18" y="18" width="14" height="14" fill={p.ink} transform="rotate(45 25 25)" />
        </>
      );
    }
    case 4: {
      // dot grid that swells towards one corner
      const fx = rng() * 100;
      const fy = rng() * 100;
      const dots = [];
      for (let row = 0; row < 7; row++) {
        for (let col = 0; col < 7; col++) {
          const x = 8 + col * 14;
          const y = 8 + row * 14;
          const near = 1 - Math.min(1, Math.hypot(x - fx, y - fy) / 110);
          dots.push(<circle key={`${row}-${col}`} cx={x} cy={y} r={1.5 + near * 6} fill={near > 0.55 ? p.b : p.c} />);
        }
      }
      return (
        <>
          <rect width="100" height="100" fill={`url(#${id})`} />
          {dots}
        </>
      );
    }
    default:
      // soft glowing blobs
      return (
        <>
          <rect width="100" height="100" fill={p.ink} />
          {[p.a, p.c, p.e, p.b].map((color, i) => (
            <circle key={i} cx={15 + rng() * 70} cy={15 + rng() * 70} r={28 + rng() * 22} fill={`url(#${id}${i})`} />
          ))}
        </>
      );
  }
}

/**
 * Cover art made up from nothing but an ID: the same ID always gives the same picture.
 * It stands in for the artwork a real catalog would have.
 */
export function Cover({ seed, className = '' }: { seed: string; className?: string }) {
  const h = hash(seed);
  const id = `cv${h}`;
  const p = palette(seed);
  const rng = random(h);
  const kind = h % PATTERNS;
  return (
    <svg
      className={`cover ${className}`}
      viewBox="0 0 100 100"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden
      focusable="false"
    >
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={p.ink} />
          <stop offset="0.45" stopColor={p.e} />
          <stop offset="1" stopColor={p.a} />
        </linearGradient>
        {[p.a, p.c, p.e, p.b].map((color, i) => (
          <radialGradient key={i} id={`${id}${i}`}>
            <stop offset="0" stopColor={color} />
            <stop offset="1" stopColor={color} stopOpacity="0" />
          </radialGradient>
        ))}
      </defs>
      {pattern(kind, p, rng, id)}
      <rect width="100" height="100" fill={`url(#${id}shine)`} />
      <linearGradient id={`${id}shine`} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#fff" stopOpacity="0.22" />
        <stop offset="0.5" stopColor="#fff" stopOpacity="0" />
      </linearGradient>
    </svg>
  );
}
