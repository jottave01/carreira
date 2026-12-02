export interface SeededRng {
  next: () => number; // [0, 1)
  range: (min: number, max: number) => number;
  int: (min: number, max: number) => number;
  pick: <T>(arr: readonly T[]) => T;
  chance: (prob: number) => boolean;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashString(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function createRng(seed: number): SeededRng {
  const fn = mulberry32(seed);
  return {
    next: () => fn(),
    range: (min, max) => min + fn() * (max - min),
    int: (min, max) => Math.floor(min + fn() * (max - min + 1)),
    pick: <T,>(arr: readonly T[]) => arr[Math.floor(fn() * arr.length)],
    chance: (prob) => fn() < prob,
  };
}
