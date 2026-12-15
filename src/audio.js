// TERRAVEIN audio: responsive WebAudio synth SFX (hover/click/mine/swing…),
// ElevenLabs-generated music loops + hero SFX files, Mixkit-licensed SFX files
// when present (see assets/sfx/README). All guarded: no audio before gesture.

const FILE_SFX = {
  bossRoar: 'assets/sfx/boss-roar.mp3',
  victory: 'assets/sfx/victory.mp3',
  wrenGreeting: 'assets/sfx/wren-greeting.mp3',
  pickup: 'assets/sfx/mixkit-pickup.mp3',     // optional Mixkit (game-licensed)
  craft: 'assets/sfx/mixkit-craft.mp3',       // optional Mixkit (game-licensed)
};

export class AudioSys {
  constructor(settings, onSettings) {
    this.s = settings; this.onSettings = onSettings;
    this.ctx = null; this.master = null; this.musicGain = null; this.sfxGain = null;
    this.started = false;
    this.filePool = {};
    this.music = {};
    this.currentTrack = null;
    this._noiseBuf = null;
  }
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain(); this.master.gain.value = this.s.master / 100;
    this.master.connect(this.ctx.destination);
    this.musicGain = this.ctx.createGain(); this.musicGain.gain.value = this.s.music / 100; this.musicGain.connect(this.master);
    this.sfxGain = this.ctx.createGain(); this.sfxGain.gain.value = this.s.sfx / 100; this.sfxGain.connect(this.master);
    // shared noise buffer
    const len = this.ctx.sampleRate * 1.2;
    this._noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this._noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this._initMusic();
  }
  applySettings() {
    if (!this.ctx) return;
    this.master.gain.value = this.s.master / 100;
    this.musicGain.gain.value = this.s.music / 100;
    this.sfxGain.gain.value = this.s.sfx / 100;
  }
  _initMusic() {
    const mk = (src) => {
      const a = new Audio(); a.src = src; a.loop = true; a.preload = 'auto'; a.volume = 0;
      try { this.musicGain && a.connect?.(this.musicGain); } catch (e) { /* media elements route via gain node below */ }
      return a;
    };
    // Route music <audio> through WebAudio gains so settings sliders work live.
    const mk2 = (src) => {
      const a = new Audio(); a.src = src; a.loop = true; a.preload = 'auto';
      try {
        const srcNode = this.ctx.createMediaElementSource(a);
        srcNode.connect(this.musicGain);
      } catch (e) { a.volume = this.s.music / 100; a.muted = true; }
      return a;
    };
    this.music.day = mk2('assets/music/menu-day.mp3');
    this.music.night = mk2('assets/music/night.mp3');
    this._fadeTo = null;
  }
  playTrack(name, vol = 0.85) {
    if (!this.ctx || !this.music[name]) return;
    if (this.currentTrack === name) return;
    const t = this.music[name];
    const prev = this.currentTrack ? this.music[this.currentTrack] : null;
    this.currentTrack = name;
    t.volume = 0; // controlled via element volume only in fallback path; WebAudio path uses gain node ramp below
    const play = () => t.play().catch(() => {});
    play();
    // Crossfade via a dedicated gain per element is complex with shared routing;
    // use element volume ramp (works when routed? WebAudio captures element output pre-volume? volume applies).
    const tick = (from, to, start) => {
      const k = Math.min(1, (performance.now() - start) / 1600);
      const e = k * k * (3 - 2 * k);
      if (prev) prev.volume = Math.max(0, 0.85 * (1 - e));
      t.volume = 0.85 * vol * e;
      if (k < 1) requestAnimationFrame(() => tick(from, to, start));
      else if (prev) { prev.pause(); }
    };
    tick(prev, t, performance.now());
  }
  setMusicLevel(v) { /* settings sliders handled via gains */ }

  _tone(freq, dur, type = 'sine', vol = 0.2, slideTo = null, delay = 0) {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(this.sfxGain);
    o.start(t0); o.stop(t0 + dur + 0.02);
  }
  _noise(dur, vol = 0.2, freq = 1000, q = 0.8, delay = 0, type = 'bandpass') {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource(); src.buffer = this._noiseBuf; src.loop = true;
    const f = this.ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f); f.connect(g); g.connect(this.sfxGain);
    src.start(t0, Math.random()); src.stop(t0 + dur + 0.02);
  }
  // ---- console UI ----
  hover() { this._tone(1320, 0.05, 'square', 0.045); }
  click() { this._tone(660, 0.09, 'triangle', 0.16, 440); this._noise(0.05, 0.08, 2400, 1); }
  back() { this._tone(440, 0.1, 'triangle', 0.14, 300); }
  denied() { this._tone(160, 0.14, 'square', 0.12, 120); this._tone(160, 0.14, 'square', 0.1, 120, 0.12); }
  // ---- world ----
  jump() { this._noise(0.09, 0.06, 700, 0.7); }
  land() { this._noise(0.07, 0.1, 300, 0.7); }
  swing() { this._noise(0.13, 0.14, 2600, 1.2, 0, 'bandpass'); }
  swingMagic() { this._tone(880, 0.16, 'sine', 0.1, 220); this._noise(0.12, 0.1, 3000, 2); }
  mineHit(mat) {
    const f = mat === 'stone' ? 900 : mat === 'wood' ? 500 : mat === 'dirt' ? 380 : 700;
    this._noise(0.07, 0.16, f, 0.9);
    if (mat === 'stone') this._tone(210, 0.06, 'square', 0.08, 140);
  }
  breakBlock(mat) {
    this._noise(0.18, 0.22, mat === 'wood' ? 420 : 650, 0.7);
    this._tone(mat === 'wood' ? 180 : 140, 0.12, 'triangle', 0.16, 70);
  }
  place() { this._tone(220, 0.08, 'triangle', 0.18, 120); this._noise(0.06, 0.1, 500, 0.8); }
  hitFlesh() { this._noise(0.09, 0.2, 800, 0.8); this._tone(300, 0.08, 'square', 0.1, 140); }
  hurt() { this._tone(220, 0.16, 'sawtooth', 0.16, 90); this._noise(0.1, 0.12, 600, 0.8); }
  pickup() {
    if (this._playFile('pickup', 0.5)) return;
    this._tone(990, 0.07, 'sine', 0.12); this._tone(1480, 0.1, 'sine', 0.12, null, 0.06);
  }
  craft() {
    if (this._playFile('craft', 0.6)) { this._tone(523, 0.1, 'triangle', 0.12); return; }
    this._noise(0.08, 0.14, 1200, 1); this._tone(523, 0.1, 'triangle', 0.14);
    this._tone(784, 0.14, 'triangle', 0.14, null, 0.09); this._tone(1046, 0.2, 'sine', 0.1, null, 0.18);
  }
  heal() { [523, 659, 784, 1046].forEach((f, i) => this._tone(f, 0.16, 'sine', 0.12, null, i * 0.07)); }
  splash() { this._noise(0.25, 0.18, 900, 0.6); }
  slam() { this._tone(70, 0.35, 'sine', 0.5, 34); this._noise(0.3, 0.3, 220, 0.6, 0, 'lowpass'); }
  bossRoar() { if (!this._playFile('bossRoar', 0.95)) { this._tone(90, 0.9, 'sawtooth', 0.3, 45); this._noise(0.8, 0.25, 300, 0.7); } }
  victory() { if (!this._playFile('victory', 0.9)) [523, 659, 784, 1046, 1318].forEach((f, i) => this._tone(f, 0.25, 'triangle', 0.14, null, i * 0.11)); }
  wrenVoice() { this._playFile('wrenGreeting', 0.9); }
  death() { [392, 330, 262, 196].forEach((f, i) => this._tone(f, 0.3, 'triangle', 0.16, null, i * 0.16)); }
  summon() { this._tone(196, 0.5, 'sine', 0.2, 392); this._tone(98, 0.6, 'triangle', 0.18, 196, 0.1); }

  _playFile(key, vol = 0.8) {
    // Fetch-guarded: optional files (e.g. Mixkit SFX) that are absent fall back
    // to synth silently — no failed subresource loads in the console.
    const src = FILE_SFX[key]; if (!src || !this.ctx) return false;
    let ent = this.filePool[key];
    if (ent && ent.failed) return false;
    if (ent && ent.url) {
      try {
        const a = new Audio(); a.src = ent.url;
        a.volume = Math.min(1, vol * (this.s.sfx / 100) * 1.4);
        a.play().catch(() => {});
        return true;
      } catch (e) { return false; }
    }
    if (!ent) {
      ent = this.filePool[key] = { failed: false, url: null };
      fetch(src).then(r => { if (!r.ok) throw new Error('missing'); return r.blob(); })
        .then(b => { ent.url = URL.createObjectURL(b); })
        .catch(() => { ent.failed = true; });
    }
    return false; // still loading → caller plays synth this once
  }
}
