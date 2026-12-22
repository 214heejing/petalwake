// Pure sightseeing gameplay controller: quiet scenic landings on palace plazas/terraces and
// always-unlocked aerial tricks (Q). Wind seeds, parcel courier jobs, and gold beacons are removed.
import { buildPadTest } from './padtest.js';
import { Landing, LAND } from './landing.js';
import { Kickflip } from './tricks.js';
import { Hud } from './hud.js';

/** localStorage, where there is one (private windows and embeds may refuse). */
class Store {
  get(key, fallback) {
    try { const v = localStorage.getItem(`petalwake.${key}`); return v === null ? fallback : JSON.parse(v); } catch { return fallback; }
  }
  set(key, value) {
    try { localStorage.setItem(`petalwake.${key}`, JSON.stringify(value)); } catch { /* it lasts the visit */ }
  }
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export class Gameplay {
  constructor(game) {
    this.game = game;
    this.params = new URLSearchParams(location.search);
    this.debug = this.params.has('debug');
    this.store = new Store();
    this.hud = new Hud();
    this.fixture = this.params.has('padtest') ? buildPadTest(game.terrain) : null;
    if (this.fixture) game.world.add(this.fixture.group);
    this.town = undefined;
    this.skyIslands = undefined;
    this.nPads = -1;
    this.pads = [];
    this.open = [];
    this.zone = null;
    this.hush = 0;
    this.trick = new Kickflip(game, this.store, this.hud);
    this.landing = new Landing(game, {
      touch: () => {},
      leave: () => { this.hush = 2.4; },
      broke: () => { this.hush = 1.2; },
    });

    game.land = (id) => this.land(id);
    game.takeoff = () => this.landing.takeoff();
    game.kickflip = () => this.trick.start(true);
    game.padsNear = () => this.padsNear();
    this._bind();
    this._loadStand();
  }

  /** The standing rider, if the file is there. */
  async _loadStand() {
    const base = './assets/models', name = this.params.get('stand') || 'rider_stand';
    try {
      if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) {
        const list = await fetch(`${base}/`).then((r) => (r.ok ? r.text() : '')).catch(() => '');
        if (list && !list.includes(`${name}.glb`)) return;
      }
      await this.game.rider.loadStand(base, name);
    } catch { /* no standing model */ }
  }

  _collectPads() {
    const g = this.game;
    const townPads = g.town && Array.isArray(g.town.pads) ? g.town.pads : [];
    const skyPads = g.skyIslands && Array.isArray(g.skyIslands.pads) ? g.skyIslands.pads : [];
    const fixPads = this.fixture ? this.fixture.pads : [];
    return [...townPads, ...skyPads, ...fixPads];
  }

  /** Rebind solid heights and landing pads when town or skyIslands changes. */
  _bind() {
    const g = this.game, f = g.flight;
    const town = g.town || null, sky = g.skyIslands || null, fix = this.fixture;
    const allPads = this._collectPads();
    this.town = town;
    this.skyIslands = sky;
    this.nPads = allPads.length;
    this.pads = allPads;

    // solid rooftop collision for ground buildings (floating sky islands use flight.skySolids in Phase 2)
    let solid = town && typeof town.heightAt === 'function' ? town : null;
    if (fix) solid = solid ? { heightAt: (x, z) => Math.max(town.heightAt(x, z), fix.heightAt(x, z)) } : fix;
    if (solid && (fix || !f.solid || f.solid === this._solid)) f.solid = this._solid = solid;
    const env = g.fx.env;
    if (f.solid && !env._land) {
      env._land = env.surface;
      env.surface = (x, z) => { const h = env._land(x, z), S = f.solid; if (!S) return h; const s = S.heightAt(x, z); return s > h ? s : h; };
    }

    this.landing.forget();
    this.open = this.pads.filter((p) => this.landing.way(p));
    if (this.landing.busy && !this.open.includes(this.landing.pad)) this.landing.abort();
    this.zone = null;
  }

  _zone() {
    const f = this.game.flight, L = this.landing;
    if (L.busy) return L.state === 'approach' || L.state === 'settle' ? L.pad : null;
    if (this.hush > 0) return null;
    let best = null, bd = Infinity;
    for (const p of this.open) {
      const d = Math.hypot(p.pos.x - f.pos.x, p.pos.y - f.pos.y, p.pos.z - f.pos.z) - (p === this.zone ? 6 : 0);
      if (d < LAND.RANGE && d < bd) { bd = d; best = p; }
    }
    return best;
  }

  _prompt(play) {
    const L = this.landing;
    let html = null;
    if (play) {
      if (L.state === 'landed') html = '<kbd>Space</kbd> 御风起飞';
      else if (L.state === 'approach' || L.state === 'settle') html = `正在落向 <em>${esc(L.pad.name)}</em><small><kbd>Shift</kbd> 取消</small>`;
      else if (L.state === 'fly' && this.zone) html = `<kbd>Space</kbd><span class="x2">×2</span> 落台观景<em>${esc(this.zone.name)}</em>`;
    }
    this.hud.prompt(html);
  }

  update(dt, ctl) {
    const g = this.game, f = g.flight, L = this.landing;
    const town = g.town || null, sky = g.skyIslands || null;
    const count = (town && Array.isArray(town.pads) ? town.pads.length : 0)
      + (sky && Array.isArray(sky.pads) ? sky.pads.length : 0)
      + (this.fixture ? this.fixture.pads.length : 0);
    if (town !== this.town || sky !== this.skyIslands || count !== this.nPads) this._bind();

    const play = g.state === 'play', inp = g.input;
    const tapLand = inp.take('Space2'), tapSpace = inp.take('Space'), tapQ = inp.take('KeyQ');

    const seat = g.rider.seat;
    seat.hop = 0; seat.sy = 1; seat.flip = 0; seat.calm = 0;
    if (play && tapQ) this.trick.start();
    this.trick.update(dt);

    L.update(dt, ctl);
    if (this.hush > 0) this.hush -= dt;
    if (this.open.length) {
      this.zone = play || this.debug ? this._zone() : null;
      if (play) {
        if (L.state === 'fly' && tapLand && this.zone) L.begin(this.zone);
        else if (L.landed && (tapSpace || tapLand)) L.takeoff();
      }
      this._prompt(play);
    } else this.hud.prompt(null);
    this.hud.update(dt);
  }

  land(id) {
    const f = this.game.flight, L = this.landing;
    const d = (p) => Math.hypot(p.pos.x - f.pos.x, p.pos.y - f.pos.y, p.pos.z - f.pos.z);
    let pad = id ? this.pads.find((p) => p.id === id || p.name === id) : this.zone;
    if (!pad && !id) pad = [...this.open].sort((a, b) => d(a) - d(b))[0];
    if (!pad) return { ok: false, why: 'no such pad' };
    if (L.busy) return { ok: false, why: `busy (${L.state})` };
    if (!L.begin(pad)) return { ok: false, why: 'no clear way in' };
    const P = L.path;
    return { ok: true, pad: pad.id, dist: +d(pad).toFixed(1), path: +P.len.toFixed(1), final: P.final, lift: +P.lift.toFixed(2), bad: +P.bad.toFixed(2), own: L.way(pad).own };
  }

  padsNear() {
    const f = this.game.flight;
    return this.pads.map((p) => {
      const dist = Math.hypot(p.pos.x - f.pos.x, p.pos.y - f.pos.y, p.pos.z - f.pos.z);
      return { id: p.id, name: p.name, town: p.town, dist: +dist.toFixed(1), open: this.open.includes(p), inRange: dist < LAND.RANGE, zone: p === this.zone };
    }).sort((a, b) => a.dist - b.dist);
  }
}
