// The scroll, counted in screens from the top of the film, and the film frame it asks for.
// Every hold and walk gets its own stretch of scroll (lib/film/site.json, `timeline`). Inside a stretch the film
// moves evenly, so a walk plays at the same pace from its first frame to its last.

export function timeline(parts) {
  const knots = [];          // [screens, frame, hold index or null]
  let s = 0;
  for (const p of parts) {
    knots.push([s, p.from, p.hold ?? null]);
    s += p.screens;
    knots.push([s, p.hold != null ? p.to - 1 : p.to, p.hold ?? null]);
  }
  const holds = knots.filter((k, i) => i % 2 === 0 && k[2] != null).map(([at], h) => ({ at, end: knots.find((k, i) => i % 2 && k[2] === h)[0] }));

  /** The frame for a scroll position, fractional. */
  const frameAt = (screens) => {
    if (screens <= 0) return knots[0][1];
    for (let i = 1; i < knots.length; i++) {
      const [s0, f0] = knots[i - 1], [s1, f1] = knots[i];
      if (screens <= s1) return f0 + ((f1 - f0) * (screens - s0)) / (s1 - s0 || 1);
    }
    return knots.at(-1)[1];
  };

  /** The scroll position that shows a frame. */
  const screensFor = (frame) => {
    for (let i = 1; i < knots.length; i++) {
      const [s0, f0] = knots[i - 1], [s1, f1] = knots[i];
      if (frame <= f1) return s0 + ((s1 - s0) * (frame - f0)) / (f1 - f0 || 1);
    }
    return knots.at(-1)[0];
  };

  /** The hold whose stretch of scroll this is, or null in a walk. */
  const holdAt = (screens) => {
    const near = 0.004;
    const i = holds.findIndex((h) => screens >= h.at - near && screens <= h.end + near);
    return i < 0 ? null : i;
  };

  return { knots, holds, total: s, frameAt, screensFor, holdAt };
}
