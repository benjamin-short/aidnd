/** Simple ambient soundscape using WebAudio — no assets required. */
let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let oscillators: OscillatorNode[] = [];
let running = false;

export function isAmbientRunning(): boolean {
  return running;
}

export function startAmbient(): void {
  if (running) return;
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return;
  ctx = new Ctx();
  master = ctx.createGain();
  master.gain.value = 0.05;
  master.connect(ctx.destination);

  // Low drone + gentle shimmer — three detuned oscillators
  const freqs = [55, 82.5, 110];
  for (const freq of freqs) {
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.value = freq;
    osc.detune.value = (Math.random() - 0.5) * 8;
    const gain = ctx.createGain();
    gain.gain.value = 0.5 / freqs.length;
    osc.connect(gain);
    gain.connect(master);
    osc.start();
    oscillators.push(osc);
  }
  running = true;
}

export function stopAmbient(): void {
  for (const osc of oscillators) {
    try {
      osc.stop();
      osc.disconnect();
    } catch {
      // ignore
    }
  }
  oscillators = [];
  if (master) {
    try {
      master.disconnect();
    } catch {
      // ignore
    }
    master = null;
  }
  if (ctx) {
    try {
      ctx.close();
    } catch {
      // ignore
    }
    ctx = null;
  }
  running = false;
}

export function toggleAmbient(): boolean {
  if (running) {
    stopAmbient();
    return false;
  }
  startAmbient();
  return true;
}
