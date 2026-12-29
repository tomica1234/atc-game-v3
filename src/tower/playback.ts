import { duration, orders, type Order, type Plane, type Tower } from './operations';
import { hhmmss, icon } from './interface';
import { persist, replayTo, type Recording } from './recording';
import type { radio } from './communications';

export const reviewControls = `<section id="playback" hidden aria-label="リプレイ">
  <div class="scrub">
   <b>リプレイ</b>
   <input id="seek" type="range" step="0.1" min="0" aria-label="再生位置">
   <time id="counter"></time>
  </div>
  <div class="review-actions">
    <button id="rewind" title="15秒戻す">−15秒</button>
    <button id="toggle" aria-label="再生"></button>
    <button id="forward" title="15秒進める">＋15秒</button>
    <small id="last-order"></small>
    <button id="back-live"></button>
    <button id="branch">ここから管制</button>
  </div>
</section>`;

interface Controls {
  chosen: () => Plane | undefined;
  sync: (flight: string | undefined) => void;
  exit: (finished: boolean) => void;
}

export function playback(
  stage: number,
  game: Tower,
  voice: ReturnType<typeof radio>,
  previous: Recording | undefined,
  controls: Controls,
): {
  readonly active: boolean;
  readonly paused: boolean;
  readonly available: boolean;
  checkpoint: (force?: boolean) => void;
  capture: (p: Plane, o: Order) => void;
  paint: () => void;
  advance: (delta: number) => void;
  jump: () => void;
  toggle: () => void;
  show: (from: number, flight?: string) => void;
  restore: () => void;
  stop: () => void;
  close: () => void;
} {
  const recording: Recording = previous ?? {
    stage,
    version: 1,
    until: 0,
    finished: false,
    cues: [],
  };
  const el = (id: string): HTMLElement => document.getElementById(id)!;
  const button = (id: string): HTMLButtonElement => el(id) as HTMLButtonElement;
  const viewer = el('playback');
  const slider = el('seek') as HTMLInputElement;
  const panel = viewer.parentElement!;
  let reviewing = false,
    running = false,
    cursor = 0;
  let lastSave = recording.until;

  function checkpoint(force = false): void {
    if (reviewing || (!force && game.time - lastSave < 15)) return;
    if (!game.finished && !recording.cues.length && game.time < 5 && game.time >= recording.until)
      return;
    lastSave = recording.until = game.time;
    recording.finished = game.finished;
    recording.selected = controls.chosen()?.id ?? '';
    persist(recording, game.day);
  }
  function capture(p: Plane, order: Order): void {
    if (reviewing) return;
    recording.cues.push({ at: game.time, flight: p.id, order });
    checkpoint(true);
  }
  function setRunning(playing: boolean): void {
    running = playing;
    const label = running ? '一時停止' : '再生';
    for (const id of ['pause', 'toggle']) {
      const b = button(id);
      b.innerHTML = icon(running || !reviewing ? 'pause' : 'play');
      b.title = reviewing ? label : '一時停止・メニュー（Space）';
      b.setAttribute('aria-label', reviewing ? label : '一時停止');
    }
  }
  function paint(): void {
    if (!reviewing) return;
    slider.value = String(game.time);
    slider.setAttribute('aria-valuetext', hhmmss(game.day.hour, game.time));
    el('counter').textContent = duration(game.time) + ' / ' + duration(recording.until);
    const cue = recording.cues[cursor - 1];
    el('last-order').textContent = cue
      ? hhmmss(game.day.hour, cue.at) + '　' + cue.flight + '　' + orders[cue.order]
      : '交信待ち';
    button('branch').disabled = game.finished || game.time >= recording.until;
    button('rewind').disabled = game.time <= 0;
    button('forward').disabled = game.time >= recording.until;
  }
  function seek(at: number, flight = controls.chosen()?.id): void {
    const t = Math.max(0, Math.min(at, recording.until));
    // The same plane objects are bound to every view. Restore them in place,
    // rebuilding past messages in silence, including the matching readbacks.
    voice.rebuild(() => {
      game.reset();
      voice.update();
      cursor = replayTo(game, recording.cues, 0, t, voice);
    });
    game.events.length = 0;
    if (t === recording.until) setRunning(false);
    controls.sync(flight);
    paint();
  }
  function show(start: number, flight?: string): void {
    reviewing = true;
    viewer.hidden = false;
    panel.classList.add('reviewing');
    slider.max = String(recording.until);
    el('back-live').textContent = recording.finished ? '結果へ' : '管制に戻る';
    seek(start, flight);
    setRunning(game.time < recording.until);
  }
  function leave(branch: boolean): void {
    if (!reviewing) return;
    if (branch) {
      if (game.finished || game.time >= recording.until) return;
      recording.cues.length = cursor;
    } else seek(recording.until, recording.selected);
    reviewing = false;
    setRunning(false);
    viewer.hidden = true;
    panel.classList.remove('reviewing');
    if (branch) checkpoint(true);
    controls.exit(game.finished);
  }
  function toggle(): void {
    if (!reviewing) return;
    if (game.time >= recording.until) seek(0);
    setRunning(!running);
  }
  function advance(delta: number): void {
    if (!running) return;
    const target = Math.min(recording.until, game.time + delta);
    cursor = replayTo(game, recording.cues, cursor, target, voice);
    if (game.time >= recording.until) setRunning(false);
  }
  function jump(): void {
    const next = Math.min(game.nextEvent(), recording.cues[cursor]?.at ?? Infinity);
    seek(game.time >= recording.until ? 0 : next);
  }
  button('toggle').onclick = toggle;
  slider.oninput = () => {
    setRunning(false);
    seek(slider.valueAsNumber);
  };
  button('rewind').onclick = () => seek(game.time - 15);
  button('forward').onclick = () => seek(game.time + 15);
  button('back-live').onclick = () => leave(false);
  button('branch').onclick = () => leave(true);
  return {
    get active() {
      return reviewing;
    },
    get paused() {
      return reviewing && !running;
    },
    get available() {
      return recording.until > 0;
    },
    checkpoint,
    capture,
    paint,
    advance,
    jump,
    toggle,
    show,
    restore: () => {
      if (previous) {
        if (previous.finished) show(0);
        else seek(previous.until, previous.selected);
      }
    },
    stop: () => {
      if (reviewing) setRunning(false);
    },
    close: () => leave(false),
  };
}
