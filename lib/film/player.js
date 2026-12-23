// Plays the film by scrolling. Plain ES module, no dependencies.
//
//   const player = createPlayer({ canvas, manifest: '/film/manifest.json', format: 'wide' })
//   player.seek(position)   film time in frames, a float. Call it on every scroll
//   player.setHold(index)   the visitor stopped in hold `index`: its loop plays by the clock. null to leave
//   player.resize()         after the canvas changed size (a ResizeObserver also calls it)
//   player.destroy()
//   player.grain = false    film grain on or off
//   player.smooth = 'flow'  in-between frames when the scroll is slow: 'flow', 'blend' or false
// A format the manifest marks as pixel art (`pixel`, the size of a cell in film pixels) plays with both off, and is
// scaled to the screen here with hard edges instead of being left to the browser.
//
// Events (player.addEventListener): 'progress' {loaded, total, ready, count}, 'firstframe' {ms},
// 'stall' {frame, ms}, 'unsupported' {reason}. The canvas stays hidden until it has a picture,
// so whatever is behind it (the still in the page) shows until then and whenever the player gives up.

const MB = 1 << 20;
const MEMORY = { wide: 200 * MB, tall: 90 * MB };
const STIFFNESS = 30;          // playhead spring, rad/s. Critically damped, settles in about 0.2 s
const CUT = 48;                // a seek this far in one step is a jump, not a scroll
const SMOOTH_BELOW = 40;       // frames per second of playhead speed under which in-between frames are drawn
const CHANGEOVER = 0.18;       // seconds for a still to dissolve into video and back
const EXIT_FADE = 0.3;         // seconds for a loop's crossfade to let go after the visitor scrolls on
const LATER = 1000;            // added to the cost of pictures that don't fit in the cache
const GRAIN_FPS = 24;          // the grain changes with the film, never faster than this
const GRAIN_SIZE = 1.5;        // device pixels across one grain

export function createPlayer(options) {
  return new Player(options);
}

class Player extends EventTarget {
  constructor({ canvas, manifest, format = 'wide', onFrame = null, grain = true, smooth = 'flow', memory, force = false, codecs = ['av1', 'hevc'] }) {
    super();
    Object.assign(this, { canvas, format, onFrame, grain, smooth });
    this.target = 0;             // where the scroll wants the film
    this.x = 0;                  // the playhead, eased toward target
    this.v = 0;                  // its speed in frames per second
    this.dir = 1;
    this.offset = 0;             // how far a loop ran ahead of the scroll, absorbed as the visitor scrolls on
    this.hold = null;            // index of the hold being looped
    this.fadeAmount = 0;         // 1 while a loop's crossfade is in play
    this.visible = true;
    this.shown = null;           // what was drawn last
    this.started = performance.now();
    this.stalledSince = 0;
    this.counts = { decoded: 0, dropped: 0, stalls: 0, draws: 0, errors: 0, flows: 0, mainMs: 0, mainWorst: 0, uploadMs: 0, uploadWorst: 0 };
    canvas.style.visibility = 'hidden';
    this.preferred = codecs;
    this.ready = this.start(manifest, memory ?? MEMORY[format], force).catch((e) => this.fail(e.message || String(e)));
  }

  // ---------- public ----------

  seek(position, { cut = false } = {}) {
    const p = Math.max(0, Math.min(position, (this.frames ?? Infinity) - 1));
    const step = p - this.target;
    if (this.offset) {
      // A loop left the picture ahead of or behind the scroll. Let half of each scroll step take it up.
      const take = Math.min(Math.abs(this.offset), Math.abs(step) * 0.5);
      this.offset -= Math.sign(this.offset) * take;
    }
    this.target = p;
    if (cut || Math.abs(step) > CUT) {
      this.x = p;
      this.v = 0;
      this.offset = 0;
    }
    if (step) this.dir = Math.sign(step);
    this.wake();
  }

  setHold(index) {
    if (index === this.hold) return;
    if (index == null) {
      // Carry on from the picture on screen. The scroll catches up as the visitor scrolls.
      this.offset = this.x - this.target;
      this.v = 0;
    }
    this.hold = index ?? null;
    this.looping = false;
    this.wake();
  }

  resize() {
    if (!this.gl) return;
    const dpr = window.devicePixelRatio || 1;
    const cw = Math.max(1, this.canvas.clientWidth * dpr), ch = Math.max(1, this.canvas.clientHeight * dpr);
    const cover = Math.max(cw / this.width, ch / this.height);
    // Never draw more pixels than the film has: the browser scales the canvas up. Pixel art is the exception. It is
    // scaled by the shader at the screen's own resolution, so its cells keep their hard edges.
    const k = this.pixel ? 1 : Math.min(1, 1 / cover);
    const w = Math.round(cw * k), h = Math.round(ch * k);
    if (this.canvas.width !== w || this.canvas.height !== h) Object.assign(this.canvas, { width: w, height: h });
    this.cell = GRAIN_SIZE * (w / cw);      // a grain in canvas pixels: smaller where the browser scales the canvas up
    this.drawnKey = null;
    this.wake();
  }

  destroy() {
    this.dead = true;
    cancelAnimationFrame(this.raf);
    this.loader?.abort();
    try { this.decoder?.close(); } catch {}
    this.observers?.forEach((o) => o.disconnect());
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.renderer?.destroy();
  }

  stats() {
    return {
      codec: this.codec, rendition: this.rendition?.name, slots: this.cache?.slots.length,
      cached: this.cache?.where.size, gpuBytes: this.renderer?.bytes ?? 0,
      encodedBytes: this.loader?.loadedBytes ?? 0, ...this.counts,
    };
  }

  // ---------- setup ----------

  async start(manifest, memory, force) {
    if (!force && matchMedia('(prefers-reduced-motion: reduce)').matches) throw new Error('reduced-motion');
    if (!force && navigator.connection?.saveData) throw new Error('save-data');
    if (!('VideoDecoder' in window)) throw new Error('no-webcodecs');
    if (!('WebGL2RenderingContext' in window)) throw new Error('no-webgl2');
    this.base = location.href;
    if (typeof manifest === 'string') {
      this.base = new URL(manifest, location.href).href;
      manifest = await (await fetch(this.base)).json();
    }
    const base = this.base;
    const film = manifest.formats[this.format];
    // Pixel art is shown as it was drawn: whole frames only, and no grain over its flat colours.
    this.pixel = !!film.pixel;
    if (this.pixel) Object.assign(this, { grain: false, smooth: false });
    this.fps = manifest.fps;
    this.frames = manifest.frames;
    this.holds = manifest.holds.map((h) => ({ ...h, focus: h.focus[this.format] ?? [0.5, 0.5] }));
    this.segments = manifest.segments;
    this.x = this.target = Math.min(this.target, this.frames - 1);

    const choice = await choose(film.renditions, this.preferred);
    if (!choice) throw new Error('no-codec');
    Object.assign(this, choice);
    this.width = this.rendition.width;
    this.height = this.rendition.height;
    this.stillUrls = film.stills.map((s) => new URL(s.url, base).href);

    // Start downloading before setting up WebGL: compiling shaders takes longer than the first request needs.
    this.gopOf = new Int32Array(this.frames).fill(-1);    // first frame of each frame's group, once loaded
    const first = this.segmentOf(this.holds[0].frames[0]);
    this.loader = new Loader(this.files(), {
      ready: (i) => {
        this.loader.items[i].data.gops.forEach((g) => this.gopOf.fill(g.from, g.from, g.to));
        if (i === first) this.loader.request(first + 1, 'high');
        this.wake();
      },
      progress: (detail) => this.emit('progress', detail),
    });
    // The first hold, then the walk after it (one at a time, so the first picture comes as soon as it can),
    // then the rest when the page has settled.
    this.loader.request(first, 'high');

    this.renderer = new Renderer(this.canvas, this.width, this.height);
    if (this.pixel) this.renderer.screen = screen.width * screen.height * (window.devicePixelRatio || 1) ** 2;
    this.gl = this.renderer.init();
    if (!this.gl) throw new Error('no-webgl2');
    const layers = this.renderer.allocate(memory);
    if (layers < 8) throw new Error('no-memory');
    this.renderer.warm();
    this.cache = new Cache(this.renderer, layers);
    this.canvas.addEventListener('webglcontextlost', (e) => this.lost(e));
    this.canvas.addEventListener('webglcontextrestored', () => this.restored());
    const later = () => (window.requestIdleCallback ?? setTimeout)(() => this.loader.background(() => this.x), { timeout: 3000 });
    document.readyState === 'complete' ? later() : addEventListener('load', later, { once: true });

    this.makeDecoder();
    this.watchVisibility();
    this.resize();
  }

  files() {
    return this.rendition.codecs[this.codec].files.map((f, i) => ({
      url: new URL(f.url, this.base).href, bytes: f.bytes, from: this.segments[i].from, to: this.segments[i].to,
    }));
  }

  makeDecoder() {
    this.decoder = new VideoDecoder({ output: (f) => this.decoded(f), error: (e) => this.decodeError(e) });
    this.decoder.addEventListener?.('dequeue', () => this.pump());
    this.configured = null;
    this.pending = new Set();     // timestamps fed but not out yet
    this.job = null;
    this.flushing = false;
  }

  watchVisibility() {
    const io = new IntersectionObserver(([e]) => { this.onScreen = e.isIntersecting; this.updateVisible(); });
    io.observe(this.canvas);
    const ro = new ResizeObserver(() => this.resize());
    ro.observe(this.canvas);
    this.observers = [io, ro];
    this.onScreen = true;
    this.onVisibility = () => this.updateVisible();
    document.addEventListener('visibilitychange', this.onVisibility);
  }

  updateVisible() {
    this.visible = this.onScreen && document.visibilityState === 'visible';
    this.wake();
  }

  fail(reason) {
    if (this.dead) return;
    this.failed = reason;
    this.canvas.style.visibility = 'hidden';
    this.emit('unsupported', { reason });
    this.destroy();
  }

  emit(type, detail) {
    this.dispatchEvent(new CustomEvent(type, { detail }));
  }

  // ---------- the loop ----------

  wake() {
    if (this.raf || this.dead || !this.cache) return;
    this.raf = requestAnimationFrame((t) => this.tick(t));
  }

  tick(now) {
    this.raf = 0;
    if (!this.visible || this.lostContext) return;
    const begin = performance.now();
    const dt = Math.min(0.1, (now - (this.last ?? now)) / 1000);
    this.last = now;
    this.move(dt);
    const picture = this.pick(now);
    this.costs = this.plan(picture);
    this.pump();
    if (picture) this.draw(picture, now);
    const busy = this.hold != null || Math.abs(this.v) > 0.01 || Math.abs(this.target + this.offset - this.x) > 0.01
      || this.fadeAmount > 0.001 || this.changeover || this.pending.size || this.missing;
    if (busy) this.wake();
    else this.last = undefined;
    this.timed(begin);
  }

  timed(begin) {
    const ms = performance.now() - begin;
    this.counts.mainMs += ms;
    this.counts.mainWorst = Math.max(this.counts.mainWorst, ms);
  }

  /** Moves the playhead: a spring toward the scroll, or the clock inside a hold. */
  move(dt) {
    const hold = this.hold != null ? this.holds[this.hold] : null;
    this.fadeAmount = approach(this.fadeAmount, hold && this.looping ? 1 : 0, dt / EXIT_FADE);
    if (hold) {
      const [l0, l1] = hold.loop, [first] = hold.frames;
      if (this.looping) {
        this.x += dt * this.fps;
        if (this.x >= l1) this.x -= l1 - l0;
        this.v = 0;
        return;
      }
      // Anywhere in the hold before the loop's dissolve, the clock simply takes over. Outside it, glide in first.
      const goal = Math.min(Math.max(this.x, first), l1 - hold.fade - 1);
      if (Math.abs(this.x - goal) > 0.5) return this.spring(goal, dt);
      this.x = Math.round(this.x);     // the frame on screen now, so the clock starts without a step
      this.v = 0;
      this.looping = true;
      return;
    }
    this.spring(this.target + this.offset, dt);
    if (Math.abs(this.target + this.offset - this.x) < 0.002 && Math.abs(this.v) < 0.01) {
      this.x = this.target + this.offset;
      this.v = 0;
    }
  }

  /** One exact step of a critically damped spring. */
  spring(goal, dt) {
    const w = STIFFNESS, e = this.x - goal, k = Math.exp(-w * dt), c = this.v + w * e;
    this.x = goal + (e + c * dt) * k;
    this.v = (this.v - w * c * dt) * k;
    this.x = Math.max(0, Math.min(this.x, this.frames - 1));
  }

  /** Decides what to draw: frames a and b mixed by `mix`, pushed along their motion when `flow` is set. */
  pick(now) {
    const cache = this.cache, x = this.x, n = Math.floor(x);
    let want;
    const hold = this.hold != null && this.looping ? this.holds[this.hold] : null;
    const tail = this.fadeAmount > 0 ? this.holdAt(n) : null;
    if (tail && n >= tail.loop[1] - tail.fade && n < tail.loop[1]) {
      // The last frames of a loop dissolve into the ones before it starts, so the loop closes.
      const w = (n - (tail.loop[1] - tail.fade) + 1) / tail.fade * this.fadeAmount;
      want = { a: n, b: n - (tail.loop[1] - tail.loop[0]), mix: w };
    } else if (hold || !this.smooth || Math.abs(this.v) > SMOOTH_BELOW || x - n < 0.02 || x - n > 0.98) {
      const f = hold ? n : Math.round(x);
      want = { a: f, b: f, mix: 0 };
    } else {
      want = { a: n, b: n + 1, mix: x - n, flow: this.smooth === 'flow' };
    }
    want.frame = want.mix > 0.5 ? want.b : want.a;
    this.want = want.b === want.a + 1 ? want.a + want.mix : want.frame;

    let picture = want;
    if (!cache.has(want.a) || !cache.has(want.b)) {
      picture = null;
      const near = want.mix > 0.5 ? want.b : want.a;
      if (cache.has(near)) picture = { a: near, b: near, mix: 0, frame: near };
      else {
        const reach = Math.max(1, Math.min(12, Math.abs(this.v) * 0.12));
        const f = cache.nearest(near, reach);
        if (f != null) picture = { a: f, b: f, mix: 0, frame: f };
      }
      if (!picture) picture = this.stillFor(x);
    }
    this.missing = !picture || picture.frame !== want.frame;
    this.trackStall(want.frame, picture, now);
    if (!picture) return null;

    // A still dissolves into video (and back) instead of cutting.
    const kind = picture.a < 0 ? 'still' : 'video';
    if (this.shown && this.shown.kind !== kind && this.shown.a !== picture.a) {
      this.changeover = { from: this.shown.a, start: now };
    }
    if (this.changeover) {
      const p = (now - this.changeover.start) / 1000 / CHANGEOVER;
      if (p >= 1 || !cache.has(this.changeover.from)) this.changeover = null;
      else picture = { a: picture.a, b: this.changeover.from, mix: 1 - smoothstep(p), frame: picture.frame };
    }
    picture.kind = kind;
    return picture;
  }

  trackStall(frame, picture, now) {
    const resting = Math.abs(this.v) < 2 && this.firstShown;     // before the first frame, the page's still is showing
    if (resting && (!picture || picture.frame !== frame)) {
      this.stalledSince ||= now;
      if (now - this.stalledSince > 150 && !this.stallReported) {
        this.stallReported = true;
        this.counts.stalls++;
        this.emit('stall', { frame, ms: Math.round(now - this.stalledSince) });
      }
    } else {
      this.stalledSince = 0;
      this.stallReported = false;
    }
  }

  stillFor(x) {
    let best = null;
    this.holds.forEach((h, i) => { if (!best || Math.abs(h.frames[0] - x) < Math.abs(best.h.frames[0] - x)) best = { h, i }; });
    if (Math.abs(best.h.frames[0] - x) > 60) return this.kept();
    const key = -1 - best.i;
    if (this.cache.has(key)) return { a: key, b: key, mix: 0, frame: key };
    if (this.firstShown) this.loadStill(best.i);     // before that the page's own still is showing
    return this.kept();
  }

  /** What is on screen, kept there until the wanted picture is decoded. One frame of it: a mix of two can hold two
   *  groups in the cache, and in a small cache (33 slots on a phone) the wanted group then never fits. */
  kept() {
    const s = this.shown;
    if (!s) return null;
    const f = s.mix > 0.5 ? s.b : s.a;
    return this.cache.has(f) ? { a: f, b: f, mix: 0, frame: f } : { ...s };
  }

  async loadStill(i) {
    if (this.stillLoading?.has(i)) return;
    (this.stillLoading ??= new Set()).add(i);
    try {
      const blob = await (await fetch(this.stillUrls[i], { priority: 'high' })).blob();
      const bitmap = await createImageBitmap(blob, { resizeWidth: this.width, resizeHeight: this.height, resizeQuality: this.pixel ? 'pixelated' : 'high' });
      if (!this.dead && !this.lostContext) this.cache.put(-1 - i, bitmap, this.costs, -0.5);
      bitmap.close();
    } catch {}
    this.stillLoading.delete(i);
    this.wake();
  }

  holdAt(f) {
    return this.holds.find((h) => f >= h.frames[0] && f < h.loop[1]) ?? null;
  }

  /** How soon each frame will be needed, in seconds. The cache keeps the soonest, the decoder fetches them in order. */
  plan(picture) {
    const costs = new Map();
    const add = (f, c) => { if (f >= 0 && f < this.frames && !(costs.get(f) <= c)) costs.set(f, c); };
    const fps = this.fps, xi = Math.floor(this.x), room = this.cache.slots.length;
    const hold = this.hold != null ? this.holds[this.hold] : null;
    if (hold && this.looping) {
      const [l0, l1] = hold.loop, L = l1 - l0;
      for (let f = l0; f < l1; f++) add(f, mod(f - xi, L) / fps);
      for (let f = l0 - hold.fade; f < l0; f++) add(f, mod(f + L - xi, L) / fps);
    } else {
      const speed = Math.max(Math.abs(this.v), fps), dir = this.dir;
      for (let d = 0; d < room * 0.6; d++) add(xi + dir * d, d / speed);
      for (let d = 1; d < room * 0.3; d++) add(xi - dir * d, 0.05 + 2 * d / fps);
      const goal = Math.floor(this.target + this.offset);
      for (let d = -2; d <= 3; d++) add(goal + d, 0.02 + Math.abs(d) / fps);
    }
    if (picture) { costs.set(picture.a, -1); costs.set(picture.b, -1); }
    if (this.changeover) costs.set(this.changeover.from, -1);
    // Pictures come out of the decoder a group at a time, so a group is worth what its most urgent picture is worth.
    // That also keeps the group on screen whole until the playhead leaves it.
    const best = new Map();
    for (const [f, c] of costs) {
      const g = f >= 0 ? this.gopOf[f] : -1;
      if (g >= 0 && !(best.get(g) <= c)) best.set(g, c);
    }
    for (const [g, c] of best) for (let f = g; f < this.frames && this.gopOf[f] === g; f++) costs.set(f, c);
    for (const [key] of this.cache.where) if (key < 0 && !costs.has(key)) costs.set(key, key === picture?.a ? -1 : 0.5 + Math.abs(this.holds[-1 - key].frames[0] - this.x) / fps);

    // Fill the cache a whole group at a time, most urgent first. Whatever doesn't fit goes to the back of the line,
    // so a group is never decoded only to have half of it thrown away.
    let free = this.cache.slots.length;
    const done = new Set();
    for (const [f, c] of [...costs].sort((a, b) => a[1] - b[1])) {
      if (done.has(f)) continue;
      const g = f >= 0 ? this.gopOf[f] : -1;
      const group = g >= 0 ? [] : [f];
      if (!group.length) for (let k = g; k < this.frames && this.gopOf[k] === g; k++) if (!done.has(k)) group.push(k);
      group.forEach((k) => done.add(k));
      if (group.length <= free) free -= group.length;
      else group.forEach((k) => costs.set(k, (costs.get(k) ?? c) + LATER));
    }
    return costs;
  }

  // ---------- decoding ----------

  segmentOf(f) {
    let i = 0;
    while (i < this.segments.length - 1 && this.segments[i + 1].from <= f) i++;
    return i;
  }

  /** The most urgent group of pictures that isn't decoded yet, or null. */
  nextJob() {
    const keep = [...this.costs].filter(([f, c]) => f >= 0 && c < LATER).sort((a, b) => a[1] - b[1]);
    const fast = Math.abs(this.v) > 8 * this.fps;
    const landing = Math.floor(this.target + this.offset);
    for (const [f, cost] of keep) {
      if (this.cache.has(f) || this.pending.has(f)) continue;
      const s = this.segmentOf(f), seg = this.loader.items[s];
      if (!seg.data) {
        if (cost < 2) this.loader.request(s, cost < 0.5 ? 'high' : 'auto');
        continue;
      }
      const gop = seg.data.gops.find((g) => f >= g.from && f < g.to);
      if (!gop || seg.data.broken?.has(gop)) continue;
      // Racing past: decode only the key picture of each group, the landing gets the whole group.
      if (fast && !(landing >= gop.from && landing < gop.to)) {
        const key = seg.data.chunks[gop.start].pts;
        if (this.cache.has(key) || this.pending.has(key)) continue;
        return { seg: seg.data, gop, next: gop.start, end: gop.start + 1 };
      }
      return { seg: seg.data, gop, next: gop.start, end: gop.end };
    }
    return null;
  }

  pump() {
    const dec = this.decoder;
    if (!dec || dec.state === 'closed' || !this.visible || this.lostContext || !this.costs) return;
    let idle = false;
    while (dec.decodeQueueSize < 3) {
      if (!this.job) this.job = this.nextJob();
      if (!this.job) { idle = true; break; }
      const job = this.job, c = job.seg.chunks[job.next];
      if (job.next === job.gop.start) this.configure(job.seg);
      dec.decode(new EncodedVideoChunk({
        type: c.key ? 'key' : 'delta', timestamp: c.pts, duration: 1,
        data: new Uint8Array(job.seg.buf, c.at, c.size),
      }));
      this.pending.add(c.pts);
      if (++job.next >= job.end) this.job = null;
    }
    // Some decoders hold back their last pictures until told there is no more.
    if (idle && this.pending.size && !this.flushing) {
      this.flushing = true;
      const flushed = [...this.pending];
      dec.flush().catch(() => {}).finally(() => {
        this.flushing = false;
        flushed.forEach((f) => this.pending.delete(f));
        this.wake();
      });
    }
  }

  configure(seg) {
    const h = seg.header;
    const key = `${h.codec}|${h.description}|${h.width}x${h.height}`;
    if (this.configured === key) return;
    this.decoder.configure({
      codec: h.codec, codedWidth: h.width, codedHeight: h.height, optimizeForLatency: true,
      ...(seg.description && { description: seg.description }),
      colorSpace: h.color,
    });
    this.configured = key;
  }

  decoded(frame) {
    const begin = performance.now(), f = frame.timestamp;
    this.pending.delete(f);
    if (this.viaBitmap && frame instanceof VideoFrame) return this.throughBitmap(frame);
    let slot = -1;
    if (!this.dead && !this.lostContext && !this.cache.has(f)) {
      try {
        slot = this.cache.put(f, frame, this.costs);
      } catch (e) {
        if (!(frame instanceof VideoFrame)) throw e;
        this.viaBitmap = true;     // this browser can't upload a VideoFrame straight into WebGL
        return this.throughBitmap(frame);
      }
      if (slot < 0) this.counts.dropped++;
    }
    if (slot >= 0) {
      this.counts.decoded++;
      const ms = performance.now() - begin;
      this.counts.uploadMs += ms;
      this.counts.uploadWorst = Math.max(this.counts.uploadWorst, ms);
    }
    frame.close();
    this.wake();
    this.timed(begin);
  }

  throughBitmap(frame) {
    const f = frame.timestamp;
    this.pending.add(f);
    createImageBitmap(frame)
      .then((bitmap) => { bitmap.timestamp = f; this.decoded(bitmap); }, () => this.pending.delete(f))
      .finally(() => frame.close());
  }

  decodeError(e) {
    this.counts.errors++;
    console.warn('player: decoder error', e?.message ?? e);
    const gop = this.job?.gop;
    if (gop) (this.job.seg.broken ??= new Set()).add(gop);
    if (!this.counts.decoded && this.counts.errors >= 2) return this.switchCodec();
    if (this.counts.errors > 20) return this.fail('decode');
    this.makeDecoder();
    this.wake();
  }

  /** The first codec failed before showing anything: try the next one this browser claims to play. */
  async switchCodec() {
    const rest = this.codecs.slice(this.codecs.indexOf(this.codec) + 1);
    if (!rest.length) return this.fail('decode');
    this.codec = rest[0];
    this.counts.errors = 0;
    this.loader.replace(this.files());
    this.loader.request(this.segmentOf(this.x), 'high');
    this.makeDecoder();
    this.wake();
  }

  // ---------- drawing ----------

  draw(picture, now) {
    const focus = this.focusAt(this.x);
    const W = this.width, H = this.height, cw = this.canvas.width, ch = this.canvas.height;
    const s = Math.max(cw / W, ch / H);
    const rect = [(cw - W * s) * focus[0], (ch - H * s) * focus[1], W * s, H * s];
    // A new grain pattern for each new film frame drawn, at most 24 a second, and none while the film stands still.
    if (picture.frame !== this.grainFrame && now - (this.grainAt ?? -Infinity) >= 1000 / GRAIN_FPS - 2) {
      this.grainFrame = picture.frame;
      this.grainAt = now;
      this.grainSeed = ((this.grainSeed ?? 0) + 1) >>> 0;
    }
    const seed = this.grainSeed;
    const key = `${picture.a}|${picture.b}|${picture.mix.toFixed(3)}|${rect.map(Math.round)}|${this.grain}|${seed}|${cw}x${ch}`;
    if (key === this.drawnKey) return;
    const cache = this.cache;
    let flow = null;
    if (picture.flow && picture.mix > 0 && this.renderer.flowReady) {
      flow = this.renderer.flow(cache.layer(picture.a), cache.layer(picture.b), `${picture.a}`);
      if (flow) this.counts.flows++;
    }
    this.renderer.draw({
      a: cache.layer(picture.a), b: cache.layer(picture.b), mix: picture.mix, flow,
      rect, grain: this.grain ? 1 : 0, seed, cell: this.cell ?? 1, crisp: this.pixel ? 1 : 0,
    });
    this.drawnKey = key;
    this.shown = picture;
    this.counts.draws++;
    if (!this.firstShown && picture.a >= 0) {
      this.firstShown = true;
      this.emit('firstframe', { ms: Math.round(now - this.started) });
    }
    if (this.canvas.style.visibility === 'hidden') this.canvas.style.visibility = '';
    this.onFrame?.({
      time: now, position: this.x, target: this.target, offset: this.offset, speed: this.v,
      hold: this.looping ? this.hold : null, gliding: this.hold != null && !this.looping,
      a: picture.a, b: picture.b, mix: picture.mix, flow: !!flow, frame: picture.frame, wanted: this.want,
      rect, canvas: this.canvas, gl: this.gl,
    });
  }

  /** Where the picture is anchored when it is cropped: fixed in a hold, eased along the walks. */
  focusAt(x) {
    const hs = this.holds;
    if (x <= hs[0].frames[1]) return hs[0].focus;
    for (let i = 1; i < hs.length; i++) {
      const a = hs[i - 1], b = hs[i];
      if (x < b.frames[0]) {
        const t = smoothstep((x - a.frames[1]) / (b.frames[0] - a.frames[1]));
        return [a.focus[0] + (b.focus[0] - a.focus[0]) * t, a.focus[1] + (b.focus[1] - a.focus[1]) * t];
      }
      if (x <= b.frames[1]) return b.focus;
    }
    return hs.at(-1).focus;
  }

  lost(e) {
    e.preventDefault();
    this.lostContext = true;
    this.canvas.style.visibility = 'hidden';
    this.shown = null;
    this.drawnKey = null;
    this.cache.clear();
    try { this.decoder.close(); } catch {}
    this.emit('stall', { frame: Math.round(this.x), ms: 0, reason: 'context-lost' });
  }

  restored() {
    this.renderer.init();
    this.renderer.allocate(this.renderer.memory);
    this.renderer.warm();
    this.lostContext = false;
    this.makeDecoder();
    this.resize();
  }
}

// ---------- choosing what to play ----------

/** The rendition that covers this screen with the fewest pixels, and the first codec it can decode. */
async function choose(renditions, preferred) {
  const dpr = window.devicePixelRatio || 1;
  const sw = screen.width * dpr, sh = screen.height * dpr;
  const weak = (navigator.deviceMemory ?? 8) <= 2 || (navigator.hardwareConcurrency ?? 8) <= 2;
  const bySize = [...renditions].sort((a, b) => a.width * a.height - b.width * b.height);
  const covering = (r) => Math.max(Math.min(sw, sh) / Math.min(r.width, r.height), Math.max(sw, sh) / Math.max(r.width, r.height)) <= 1.05;
  const rendition = weak ? bySize[0] : bySize.find(covering) ?? bySize.at(-1);
  const codecs = [];
  for (const name of preferred) {
    const c = rendition.codecs[name];
    if (!c) continue;
    try {
      const { supported } = await VideoDecoder.isConfigSupported({ codec: c.codec, codedWidth: rendition.width, codedHeight: rendition.height });
      if (supported) codecs.push(name);
    } catch {}
  }
  return codecs.length ? { rendition, codec: codecs[0], codecs } : null;
}

// ---------- loading ----------

class Loader {
  constructor(files, { ready, progress }) {
    this.on = { ready, progress };
    this.abortController = new AbortController();
    this.replace(files);
  }

  replace(files) {
    this.abortController.abort();
    this.abortController = new AbortController();
    this.items = files.map((f) => ({ ...f, state: 'idle', data: null, tries: 0 }));
    this.loadedBytes = 0;
    this.active = 0;
  }

  get total() { return this.items.reduce((s, i) => s + i.bytes, 0); }

  request(i, priority = 'auto') {
    const item = this.items[i];
    if (!item || item.state === 'loading' || item.state === 'ready' || item.state === 'failed') return;
    item.state = 'loading';
    this.active++;
    const { signal } = this.abortController;
    fetch(item.url, { priority, signal })
      .then((r) => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); })
      .then((buf) => {
        item.data = parse(buf);
        item.state = 'ready';
        this.loadedBytes += buf.byteLength;
        const ready = this.items.filter((x) => x.state === 'ready').length;
        this.on.progress({ loaded: this.loadedBytes, total: this.total, ready, count: this.items.length });
        this.on.ready(i);
      })
      .catch((e) => {
        if (e.name === 'AbortError') return;
        item.state = ++item.tries < 3 ? 'idle' : 'failed';
        if (item.state === 'idle') setTimeout(() => this.request(i, priority), 1000 * item.tries);
      })
      .finally(() => { if (!signal.aborted) { this.active--; this.next?.(); } });
  }

  /** Loads the rest one at a time, nearest to the playhead first, at low priority. */
  background(where) {
    this.next = () => {
      if (this.active > 0) return;
      const x = where();
      const idle = this.items.map((item, i) => ({ item, i })).filter(({ item }) => item.state === 'idle');
      if (!idle.length) return;
      const dist = ({ item }) => Math.max(item.from - x, x - item.to, 0);
      idle.sort((a, b) => dist(a) - dist(b));
      this.request(idle[0].i, 'low');
    };
    this.next();
  }

  abort() { this.abortController.abort(); this.next = null; }
}

/** Reads one of our segment files: "WALK", u32 header length, JSON header, chunks. */
function parse(buf) {
  const view = new DataView(buf);
  if (view.getUint32(0, false) !== 0x57414c4b) throw new Error('not a segment');
  const length = view.getUint32(4, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, length)));
  let at = 8 + length;
  const chunks = header.chunks.map(([size, pts, key]) => { const c = { at, size, pts, key: !!key }; at += size; return c; });
  const gops = [];
  chunks.forEach((c, i) => {
    if (c.key || !gops.length) gops.push({ start: i, end: i, from: Infinity, to: -Infinity });
    const g = gops.at(-1);
    g.end = i + 1;
    g.from = Math.min(g.from, c.pts);
    g.to = Math.max(g.to, c.pts + 1);
  });
  const description = header.description ? Uint8Array.from(atob(header.description), (ch) => ch.charCodeAt(0)) : null;
  return { header, buf, chunks, gops, description };
}

// ---------- the decoded pictures ----------

/** A fixed number of GPU slots. Frames are keyed by film frame, stills by -1 - room. */
class Cache {
  constructor(renderer, size) {
    this.renderer = renderer;
    this.slots = new Array(size).fill(null);
    this.where = new Map();
  }

  has(key) { return this.where.has(key); }
  layer(key) { return this.where.get(key); }

  nearest(f, reach) {
    for (let d = 1; d <= reach; d++) {
      if (this.where.has(f - d) && f - d >= 0) return f - d;
      if (this.where.has(f + d)) return f + d;
    }
    return null;
  }

  /** Stores the picture unless everything cached is needed sooner. Returns its slot or -1. */
  put(key, source, costs, cost = costs?.get(key) ?? Infinity) {
    let slot = this.slots.indexOf(null);
    if (slot < 0) {
      let worst = -Infinity;
      this.slots.forEach((k, i) => {
        const c = costs?.get(k) ?? Infinity;
        if (c > worst) { worst = c; slot = i; }
      });
      if (worst <= cost) return -1;
    }
    this.renderer.upload(source, slot);
    this.where.delete(this.slots[slot]);
    this.slots[slot] = key;
    this.where.set(key, slot);
    return slot;
  }

  clear() {
    this.slots.fill(null);
    this.where.clear();
  }
}

// ---------- WebGL ----------

const VERTEX = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID & 1) << 2) - 1.0, float((gl_VertexID & 2) << 1) - 1.0);
  gl_Position = vec4(p, 0.0, 1.0);
}`;

// Pictures are stored as BT.709 full range Y'CbCr, 4:2:0, so a 1080p frame costs 3 MB instead of 8.
const TO_LUMA = `#version 300 es
precision highp float;
uniform sampler2D src;
out vec4 o;
void main() {
  vec3 c = texelFetch(src, ivec2(gl_FragCoord.xy), 0).rgb;
  o = vec4(dot(c, vec3(0.2126, 0.7152, 0.0722)), 0.0, 0.0, 1.0);
}`;

const TO_CHROMA = `#version 300 es
precision highp float;
uniform sampler2D src;
out vec4 o;
void main() {
  vec3 c = texture(src, gl_FragCoord.xy * 2.0 / vec2(textureSize(src, 0))).rgb;   // the mean of a 2x2 block
  float y = dot(c, vec3(0.2126, 0.7152, 0.0722));
  o = vec4((c.b - y) / 1.8556 + 0.5, (c.r - y) / 1.5748 + 0.5, 0.0, 1.0);
}`;

const SHOW = `#version 300 es
precision highp float;
precision highp sampler2DArray;
uniform sampler2DArray Y, C;
uniform sampler2D flow;
uniform float a, b, mixAB, useFlow, grain, cell, crisp;
uniform vec4 rect;
uniform vec2 size;
uniform uint seed;
out vec4 o;

// For pixel art: where to sample a plane of n texels so that each texel keeps its own colour and only the one screen
// pixel that straddles two of them is a mix. Scaled down, it is plain filtering.
vec2 snap(vec2 uv, vec2 n) {
  vec2 p = uv * n - 0.5, i = floor(p);
  return (i + 0.5 + clamp((p - i - 0.5) * max(rect.zw / n, vec2(1.0)) + 0.5, 0.0, 1.0)) / n;
}

vec3 rgb(vec2 uv, float layer) {
  vec2 uy = uv, uc = uv;
  if (crisp > 0.5) {
    uy = snap(uv, vec2(textureSize(Y, 0).xy));
    uc = snap(uv, vec2(textureSize(C, 0).xy));
  }
  float y = texture(Y, vec3(uy, layer)).r;
  vec2 c = texture(C, vec3(uc, layer)).rg - 0.5;
  return vec3(y + 1.5748 * c.y, y - 0.1873 * c.x - 0.4681 * c.y, y + 1.8556 * c.x);
}

uint hash(uint x) {
  x ^= x >> 16; x *= 0x7feb352du; x ^= x >> 15; x *= 0x846ca68bu; x ^= x >> 16;
  return x;
}

float noise(uvec2 p, uint s) {
  return float(hash(p.x + hash(p.y + hash(s)))) / 4294967295.0;
}

void main() {
  vec2 uv = (vec2(gl_FragCoord.x, size.y - gl_FragCoord.y) - rect.xy) / rect.zw;
  vec2 ua = uv, ub = uv;
  if (useFlow > 0.5) {
    // Each frame is pushed along the motion toward the moment between them, then the two are mixed.
    vec2 f = texture(flow, uv).xy;
    ua = uv - mixAB * f;
    ub = uv + (1.0 - mixAB) * f;
  }
  vec3 c = mix(rgb(ua, a), rgb(ub, b), mixAB);
  if (useFlow > 0.5) {
    // Where pushing the frames made them disagree more than leaving them alone, the motion estimate is wrong:
    // fall back to a dissolve there, so a bad estimate can't look worse than no estimate.
    vec3 pa = rgb(uv, a), pb = rgb(uv, b);
    vec3 wa = rgb(ua, a), wb = rgb(ub, b);
    float moved = dot(abs(wa - wb), vec3(0.333)), still = dot(abs(pa - pb), vec3(0.333));
    c = mix(c, mix(pa, pb, mixAB), smoothstep(0.0, 0.06, moved - still));
  }
  if (grain > 0.0) {
    // Fine grain, about 1.5 device pixels across: noise on a coarser lattice, smoothly interpolated. About 1.2% at
    // its strongest, in the midtones; it falls away in deep shadow and in the highlights, as it does on film.
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    vec2 g = gl_FragCoord.xy / cell, f = fract(g);
    uvec2 q = uvec2(g);
    f = f * f * (3.0 - 2.0 * f);
    float v = mix(mix(noise(q, seed), noise(q + uvec2(1u, 0u), seed), f.x),
                  mix(noise(q + uvec2(0u, 1u), seed), noise(q + uvec2(1u, 1u), seed), f.x), f.y) - 0.5;
    c += v * 0.024 * grain * smoothstep(0.02, 0.22, l) * (1.0 - smoothstep(0.6, 0.95, l));
    // Then half a step of triangular dither at every pixel, so dark rooms and big bright walls never band.
    uvec2 p = uvec2(gl_FragCoord.xy);
    c += (noise(p, seed + 7919u) + noise(p, seed + 104729u) - 1.0) * 0.5 * grain / 255.0;
  }
  o = vec4(c, 1.0);
}`;

class Renderer {
  constructor(canvas, width, height) {
    Object.assign(this, { canvas, width, height });
  }

  init() {
    const gl = this.canvas.getContext('webgl2', {
      alpha: false, antialias: false, depth: false, stencil: false, premultipliedAlpha: false,
      preserveDrawingBuffer: false, powerPreference: 'high-performance',
    });
    if (!gl) return null;
    this.gl = gl;
    this.programs = {
      luma: program(gl, TO_LUMA), chroma: program(gl, TO_CHROMA), show: program(gl, SHOW),
    };
    this.fbo = gl.createFramebuffer();
    this.vao = gl.createVertexArray();
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    this.incoming = texture(gl, gl.TEXTURE_2D, gl.RGBA8, this.width, this.height, 1, gl.LINEAR);
    this.flowState = Flow.create(gl, this.width, this.height);
    this.flowReady = !!this.flowState;
    return gl;
  }

  /** Draws once with every program into a scrap target. Drivers compile on first use, which would stall a scroll. */
  warm() {
    const gl = this.gl;
    const scrap = texture(gl, gl.TEXTURE_2D, gl.RGBA8, 4, 4, 1, gl.NEAREST);
    const flat = texture(gl, gl.TEXTURE_2D, gl.RGBA8, 1, 1, 1, gl.NEAREST);
    const array = texture(gl, gl.TEXTURE_2D_ARRAY, gl.RGBA8, 1, 1, 1, gl.NEAREST);
    gl.bindVertexArray(this.vao);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, scrap, 0);
    gl.viewport(0, 0, 4, 4);
    for (const p of [...Object.values(this.programs), ...Object.values(this.flowState?.programs ?? {})]) {
      gl.useProgram(p.id);
      p.samplers.forEach(([name, type], unit) => bindTexture(gl, unit, type === gl.SAMPLER_2D_ARRAY ? gl.TEXTURE_2D_ARRAY : gl.TEXTURE_2D, type === gl.SAMPLER_2D_ARRAY ? array : flat, p[name]));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    [scrap, flat, array].forEach((t) => gl.deleteTexture(t));
  }

  /** Allocates as many picture slots as fit in `memory` bytes, next to what the rest needs. */
  allocate(memory) {
    const gl = this.gl, W = this.width, H = this.height;
    this.memory = memory;
    // The canvas is double buffered. It never has more pixels than the film (see resize), except for pixel art,
    // where it can have the screen's.
    const fixed = W * H * 4 + Math.max(W * H, this.screen ?? 0) * 8 + (this.flowState?.bytes ?? 0);
    const perFrame = W * H * 1.5;
    const layers = Math.min(gl.getParameter(gl.MAX_ARRAY_TEXTURE_LAYERS), Math.floor((memory - fixed) / perFrame));
    this.Y = texture(gl, gl.TEXTURE_2D_ARRAY, gl.R8, W, H, layers, gl.LINEAR);
    this.C = texture(gl, gl.TEXTURE_2D_ARRAY, gl.RG8, W / 2, H / 2, layers, gl.LINEAR);
    this.bytes = fixed + layers * perFrame;
    return layers;
  }

  /** Copies a VideoFrame or ImageBitmap into slot `layer`. */
  upload(source, layer) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.incoming);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, this.width, this.height, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.bindVertexArray(this.vao);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    for (const [plane, prog, w, h] of [[this.Y, 'luma', this.width, this.height], [this.C, 'chroma', this.width / 2, this.height / 2]]) {
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, plane, 0, layer);
      gl.viewport(0, 0, w, h);
      gl.useProgram(this.programs[prog].id);
      bindTexture(gl, 0, gl.TEXTURE_2D, this.incoming, this.programs[prog].src);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  flow(a, b, key) {
    return this.flowState.compute(this, a, b, key);
  }

  draw({ a, b, mix, flow, rect, grain, seed, cell, crisp }) {
    const gl = this.gl, p = this.programs.show;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindVertexArray(this.vao);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.useProgram(p.id);
    bindTexture(gl, 0, gl.TEXTURE_2D_ARRAY, this.Y, p.Y);
    bindTexture(gl, 1, gl.TEXTURE_2D_ARRAY, this.C, p.C);
    bindTexture(gl, 2, gl.TEXTURE_2D, flow ?? this.incoming, p.flow);
    gl.uniform1f(p.a, a);
    gl.uniform1f(p.b, b);
    gl.uniform1f(p.mixAB, mix);
    gl.uniform1f(p.useFlow, flow ? 1 : 0);
    gl.uniform1f(p.grain, grain);
    gl.uniform1f(p.cell, cell);
    gl.uniform1f(p.crisp, crisp);
    gl.uniform4f(p.rect, ...rect);
    gl.uniform2f(p.size, this.canvas.width, this.canvas.height);
    gl.uniform1ui(p.seed, seed >>> 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  destroy() {
    this.gl?.getExtension('WEBGL_lose_context')?.loseContext();
  }
}

// ---------- in-between frames ----------

// Coarse to fine Lucas-Kanade on quarter resolution luma. Finds how each part of the picture moved between two
// frames, so the in-between can push both frames halfway instead of laying one over the other.
const DOWN_FIRST = `#version 300 es
precision highp float;
precision highp sampler2DArray;
uniform sampler2DArray Y;
uniform float layer;
uniform vec2 texel;      // of the full size picture
out vec4 o;
void main() {
  vec2 uv = gl_FragCoord.xy * 4.0 * texel;   // four bilinear taps make a 4x4 box
  float s = texture(Y, vec3(uv + vec2(-texel.x, -texel.y), layer)).r + texture(Y, vec3(uv + vec2(texel.x, -texel.y), layer)).r
          + texture(Y, vec3(uv + vec2(-texel.x, texel.y), layer)).r + texture(Y, vec3(uv + texel, layer)).r;
  o = vec4(s * 0.25, 0.0, 0.0, 1.0);
}`;

const DOWN = `#version 300 es
precision highp float;
uniform sampler2D src;
out vec4 o;
void main() { o = texture(src, gl_FragCoord.xy * 2.0 / vec2(textureSize(src, 0))); }`;

const LK = `#version 300 es
precision highp float;
uniform sampler2D A, B, F;
uniform float coarse;     // 1 at the coarsest level: there is no flow yet to start from
out vec4 o;
void main() {
  vec2 size = vec2(textureSize(A, 0)), texel = 1.0 / size;
  vec2 uv = gl_FragCoord.xy * texel;
  vec2 f = coarse > 0.5 ? vec2(0.0) : texture(F, uv).xy;
  float xx = 2e-3, xy = 0.0, yy = 2e-3, xt = 0.0, yt = 0.0;   // flat, dark areas keep the flow they were given
  for (int j = -3; j <= 3; j++) for (int i = -3; i <= 3; i++) {
    vec2 q = uv + vec2(i, j) * texel;
    float w = exp(-float(i * i + j * j) / 8.0);
    float gx = (texture(A, q + vec2(texel.x, 0.0)).r - texture(A, q - vec2(texel.x, 0.0)).r) * 0.5;
    float gy = (texture(A, q + vec2(0.0, texel.y)).r - texture(A, q - vec2(0.0, texel.y)).r) * 0.5;
    float gt = texture(B, q + f).r - texture(A, q).r;
    xx += w * gx * gx; xy += w * gx * gy; yy += w * gy * gy; xt += w * gx * gt; yt += w * gy * gt;
  }
  float det = xx * yy - xy * xy;
  vec2 d = det > 1e-9 ? -vec2(yy * xt - xy * yt, xx * yt - xy * xt) / det : vec2(0.0);
  d = clamp(d, -2.0, 2.0);   // one level can't be trusted for more than a couple of its pixels
  vec2 g = f + d * texel;
  if (any(isnan(g))) g = f;
  o = vec4(clamp(g, -0.06, 0.06), 0.0, 1.0);   // nothing in this film moves a sixteenth of the picture in a frame
}`;

const SMOOTH = `#version 300 es
precision highp float;
uniform sampler2D F;
out vec4 o;
void main() {
  vec2 texel = 1.0 / vec2(textureSize(F, 0)), uv = gl_FragCoord.xy * texel;
  vec2 s = vec2(0.0); float n = 0.0;
  for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++) {
    float w = exp(-float(i * i + j * j) / 4.0);
    s += w * texture(F, uv + vec2(i, j) * texel).xy; n += w;
  }
  o = vec4(s / n, 0.0, 1.0);
}`;

class Flow {
  static create(gl, width, height) {
    if (!gl.getExtension('EXT_color_buffer_float')) return null;
    const f = new Flow();
    f.gl = gl;
    f.levels = [];
    let w = width >> 2, h = height >> 2, bytes = 0;
    for (let i = 0; i < 4; i++) {
      const tex = (format) => texture(gl, gl.TEXTURE_2D, format, w, h, 1, gl.LINEAR, gl.CLAMP_TO_EDGE);
      f.levels.push({ w, h, A: tex(gl.R16F), B: tex(gl.R16F), F: [tex(gl.RG16F), tex(gl.RG16F)] });
      bytes += w * h * 12;
      w = Math.max(1, w >> 1);
      h = Math.max(1, h >> 1);
    }
    f.bytes = bytes;
    f.programs = { first: program(gl, DOWN_FIRST), down: program(gl, DOWN), lk: program(gl, LK), smooth: program(gl, SMOOTH) };
    f.fbo = gl.createFramebuffer();
    return f;
  }

  pass(prog, target, w, h, textures, uniforms = {}) {
    const gl = this.gl, p = this.programs[prog];
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target, 0);
    gl.viewport(0, 0, w, h);
    gl.useProgram(p.id);
    Object.entries(textures).forEach(([name, [kind, tex]], unit) => bindTexture(gl, unit, kind, tex, p[name]));
    for (const [name, v] of Object.entries(uniforms)) Array.isArray(v) ? gl.uniform2f(p[name], ...v) : gl.uniform1f(p[name], v);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  compute(r, a, b, key) {
    if (key === this.key) return this.result;
    const gl = this.gl, L = this.levels, T2 = gl.TEXTURE_2D;
    gl.bindVertexArray(r.vao);
    const texel = [1 / r.width, 1 / r.height];
    this.pass('first', L[0].A, L[0].w, L[0].h, { Y: [gl.TEXTURE_2D_ARRAY, r.Y] }, { layer: a, texel });
    this.pass('first', L[0].B, L[0].w, L[0].h, { Y: [gl.TEXTURE_2D_ARRAY, r.Y] }, { layer: b, texel });
    for (let i = 1; i < L.length; i++) {
      this.pass('down', L[i].A, L[i].w, L[i].h, { src: [T2, L[i - 1].A] });
      this.pass('down', L[i].B, L[i].w, L[i].h, { src: [T2, L[i - 1].B] });
    }
    let flow = null;
    for (let i = L.length - 1; i >= 0; i--) {
      const lv = L[i];
      for (let it = 0; it < 3; it++) {
        const out = lv.F[it & 1];
        this.pass('lk', out, lv.w, lv.h, { A: [T2, lv.A], B: [T2, lv.B], F: [T2, flow ?? lv.F[1]] }, { coarse: flow ? 0 : 1 });
        flow = out;
      }
    }
    const lv = L[0], smooth = flow === lv.F[0] ? lv.F[1] : lv.F[0];
    this.pass('smooth', smooth, lv.w, lv.h, { F: [T2, flow] });
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.key = key;
    this.result = smooth;
    return smooth;
  }
}

// ---------- small helpers ----------

function program(gl, fragment) {
  const shader = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s));
    return s;
  };
  const id = gl.createProgram();
  gl.attachShader(id, shader(gl.VERTEX_SHADER, VERTEX));
  gl.attachShader(id, shader(gl.FRAGMENT_SHADER, fragment));
  gl.linkProgram(id);
  if (!gl.getProgramParameter(id, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(id));
  const p = { id, samplers: [] };
  const n = gl.getProgramParameter(id, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) {
    const { name, type } = gl.getActiveUniform(id, i);
    p[name] = gl.getUniformLocation(id, name);
    if (type === gl.SAMPLER_2D || type === gl.SAMPLER_2D_ARRAY) p.samplers.push([name, type]);
  }
  return p;
}

function texture(gl, kind, format, w, h, layers, filter, wrap = gl.CLAMP_TO_EDGE) {
  const t = gl.createTexture();
  gl.bindTexture(kind, t);
  if (kind === gl.TEXTURE_2D_ARRAY) gl.texStorage3D(kind, 1, format, w, h, layers);
  else gl.texStorage2D(kind, 1, format, w, h);
  gl.texParameteri(kind, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(kind, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(kind, gl.TEXTURE_WRAP_S, wrap);
  gl.texParameteri(kind, gl.TEXTURE_WRAP_T, wrap);
  return t;
}

function bindTexture(gl, unit, kind, tex, location) {
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(kind, tex);
  gl.uniform1i(location, unit);
}

const mod = (a, n) => ((a % n) + n) % n;
const smoothstep = (t) => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); };
const approach = (v, goal, step) => (v < goal ? Math.min(goal, v + step) : Math.max(goal, v - step));
