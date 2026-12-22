// Trial version of online play, only used by tools/online.mjs. Both computers run the whole fight and send each other nothing but the controls.
// A control given in frame n counts in frame n + delay on both sides, and nobody goes past a frame before both controls for it are there.
export const FRAME = 1000 / 60; // milliseconds; two physics steps
export class Lockstep {
  // side: 0 or 1. delay: in frames. rest: the controls when nothing is pressed. send(message), sense() => own controls now, advance([side 0, side 1], frame)
  constructor({ side, delay, rest, send, sense, advance }) {
    Object.assign(this, { side, send, sense, advance, delay, frame: 0, last: delay - 1, have: delay - 1, ack: delay - 1, mine: new Map(), theirs: new Map(), waits: [], stuck: null, start: null });
    for (let i = 0; i < delay; i++) { this.mine.set(i, rest); this.theirs.set(i, rest); }
  }
  // call it at every screen refresh, with the time in milliseconds
  tick(now) {
    this.start ??= now;
    for (let ran = 0; ran < 4 && now - this.start >= this.frame * FRAME; ran++) {
      if (this.last < this.frame + this.delay) this.mine.set((this.last = this.frame + this.delay), this.sense());
      if (!this.theirs.has(this.frame)) { this.stuck ??= now; break; }
      if (this.stuck !== null) { this.waits.push(now - this.stuck); this.start += now - this.stuck; this.stuck = null; }
      const own = this.mine.get(this.frame), other = this.theirs.get(this.frame); this.advance(this.side ? [other, own] : [own, other], this.frame); this.theirs.delete(this.frame++);
    }
    // whatever the other side has not confirmed goes along again, so a lost message repairs itself
    const list = []; for (let i = this.ack + 1; i <= this.last && list.length < 60; i++) list.push(this.mine.get(i));
    this.send(JSON.stringify({ have: this.have, from: this.ack + 1, list }));
    for (const k of this.mine.keys()) if (k <= this.ack && k < this.frame) this.mine.delete(k);
  }
  receive(message) {
    const { have, from, list } = JSON.parse(message); this.ack = Math.max(this.ack, have);
    list.forEach((c, i) => { if (from + i > this.have) this.theirs.set((this.have = from + i), c); });
  }
}
