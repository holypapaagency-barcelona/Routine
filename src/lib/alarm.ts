import { isQuiet } from './quiet';
let ctx: AudioContext | undefined;

/** Викликати з дотику (кнопка «Почати»): мобільні браузери дозволяють звук лише після нього. */
export function unlockAudio() {
  try {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    ctx ??= new AC();
    void ctx.resume();
  } catch { /* ignore */ }
}

/** Три звукові сигнали + вібрація. */
export function ringAlarm() {
  if (isQuiet(Date.now())) return; // поза коридором сповіщень — тихо
  try { navigator.vibrate?.([400, 150, 400, 150, 400]); } catch { /* ignore */ }
  const c = ctx;
  if (!c) return;
  void c.resume();
  for (let i = 0; i < 3; i++) {
    const t = c.currentTime + i * 0.45;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = 'sine';
    o.frequency.value = 880;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.6, t + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
    o.connect(g).connect(c.destination);
    o.start(t);
    o.stop(t + 0.4);
  }
}
