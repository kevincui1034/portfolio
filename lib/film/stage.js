// Keeps the page in step with the film. Plain DOM, no React: Stage.jsx starts it once the page is live.
//
// Two numbers drive everything. The scroll asks the player for a frame; the player reports the frame it actually
// drew. Everything laid over the picture (the title, the cards, the gear bar, the boss plate) follows the frame on
// screen, in the same animation frame as the picture, so nothing ever runs ahead of the film.
import film from "./site.json";
import { timeline } from "./scroll";

const REST_MS = 150;            // the scroll has rested this long: the hold loops and the level's card comes up in full
const MARK_MS = 600;            // how long a level-up marks its icon
const CUT = 48;                 // further than this in one step is a jump, not a scroll, as in the player
const FIRST_FRAME_MS = 12000;   // no picture of its own by then: the page goes back to the stills
const PORTRAIT = "(orientation: portrait)";
const LEVELS = film.levels, BOSS = LEVELS.at(-1);
const T = timeline(film.timeline);
const clamp = (t) => Math.min(1, Math.max(0, t));
const smooth = (t) => { t = clamp(t); return t * t * (3 - 2 * t); };
/** Writes a style only when it changes: this runs in every animation frame the film draws. */
const put = (el, prop, value) => { if (el.style.getPropertyValue(prop) !== value) el.style.setProperty(prop, value); };

/** The level at a frame: the last one that has begun by then. */
const levelAt = (f) => {
  let i = 0;
  while (i < LEVELS.length - 1 && f >= LEVELS[i + 1].enter) i++;
  return i;
};

/** How far the boss plate has come: from the frame the boss appears to the start of the last hold. */
const bossAt = (f) => clamp((f - BOSS.enter) / (BOSS.hold[0] - BOSS.enter));

// The line under the gear reaches the middle of each icon on the frame its level begins, and the boss's when the
// last hold does. The icons share the row evenly.
const STOPS = [[0, 0], ...LEVELS.slice(1).map((l, i, all) => [l === BOSS ? l.hold[0] : l.enter, (i + 0.5) / all.length])];
const progressAt = (f) => {
  const i = STOPS.findIndex(([at]) => f < at);
  if (i < 0) return STOPS.at(-1)[1];
  if (i === 0) return 0;
  const [f0, p0] = STOPS[i - 1], [f1, p1] = STOPS[i];
  return p0 + ((p1 - p0) * (f - f0)) / (f1 - f0);
};

export function createStage(root) {
  const html = document.documentElement;
  const q = (s) => root.querySelector(s);
  const track = q("[data-track]"), frame = q("[data-frame]");
  let canvas = q("[data-canvas]");
  const hint = q("[data-hint]");
  const title = q("[data-title]"), boss = q("[data-boss]");
  const gear = q("[data-gear]"), gearToggle = q("[data-gear-toggle]");
  const gearLinks = [...root.querySelectorAll("[data-gear-link]")];    // one per level after the first
  const gearRank = q("[data-gear-rank]"), gearName = q("[data-gear-name]");
  const levels = LEVELS.map((l) => {
    const el = q(`[data-level="${l.id}"]`);
    return { ...l, el, card: el.querySelector("[data-label]") };
  });
  const ids = new Map(levels.map((r, i) => [r.el.id, i]));
  const testing = new URLSearchParams(location.search).has("film-test");

  let player = null, pictured = false, destroyed = false;
  let shown = 0, drawn = 0;       // the frame on screen, fractional, and the one the page was last drawn for
  let level = -1, poster = 0, hold = null, resting = false, rest = 0, restTimer = 0, raf = 0, last = 0;
  let geo = null;
  let firstFrameTimer = 0, markTimer = 0;
  const test = testing ? { samples: [], scrolls: [], events: [], ticks: [], longTasks: [] } : null;

  // ---------- geometry ----------

  function measure() {
    const top = track.getBoundingClientRect().top + scrollY;
    const length = track.offsetHeight - frame.offsetHeight;
    geo = { top, length, unit: length / T.total };
    fit();
  }

  const screensAt = (y) => (y - geo.top) / geo.unit;
  const scrollFor = (frameNo) => geo.top + T.screensFor(frameNo) * geo.unit;

  /**
   * A card too tall for its place first drops its top row, then gets smaller text, as little as it needs and
   * never below 84%, before it would ever scroll.
   */
  function fit() {
    levels.forEach(({ card }) => {
      const over = () => card.scrollHeight > card.clientHeight + 1;
      card.style.setProperty("--fit", 1);
      card.removeAttribute("data-tight");
      if (!over()) return;
      card.setAttribute("data-tight", "");
      if (!over()) return;
      let lo = 0.84, hi = 1;
      card.style.setProperty("--fit", lo);
      if (over()) return;           // the last resort: it scrolls
      for (let i = 0; i < 6; i++) {
        const mid = (lo + hi) / 2;
        card.style.setProperty("--fit", mid.toFixed(3));
        if (over()) hi = mid; else lo = mid;
      }
      card.style.setProperty("--fit", lo.toFixed(3));
    });
  }

  // ---------- the player ----------

  async function start() {
    const format = matchMedia(PORTRAIT).matches ? "tall" : "wide";
    const { createPlayer } = await import("./player.js");
    if (destroyed) return;
    pictured = false;
    player = createPlayer({ canvas, manifest: "/film/manifest.json", format, onFrame });
    player.addEventListener("unsupported", (e) => giveUp(e.detail.reason));
    player.addEventListener("firstframe", () => { pictured = true; clearTimeout(firstFrameTimer); });
    if (test) for (const type of ["progress", "firstframe", "stall", "unsupported"]) {
      player.addEventListener(type, (e) => test.events.push({ type, t: performance.now(), ...e.detail }));
    }
    firstFrameTimer = setTimeout(() => !pictured && giveUp("slow"), FIRST_FRAME_MS);
    player.seek(T.frameAt(screensAt(scrollY)), { cut: true });
  }

  /** A resize changes the track's height under the same scroll offset: keep the place in the story instead. */
  function keepPlace(change) {
    const s = geo ? screensAt(scrollY) : null;
    change();
    if (s == null || s <= 0 || s > T.total) return;
    // Phones resize as their toolbar comes and goes; the track is in lvh, so that's no change, and no scrollTo to stop a fling.
    const y = Math.round(geo.top + s * geo.unit);
    if (Math.abs(y - scrollY) > 2) scrollTo({ top: y, behavior: "instant" });
  }

  function restart() {
    player?.destroy();
    const fresh = canvas.cloneNode(false);    // a canvas keeps its lost WebGL context, so start on a new one
    fresh.style.visibility = "hidden";
    canvas.replaceWith(fresh);
    canvas = fresh;
    setPoster(levelAt(shown));    // until the new player draws, the level's own still stands in
    level = -1;
    keepPlace(measure);
    start();
    render();
  }

  /** The film can't play here after all: the page goes back to the stills, at the same level. */
  function giveUp(reason) {
    if (destroyed) return;
    const at = Math.max(0, level);
    destroy();
    html.classList.remove("live");
    html.dataset.film = reason;
    if (at > 0) levels[at].el.scrollIntoView({ block: "start" });
  }

  /** What the player drew: a frame, two frames mixed, or a level's still (key -1 - level). */
  function onFrame(info) {
    const at = (key) => (key < 0 ? LEVELS[-1 - key].hold[0] : key);
    shown = info.b === info.a + 1 ? info.a + info.mix : at(info.mix > 0.5 ? info.b : info.a);
    if (test) {
      test.samples.push({ t: info.time, target: info.target, offset: info.offset, wanted: info.wanted, x: info.position, hold: info.hold,
        gliding: info.gliding, a: info.a, b: info.b, mix: info.mix, frame: info.frame, flow: info.flow, read: null });
      if (test.samples.length > 200000) test.samples.splice(0, 100000);
    }
    render();
  }

  // ---------- scrolling ----------

  function onScroll() {
    if (hold != null) { hold = null; player?.setHold(null); }
    const f = T.frameAt(screensAt(scrollY));
    player?.seek(f);
    if (test) test.scrolls.push([performance.now(), f, player?.offset ?? 0]);
    if (!pictured) shown = LEVELS[poster].hold[0];
    resting = false;
    clearTimeout(restTimer);
    restTimer = setTimeout(onRest, REST_MS);
    if (scrollY > 2) hint?.setAttribute("data-gone", "");
    kick();
  }

  function onRest() {
    resting = true;
    const h = T.holdAt(screensAt(scrollY));
    if (h != null) { hold = h; player?.setHold(h); }
    kick();
  }

  function setPoster(i) {
    poster = i;
    levels.forEach((l, k) => l.el.toggleAttribute("data-poster", k === i));
  }

  /** Straight to a level, without playing the film in between. */
  function jump(i) {
    const y = i === 0 ? geo.top : geo.top + (T.holds[i].at + 0.06) * geo.unit;
    scrollTo({ top: Math.round(y), behavior: "instant" });
    if (!pictured) setPoster(i);
    player?.seek(T.frameAt(screensAt(scrollY)), { cut: true });
    onScroll();
  }

  function onClick(e) {
    const a = e.target.closest?.('a[href^="#"]');
    if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const i = ids.get(a.hash.slice(1));
    if (i == null) return;
    e.preventDefault();
    if (location.hash !== a.hash) history.pushState(null, "", a.hash);
    jump(i);
    closeGear();
  }

  function onHash() {
    const i = ids.get(location.hash.slice(1));
    if (i != null) jump(i);
  }

  /** Reached by Tab, a card brings its level with it. */
  function onFocus(e) {
    const i = ids.get(e.target.closest?.("[data-level]")?.id);
    if (i != null && i !== levelAt(T.frameAt(screensAt(scrollY)))) jump(i);
  }

  // ---------- what lies over the picture ----------

  function render() {
    if (!geo || destroyed) return;
    const f = shown, l = levelAt(f);
    if (l !== level) enterLevel(l, f);
    drawn = f;
    levels.forEach((x, i) => fadeCard(x, i, f));
    put(boss, "--boss", bossAt(f).toFixed(4));
    if (gear) put(gear, "--progress", progressAt(f).toFixed(4));
  }

  function enterLevel(l, f) {
    // Only a level the film plays into is marked: not the first picture, not a jump, not the way back.
    const up = level >= 0 && l > level && f - drawn < CUT;
    level = l;
    frame.dataset.card = LEVELS[l].card;
    levels.forEach((x, i) => x.el.toggleAttribute("data-current", i === l));
    if (gearRank) gearRank.textContent = levels[l].el.dataset.rank;
    if (gearName) gearName.textContent = levels[l].el.dataset.name;
    clearTimeout(markTimer);
    gearLinks.forEach((a, i) => {
      a.toggleAttribute("data-gained", i < l);
      a.toggleAttribute("data-up", up && i === l - 1);
      if (i === l - 1) a.setAttribute("aria-current", "location"); else a.removeAttribute("aria-current");
    });
    if (up) markTimer = setTimeout(() => gearLinks[l - 1]?.removeAttribute("data-up"), MARK_MS);
  }

  /** A card is full in its hold and fades over the frames on both sides of it. At rest the level on screen has its card. */
  function fadeCard({ card, hold: [a, b] }, i, f) {
    let o = 1 - smooth(Math.max(a - f, f - b) / film.fade);
    if (i === level) o = Math.max(o, rest);
    const opacity = String(+o.toFixed(3));
    put(card, "opacity", opacity);
    card.toggleAttribute("data-on", o > 0.5);
    if (i === 0) put(title, "opacity", opacity);
  }

  // ---------- the gear bar, where it's a button ----------

  const isOpen = () => gearToggle?.getAttribute("aria-expanded") === "true";
  const closeGear = () => { if (isOpen()) gearToggle.setAttribute("aria-expanded", "false"); };
  const onToggle = () => gearToggle.setAttribute("aria-expanded", String(!isOpen()));
  const onKey = (e) => { if (e.key === "Escape" && isOpen()) { closeGear(); gearToggle.focus(); } };

  // ---------- the clock, for what eases by itself ----------

  function kick() {
    if (!raf && !destroyed) raf = requestAnimationFrame(tick);
  }

  function tick(now) {
    raf = 0;
    const dt = Math.min(0.1, (now - (last || now)) / 1000);
    last = now;
    const goal = resting ? 1 : 0;
    rest = goal > rest ? Math.min(goal, rest + dt / 0.3) : Math.max(goal, rest - dt / 0.12);
    if (!pictured) shown = LEVELS[poster].hold[0];
    render();
    if (rest !== goal) kick();
    else last = 0;
  }

  // ---------- wiring ----------

  const portrait = matchMedia(PORTRAIT);
  const onOrientation = () => restart();
  let resizeTimer = 0;
  const onResize = () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => { keepPlace(measure); render(); }, 80); };
  addEventListener("scroll", onScroll, { passive: true });
  addEventListener("resize", onResize);
  addEventListener("hashchange", onHash);
  addEventListener("popstate", onHash);
  document.addEventListener("click", onClick);
  root.addEventListener("focusin", onFocus);
  document.addEventListener("keydown", onKey);
  gearToggle?.addEventListener("click", onToggle);
  portrait.addEventListener("change", onOrientation);
  document.fonts?.ready.then(() => { if (!destroyed) { measure(); render(); } });

  // With the film, every card is a stop for the keyboard: Tab walks from level to level. The first has its pills.
  levels.forEach((l, i) => i && l.card.setAttribute("tabindex", "0"));
  measure();
  if (ids.has(location.hash.slice(1)) && location.hash !== "#top") jump(ids.get(location.hash.slice(1)));
  start();
  onScroll();
  shown = pictured ? shown : LEVELS[poster].hold[0];
  render();

  function destroy() {
    destroyed = true;
    cancelAnimationFrame(raf);
    clearTimeout(restTimer);
    clearTimeout(firstFrameTimer);
    player?.destroy();
    removeEventListener("scroll", onScroll);
    removeEventListener("resize", onResize);
    removeEventListener("hashchange", onHash);
    removeEventListener("popstate", onHash);
    document.removeEventListener("click", onClick);
    root.removeEventListener("focusin", onFocus);
    document.removeEventListener("keydown", onKey);
    gearToggle?.removeEventListener("click", onToggle);
    portrait.removeEventListener("change", onOrientation);
    clearTimeout(markTimer);
    clearTimeout(resizeTimer);
    title.style.opacity = "";
    boss.style.removeProperty("--boss");
    levels.forEach(({ card }, i) => {
      card.style.opacity = "";
      if (i) card.removeAttribute("tabindex");
    });
  }

  if (test) {
    const frameTicks = (t) => { test.ticks.push(t); if (test.ticks.length > 100000) test.ticks.splice(0, 50000); if (!destroyed) requestAnimationFrame(frameTicks); };
    requestAnimationFrame(frameTicks);
    new PerformanceObserver((l) => l.getEntries().forEach((e) => test.longTasks.push({ t: e.startTime, ms: e.duration }))).observe({ type: "longtask", buffered: true });
    // The same handle as the player's own test page (web/test in the film folder), for its accuracy test.
    window.test = Object.defineProperties(test, {
      player: { get: () => player },
      screen: { get: () => geo.unit },
      knots: { get: () => T.knots.map(([s, f, h]) => [geo.top + s * geo.unit, f, h]) },
    });
    Object.assign(test, { position: (y) => T.frameAt(screensAt(y)), scrollFor, holdAt: (y) => T.holdAt(screensAt(y)), manifest: null });
    fetch("/film/manifest.json").then((r) => r.json()).then((m) => { test.manifest = m; });
  }

  return { destroy };
}
