// 音声の再生。1つの <audio> を使い回し、指定した区間だけを流す。

const POLL = 40;

export class Player {
  constructor(audio = new Audio()) {
    this.audio = audio;
    audio.preload = 'auto';
    this.setId = null;
    this.url = null;
    this.range = null;
    this.timer = null;
    this.gap = null;
    this.ticks = new Set();
    for (const type of ['play', 'pause', 'ended', 'seeked', 'timeupdate']) audio.addEventListener(type, () => this.tick());
  }

  /** 音源を読み込む。同じ音源なら何もしない */
  async load(store, setId) {
    if (this.setId === setId) return;
    this.stop();
    const rec = await store.audio(setId);
    if (!rec) throw new Error('音声がありません');
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = URL.createObjectURL(new Blob([rec.data], { type: rec.type }));
    this.setId = setId;
    this.audio.src = this.url;
    this.audio.load();
  }

  unload(setId) {
    if (this.setId !== setId) return;
    this.stop();
    this.audio.removeAttribute('src');
    this.audio.load();
    this.setId = null;
  }

  onTick(fn) {
    this.ticks.add(fn);
    return () => this.ticks.delete(fn);
  }

  get time() {
    return this.seekTo ?? this.audio.currentTime;
  }

  get playing() {
    return !this.audio.paused || !!this.gap;
  }

  setRate(rate) {
    this.rate = rate;
    const a = this.audio;
    a.preservesPitch = true;
    a.webkitPreservesPitch = true;
    a.defaultPlaybackRate = rate;
    a.playbackRate = rate;
  }

  seek(t) {
    const a = this.audio;
    if (a.readyState >= 1) {
      this.seekTo = null;
      a.currentTime = Math.max(0, t);
      return;
    }
    // 読み込みが終わる前に押されたときは、終わってから移動する
    if (this.seekTo == null) {
      a.addEventListener(
        'loadedmetadata',
        () => {
          if (this.seekTo != null) a.currentTime = this.seekTo;
          this.seekTo = null;
        },
        { once: true },
      );
    }
    this.seekTo = Math.max(0, t);
  }

  start() {
    this.setRate(this.rate || 1);
    clearInterval(this.timer);
    this.timer = setInterval(() => this.tick(), POLL);
    const p = this.audio.play();
    p?.catch((e) => {
      if (e.name !== 'AbortError') this.onError?.(e);
    });
  }

  /**
   * start〜end を流す。times 回くり返し、間に gap 秒あける。
   * end を省くと最後まで。終わったら onEnd を呼ぶ。
   */
  play({ start, end = Infinity, times = 1, gap = 0, from = start, onEnd } = {}) {
    this.clearGap();
    this.range = { start, end, times, gap, onEnd, round: 1 };
    this.seek(from);
    this.start();
  }

  tick() {
    const r = this.range;
    const done = r && this.seekTo == null && !this.gap && (this.audio.ended || (!this.audio.paused && this.audio.currentTime >= r.end));
    if (done) {
      this.audio.pause();
      if (r.round < r.times) {
        this.gap = setTimeout(() => {
          this.gap = null;
          r.round += 1;
          this.seek(r.start);
          this.start();
        }, r.gap * 1000);
      } else {
        clearInterval(this.timer);
        this.range = null;
        r.onEnd?.();
      }
    }
    for (const fn of this.ticks) fn(this.time, this.playing);
  }

  pause() {
    this.clearGap();
    this.audio.pause();
  }

  resume() {
    this.start();
  }

  clearGap() {
    clearTimeout(this.gap);
    this.gap = null;
  }

  stop() {
    this.range = null;
    clearInterval(this.timer);
    this.pause();
  }
}
