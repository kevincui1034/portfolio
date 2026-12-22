// Keeps the page in step with the film. Plain DOM, no React: Stage.jsx starts it once the page is live.
//
// Two numbers drive everything. The scroll asks the player for a frame; the player reports the frame it actually
// drew. Everything laid over the picture (the name on the wall, the room cards, the floor plan) follows the frame on
// screen, in the same animation frame as the picture, so nothing ever runs ahead of the film.
import film from "./site.json";
import { timeline } from "./scroll";
import { homography, matrix3d } from "./wall";

const REST_MS = 150;            // the scroll has rested this long: the hold loops and the room's label comes up in full
const DRIFT_PX = 32;            // a label never drifts further than about this from its corner
const FIRST_FRAME_MS = 12000;   // no picture of its own by then: the page goes back to the stills
const PORTRAIT = "(orientation: portrait)";
const T = timeline(film.timeline);
const smooth = (t) => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); };
/** Writes a style only when it changes: this runs in every animation frame the film draws. */
const put = (el, prop, value) => { if (el.style[prop] !== value) el.style[prop] = value; };

export function createStage(root) {
  const html = document.documentElement;
  const q = (s) => root.querySelector(s);
  const track = q("[data-track]"), frame = q("[data-frame]");
  let canvas = q("[data-canvas]");
  const hint = q("[data-hint]");
  const planEl = q("[data-plan]");
  const rooms = film.rooms.map((r) => {
    const el = q(`[data-room="${r.id}"]`);
    return { ...r, el, card: el.querySelector("[data-label]") };
  });
  const walls = [...root.querySelectorAll("[data-wall]")].map((el) => ({ el }));
  const ids = new Map(rooms.map((r, i) => [r.el.id, i]));
  const testing = new URLSearchParams(location.search).has("film-test");

  let format, player = null, pictured = false, destroyed = false;
  let shown = 0;                  // the frame on screen, fractional
  let room = -1, poster = 0, hold = null, resting = false, rest = 0, restTimer = 0, raf = 0, last = 0;
  let geo = null;
  let firstFrameTimer = 0;
  const test = testing ? { samples: [], scrolls: [], events: [], ticks: [], longTasks: [] } : null;

  // ---------- geometry ----------

  function measure() {
    const top = track.getBoundingClientRect().top + scrollY;
    const length = track.offsetHeight - frame.offsetHeight;
    geo = { top, length, unit: length / T.total, w: frame.clientWidth, h: frame.clientHeight };
    walls.forEach((w) => {
      // Where the piece sits in the frame, untransformed: each one is carried by the wall on its own.
      w.x = 0; w.y = 0;
      for (let e = w.el; e && e !== frame; e = e.offsetParent) { w.x += e.offsetLeft; w.y += e.offsetTop; }
      w.on = getComputedStyle(w.el).getPropertyValue("--on-wall").trim() === "1";
      if (!w.on) { w.el.style.transform = ""; w.el.style.opacity = ""; w.el.removeAttribute("data-off"); }
    });
    // The lines under the name are painted on the wall when there's room, and a card like the others when not.
    rooms[0].painted = walls.some((w) => w.on && rooms[0].card?.contains(w.el));
    fit();
  }

  const screensAt = (y) => (y - geo.top) / geo.unit;
  const scrollFor = (frameNo) => geo.top + T.screensFor(frameNo) * geo.unit;

  /**
   * A card too tall for its place first drops its room counter, then gets smaller text, as little as it needs and
   * never below 84%, before it would ever scroll.
   */
  function fit() {
    rooms.forEach(({ card }) => {
      if (!card) return;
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
    format = matchMedia(PORTRAIT).matches ? "tall" : "wide";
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
    setPoster(roomAt(shown));     // until the new player draws, the room's own still stands in
    room = -1;
    keepPlace(measure);
    start();
    render();
  }

  /** The film can't play here after all: the page goes back to the stills, at the same room. */
  function giveUp(reason) {
    if (destroyed) return;
    const at = Math.max(0, room);
    destroy();
    html.classList.remove("live");
    html.dataset.film = reason;
    if (at > 0) rooms[at].el.scrollIntoView({ block: "start" });
  }

  /** What the player drew: a frame, two frames mixed, or a room's still (key -1 - room). */
  function onFrame(info) {
    const at = (key) => (key < 0 ? film.rooms[-1 - key].hold[0] : key);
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
    if (!pictured) shown = film.rooms[poster].hold[0];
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
    rooms.forEach((r, k) => r.el.toggleAttribute("data-poster", k === i));
  }

  /** Straight to a room, without playing the film in between. */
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
    closePlan();
  }

  function onHash() {
    const i = ids.get(location.hash.slice(1));
    if (i != null) jump(i);
  }

  /** Reached by Tab, a label brings its room with it. */
  function onFocus(e) {
    const el = e.target.closest?.("[data-room]");
    if (!el || e.target.closest("[data-plan]")) return;
    const i = ids.get(el.id);
    if (i != null && i !== roomAt(T.frameAt(screensAt(scrollY)))) jump(i);
  }

  // ---------- what lies over the picture ----------

  const roomAt = (f) => {
    let i = 0;
    while (i < rooms.length - 1 && f >= rooms[i + 1].enter[format ?? "wide"]) i++;
    return i;
  };

  /** Where the picture is anchored when it's cropped, as the player does it: fixed in a hold, eased between. */
  function focusAt(f) {
    const hs = rooms.map((r) => ({ frames: r.hold, focus: r.focus[format] }));   // nine rooms, cheap
    if (f <= hs[0].frames[1]) return hs[0].focus;
    for (let i = 1; i < hs.length; i++) {
      const a = hs[i - 1], b = hs[i];
      if (f < b.frames[0]) {
        const t = smooth((f - a.frames[1]) / (b.frames[0] - a.frames[1]));
        return [a.focus[0] + (b.focus[0] - a.focus[0]) * t, a.focus[1] + (b.focus[1] - a.focus[1]) * t];
      }
      if (f <= b.frames[1]) return b.focus;
    }
    return hs.at(-1).focus;
  }

  /** From picture coordinates (0..1) to pixels of the frame, with the cover crop. */
  function cover(f) {
    const [W, H] = film.size[format];
    const s = Math.max(geo.w / W, geo.h / H), [fx, fy] = focusAt(f);
    const ox = (geo.w - W * s) * fx, oy = (geo.h - H * s) * fy;
    return { w: W * s, h: H * s, at: (u, v) => [ox + u * W * s, oy + v * H * s] };
  }

  function render() {
    if (!geo || destroyed) return;
    const f = shown;
    const r = roomAt(f);
    if (r !== room) enterRoom(r);
    paintWall(f);
    rooms.forEach((x, i) => placeLabel(x, i, f));
    drawPlan(f);
  }

  function enterRoom(r) {
    room = r;
    frame.dataset.card = film.rooms[r].card ?? "none";
    rooms.forEach((y, i) => y.el.toggleAttribute("data-current", i === r));
    planRooms?.forEach((a, i) => (i === r ? a.setAttribute("aria-current", "location") : a.removeAttribute("aria-current")));
    if (planWhere) planWhere.textContent = planRooms?.[r]?.dataset.name ?? "";
    if (planCount) planCount.textContent = `${String(r + 1).padStart(2, "0")} / ${String(rooms.length).padStart(2, "0")}`;
    const rect = planRects?.[r];
    if (rect) ["x", "y", "width", "height"].forEach((k) => planClip.setAttribute(k, rect.getAttribute(k)));
    planRects?.forEach((el, i) => el.toggleAttribute("data-here", i === r));
  }

  // The name: laid out by CSS for the first frame, then carried by the wall.
  function paintWall(f) {
    const name = film.name[format], n = name.frames.length / 8;
    if (f >= n && walls.every((w) => !w.on || w.el.style.opacity === "0")) return;
    const k = Math.min(Math.max(f, 0), n - 1), i = Math.floor(k), t = k - i;
    const visible = f < n;
    const opacity = visible ? 1 - smooth((f - name.fade[0]) / (name.fade[1] - name.fade[0] + 1)) : 0;
    let H = null;
    if (visible && f > 0.01) {
      const quad = (j) => [0, 1, 2, 3].map((c) => [name.frames[j * 8 + c * 2] / 1e4, name.frames[j * 8 + c * 2 + 1] / 1e4]);
      const a = quad(i), b = quad(Math.min(i + 1, n - 1));
      const now = a.map(([u, v], c) => [u + (b[c][0] - u) * t, v + (b[c][1] - v) * t]);
      const c0 = cover(0), cf = cover(f);
      H = homography(quad(0).map(([u, v]) => c0.at(u, v)), now.map(([u, v]) => cf.at(u, v)));
    }
    walls.forEach((w) => {
      if (!w.on) return;
      put(w.el, "opacity", String(+opacity.toFixed(3)));
      w.el.toggleAttribute("data-off", opacity < 0.5);
      put(w.el, "transform", H ? matrix3d(H, w.x, w.y) : "");
    });
  }

  // A label drifts in with a point of the wall behind it and fades over the same frames, then sits still.
  function placeLabel(x, i, f) {
    if (!x.card || x.painted) return;
    const [a, b] = x.hold;
    let o = 0, du = 0, dv = 0;
    const track = x.label?.[format];
    if (f >= a - 0.5 && f < b) o = 1;
    else if (i === 0) o = f < b + film.drift ? 1 - smooth((f - b) / film.drift) : 0;
    else if (track) {
      const nIn = track.in.length / 2, nOut = track.out.length / 2;
      const at = (arr, n, k) => {
        k = Math.min(Math.max(k, 0), n - 1);
        const j = Math.floor(k), t = k - j, j2 = Math.min(j + 1, n - 1);
        return [0, 1].map((c) => (arr[j * 2 + c] + (arr[j2 * 2 + c] - arr[j * 2 + c]) * t) / 1e4);
      };
      if (f >= a - nIn && f < a) { o = smooth((f - (a - nIn)) / nIn); [du, dv] = at(track.in, nIn, f - (a - nIn)); }
      else if (f >= b && f < b + nOut) { o = 1 - smooth((f - b + 1) / nOut); [du, dv] = at(track.out, nOut, f - b); }
    }
    if (i === room) o = Math.max(o, rest);
    let dx = 0, dy = 0;
    if (o > 0 && (du || dv)) {
      const c = cover(f);
      dx = du * c.w; dy = dv * c.h;
      const m = Math.hypot(dx, dy), k = m ? (DRIFT_PX * Math.tanh(m / DRIFT_PX)) / m : 0;
      dx *= k; dy *= k;
    }
    put(x.card, "opacity", String(+o.toFixed(3)));
    put(x.card, "transform", dx || dy ? `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)` : "");
    x.card.toggleAttribute("data-on", o > 0.5);
    x.card.toggleAttribute("data-off", o < 0.5);
  }

  // ---------- the floor plan ----------

  const planRooms = planEl && [...planEl.querySelectorAll("[data-plan-room]")];
  const planRects = planEl && [...planEl.querySelectorAll("[data-plan-rect]")];
  const planClip = planEl?.querySelector("[data-plan-clip]");
  const planWhere = planEl?.querySelector("[data-plan-where]");
  const planCount = planEl?.querySelector("[data-plan-count]");
  const planWalk = planEl && [...planEl.querySelectorAll("[data-plan-walk]")];
  const planHim = planEl && [...planEl.querySelectorAll("[data-plan-him]")];
  const planToggle = planEl?.querySelector("[data-plan-toggle]");
  const walk = film.plan.walk;
  const lengths = walk.reduce((acc, p, i) => { acc.push(i ? acc[i - 1] + Math.hypot(p[1] - walk[i - 1][1], p[2] - walk[i - 1][2]) : 0); return acc; }, []);
  const total = lengths.at(-1);
  let planKey = "";

  function drawPlan(f) {
    if (!planEl) return;
    let i = 0;
    while (i < walk.length - 2 && walk[i + 1][0] <= f) i++;
    const p = walk[i], n = walk[i + 1] ?? p;
    const t = n[0] > p[0] ? Math.min(1, Math.max(0, (f - p[0]) / (n[0] - p[0]))) : 0;
    // A doorway swaps one of him for an older one: the dot jumps, the line joins them.
    const jumpAcross = Math.hypot(n[1] - p[1], n[2] - p[2]) > 1.2;
    const k = jumpAcross ? (t < 1 ? 0 : 1) : t;
    const x = p[1] + (n[1] - p[1]) * k, y = p[2] + (n[2] - p[2]) * k;
    const turn = ((n[3] - p[3] + 540) % 360) - 180;
    const deg = p[3] + turn * k;
    const key = `${x.toFixed(2)},${y.toFixed(2)},${deg.toFixed(0)}`;
    if (key === planKey) return;
    planKey = key;
    const along = (lengths[i] + (lengths[i + 1] - lengths[i] || 0) * k) / total;
    planWalk.forEach((el) => el.style.setProperty("stroke-dashoffset", (1 - along).toFixed(4)));
    planHim.forEach((el) => el.setAttribute("transform", `translate(${x.toFixed(2)} ${y.toFixed(2)}) rotate(${deg.toFixed(1)})`));
  }

  function closePlan() {
    if (planToggle?.getAttribute("aria-expanded") === "true") planToggle.setAttribute("aria-expanded", "false");
  }
  const onToggle = () => planToggle.setAttribute("aria-expanded", String(planToggle.getAttribute("aria-expanded") !== "true"));
  const onKey = (e) => { if (e.key === "Escape" && planToggle?.getAttribute("aria-expanded") === "true") { closePlan(); planToggle.focus(); } };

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
    if (!pictured) shown = film.rooms[poster].hold[0];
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
  planToggle?.addEventListener("click", onToggle);
  portrait.addEventListener("change", onOrientation);
  document.fonts?.ready.then(() => { if (!destroyed) { measure(); render(); } });

  // With the film, every label is a stop for the keyboard: Tab walks from room to room.
  rooms.forEach((r, i) => i && r.card?.setAttribute("tabindex", "0"));
  format = portrait.matches ? "tall" : "wide";
  measure();
  if (ids.has(location.hash.slice(1)) && location.hash !== "#top") jump(ids.get(location.hash.slice(1)));
  start();
  onScroll();
  shown = pictured ? shown : film.rooms[poster].hold[0];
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
    planToggle?.removeEventListener("click", onToggle);
    portrait.removeEventListener("change", onOrientation);
    walls.forEach((w) => { w.el.style.transform = ""; w.el.style.opacity = ""; w.el.removeAttribute("data-off"); });
    rooms.forEach((r, i) => {
      if (!r.card) return;
      r.card.style.opacity = "";
      r.card.style.transform = "";
      if (i) r.card.removeAttribute("tabindex");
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
