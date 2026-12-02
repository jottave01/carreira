// Minimal, valid Bodymovin/Lottie JSON payloads for puntcual celebrations (Goal Confetti & Trophy Glow)
// Rendered via lottie-react with zero external network fetches.

export const GOAL_CONFETTI_LOTTIE = {
  v: '5.7.4',
  fr: 30,
  ip: 0,
  op: 60,
  w: 300,
  h: 300,
  nm: 'GoalConfetti',
  ddd: 0,
  assets: [],
  layers: [
    ...Array.from({ length: 12 }).map((_, i) => {
      const angle = (i / 12) * Math.PI * 2;
      const dist = 90 + (i % 3) * 32;
      const tx = 150 + Math.cos(angle) * dist;
      const ty = 150 + Math.sin(angle) * dist + 25;
      const colors = [
        [0.92, 0.7, 0.03, 1],
        [0.09, 0.64, 0.29, 1],
        [1, 1, 1, 1],
        [0.96, 0.85, 0.25, 1],
      ];
      return {
        ddd: 0,
        ind: i + 1,
        ty: 4,
        nm: `Piece_${i}`,
        sr: 1,
        ks: {
          o: {
            a: 1,
            k: [
              { t: 0, s: [0], e: [100] },
              { t: 6, s: [100], e: [100] },
              { t: 42, s: [100], e: [0] },
              { t: 58, s: [0] },
            ],
          },
          r: {
            a: 1,
            k: [
              { t: 0, s: [0], e: [260 + i * 35] },
              { t: 58, s: [260 + i * 35] },
            ],
          },
          p: {
            a: 1,
            k: [
              { t: 0, s: [150, 150, 0], e: [tx, ty, 0] },
              { t: 55, s: [tx, ty, 0] },
            ],
          },
          a: { a: 0, k: [0, 0, 0] },
          s: {
            a: 1,
            k: [
              { t: 0, s: [20, 20, 100], e: [110, 110, 100] },
              { t: 18, s: [110, 110, 100], e: [75, 75, 100] },
              { t: 58, s: [75, 75, 100] },
            ],
          },
        },
        ao: 0,
        shapes: [
          {
            ty: 'rc',
            d: 1,
            s: { a: 0, k: [14, 8] },
            p: { a: 0, k: [0, 0] },
            r: { a: 0, k: 2 },
            nm: 'Rect',
          },
          {
            ty: 'fl',
            c: { a: 0, k: colors[i % colors.length] },
            o: { a: 0, k: 100 },
            nm: 'Fill',
          },
        ],
        ip: 0,
        op: 60,
        st: 0,
      };
    }),
  ],
};

export const TROPHY_PULSE_LOTTIE = {
  v: '5.7.4',
  fr: 30,
  ip: 0,
  op: 60,
  w: 240,
  h: 240,
  nm: 'TrophyPulse',
  ddd: 0,
  assets: [],
  layers: [
    {
      ddd: 0,
      ind: 1,
      ty: 4,
      nm: 'GoldRing',
      sr: 1,
      ks: {
        o: {
          a: 1,
          k: [
            { t: 0, s: [80], e: [0] },
            { t: 58, s: [0] },
          ],
        },
        r: { a: 0, k: 0 },
        p: { a: 0, k: [120, 120, 0] },
        a: { a: 0, k: [0, 0, 0] },
        s: {
          a: 1,
          k: [
            { t: 0, s: [40, 40, 100], e: [130, 130, 100] },
            { t: 58, s: [130, 130, 100] },
          ],
        },
      },
      ao: 0,
      shapes: [
        {
          ty: 'el',
          p: { a: 0, k: [0, 0] },
          s: { a: 0, k: [140, 140] },
          nm: 'Circle',
        },
        {
          ty: 'st',
          c: { a: 0, k: [0.92, 0.7, 0.03, 1] },
          o: { a: 0, k: 100 },
          w: { a: 0, k: 6 },
          nm: 'Stroke',
        },
      ],
      ip: 0,
      op: 60,
      st: 0,
    },
  ],
};
