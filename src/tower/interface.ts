import { kix, fuk } from '../content/airports/kansai';
import { voicePicker, bindVoicePicker } from './voice-settings';
// Shared cockpit controls. The paths are drawn on a 24-unit grid.
const paths = {
  settings:
    'M3 6h4m4 0h10M3 12h11m4 0h3M3 18h4m4 0h10M11 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0M18 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0M11 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  volume: 'M3 9h4l5-4v14l-5-4H3z M16 8a6 6 0 0 1 0 8M19 5a10 10 0 0 1 0 14',
  mute: 'M3 9h4l5-4v14l-5-4H3z M16 9l6 6m0-6-6 6',
  help: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18 M9 9a3 3 0 1 1 5 2c-1 .8-2 1.2-2 2.5M12 16.5v.2',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18 M12 11v5M12 7.4v.2',
  expand: 'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5',
  shrink: 'M9 4v5H4m16 0h-5V4m0 16v-5h5M4 15h5v5',
  plane: 'M2 14l8-5V4a2 2 0 0 1 4 0v5l8 5v2l-8-2v5l3 2v1l-5-1-5 1v-1l3-2v-5l-8 2z',
  route: 'M5 19h12a4 4 0 0 0 0-8H8a3 3 0 1 1 0-6h8m-3-3 3 3-3 3M4 17a2 2 0 1 0 0 4 2 2 0 0 0 0-4',
  left: 'm14 6-6 6 6 6',
  right: 'm10 6 6 6-6 6',
  arrow: 'M4 12h16m-7-7 7 7-7 7',
  close: 'M6 6l12 12M6 18 18 6',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18M12 7v5l3 2',
  arrival: 'm3 6 4 1 3 5-7-2 1 2 15 5c2 .6 3-1.7 1-2.7l-5-2L12 4l-2-.6 1 7M3 21h18',
  departure: 'M2 12l4 1 5-2-5-6 2-1 8 5 4-1.5c2-.7 3 2 .8 3L6 17l-4-5M3 21h18',
  radio:
    'M12 11a2 2 0 1 0 0-4 2 2 0 0 0 0 4M8 5a6 6 0 0 0 0 8m8-8a6 6 0 0 1 0 8M5 2a10 10 0 0 0 0 14m14-14a10 10 0 0 1 0 14M12 11 8 22m4-11 4 11m-6-4h4',
  wind: 'M3 8h10a3 3 0 1 0-3-3M3 12h16a2 2 0 1 0-2-2M5 16h8a3 3 0 1 1-3 3',
  rain: 'M5 15a4 4 0 0 1 1-8 6 6 0 0 1 11.8 1A3.6 3.6 0 0 1 19 15M9 14l-2 5m7-5-3 8m7-6-1.5 4',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 1v2m0 18v2M1 12h2m18 0h2M4 4l1.4 1.4M18.6 18.6 20 20M4 20l1.4-1.4M18.6 5.4 20 4',
  sunset: 'M2 18h20M5 21h14M7 15a5 5 0 0 1 10 0M12 3v4M3 6l3 3M21 6l-3 3M1 14h2m18 0h2',
  star: 'M12 2l3 6.4L22 10l-5 4.9 1.2 7.1-6.2-3.4L5.8 22 7 14.9 2 10l7-1.6z',
  pause: 'M7 5v14M17 5v14',
  play: 'M6 4v16l13-8z',
  skip: 'M4 5v14l11-7zM19 5v14',
  speed: 'M3 6l7 6-7 6m10-12 7 6-7 6',
  radar: 'M12 12l7-7M12 3a9 9 0 1 0 9 9M12 7a5 5 0 1 0 5 5M13 12a1 1 0 1 1-2 0 1 1 0 1 1 2 0',
  map: 'm3 5 6-2 6 2 6-2v16l-6 2-6-2-6 2zM9 3v16m6-14v16',
  tower: 'M3 5h18l-3 6H6zM7 11v3h10v-3M9 14l-1 8m7-8 1 8M12 2v3M4 22h16',
  focus: 'M3 9V3h6M3 15v6h6m6 0h6v-6m0-6V3h-6M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
  check: 'm4 12 5 5L20 6',
  warn: 'M12 3 2 21h20zM12 9v5m0 3v.4',
  repeat: 'M3 10a9 9 0 1 1 2 8M3 4v6h6',
  list: 'M8 6h13M8 12h13M8 18h13M3 6h.2M3 12h.2M3 18h.2',
  pin: 'M12 22C8 17 5 13 5 9a7 7 0 1 1 14 0c0 4-3 8-7 13M15 9a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
} as const;
export type Icon = keyof typeof paths;
export function icon(name: Icon): string {
  return `<svg class="icon i-${name}" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`;
}
export const brand = `<div class="brand" aria-label="Skyport"><svg viewBox="0 0 52 36" aria-hidden="true" fill="currentColor"><path d="M0 16 52 0 21 32l3-11L45 5 17 19zM17 21l-1 15 5-13zM29 19l15-12-9 16z"/></svg>SKYPORT</div>`;
export function pad(n: number): string {
  return String(n).padStart(2, '0');
}
export function hhmmss(hour: number, offset = 0): string {
  const s = Math.max(0, Math.floor(offset + (hour % 1) * 3600));
  return [Math.floor(hour) + Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60]
    .map(pad)
    .join(':');
}
export type Quality = 'auto' | 'fine' | 'lite';

// Surface area grows quadratically. Give touch devices room for the atlas,
// shadow framebuffer and all six simultaneous airline / airframe combinations.
export function compactTextures(quality: Quality): boolean {
  return quality === 'lite' || (quality === 'auto' && matchMedia('(pointer: coarse)').matches);
}
export interface Options {
  muted: boolean;
  volume: number;
  effects: number;
  towerVoice: string;
  pilotVoice: string;
  tempo: number;
  quality: Quality;
  assist: boolean;
  allRadio: boolean;
}
export interface Result {
  stars: number;
  points: number;
}
const prefix = (): string => (kix ? 'skyport.kix.' : fuk ? 'skyport.fuk.' : 'skyport.itm.');
export function read(name: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(prefix() + name) ?? 'null');
  } catch {
    return null;
  }
}
export function save(name: string, x: unknown): void {
  try {
    localStorage.setItem(prefix() + name, JSON.stringify(x));
  } catch {
    /* Storage can be disabled. */
  }
}
export function best(i: number): Result {
  const b = read('record.' + i) as Result | null;
  return {
    stars: b && Number.isInteger(b.stars) && b.stars >= 0 && b.stars <= 3 ? b.stars : 0,
    points: b && Number.isSafeInteger(b.points) && b.points >= 0 ? b.points : 0,
  };
}
export function preferences(): Options {
  const o = read('settings') as Options | null;
  return {
    muted: o?.muted === true,
    volume: o && Number.isFinite(o.volume) ? Math.min(1, Math.max(0, o.volume)) : 0.9,
    effects: o && Number.isFinite(o.effects) ? Math.min(1, Math.max(0, o.effects)) : 0.26,
    quality: o?.quality === 'fine' || o?.quality === 'lite' ? o.quality : 'auto',
    assist: o?.assist !== false,
    allRadio: o?.allRadio === true,
    towerVoice: typeof o?.towerVoice === 'string' ? o.towerVoice : '',
    pilotVoice: typeof o?.pilotVoice === 'string' ? o.pilotVoice : '',
    tempo: o && Number.isFinite(o.tempo) ? Math.max(0.75, Math.min(1.25, o.tempo)) : 0.96,
  };
}
export function bindFullScreen(b: HTMLButtonElement, signal?: AbortSignal): void {
  b.hidden = !document.fullscreenEnabled;
  const sync = (): void => {
    b.innerHTML = icon(document.fullscreenElement ? 'shrink' : 'expand');
    b.title = document.fullscreenElement ? '全画面を終了' : '全画面';
    b.setAttribute('aria-label', b.title);
  };
  b.onclick = () => {
    void (
      document.fullscreenElement
        ? document.exitFullscreen()
        : document.documentElement.requestFullscreen()
    ).catch(sync);
  };
  document.addEventListener('fullscreenchange', sync, signal ? { signal } : {});
  sync();
}
export function audioButton(b: HTMLButtonElement, o: Options, update?: () => void): void {
  const sync = (): void => {
    b.innerHTML = icon(o.muted ? 'mute' : 'volume');
    b.title = o.muted ? '音声をオン' : '音声をオフ';
    b.setAttribute('aria-label', b.title);
    b.setAttribute('aria-pressed', String(!o.muted));
  };
  b.onclick = () => {
    o.muted = !o.muted;
    if (!o.muted && o.volume === 0 && o.effects === 0) o.volume = 0.9;
    sync();
    save('settings', o);
    update?.();
  };
  sync();
}

const levels = ['volume', 'effects'] as const;
export function mixer(o: Options): string {
  return (
    levels
      .map(
        (k) =>
          `<label class="pref mix">${k === 'volume' ? '無線音量' : '機体・環境音'}<input type="range" id="${k}" min="0" max="100" value="${Math.round(o[k] * 100)}"><output for="${k}">${Math.round(o[k] * 100)}%</output></label>`,
      )
      .join('') +
    `<label class="pref">全便の無線を聴受<input type="checkbox" id="all-radio" ${o.allRadio ? 'checked' : ''}></label>` +
    voicePicker(o)
  );
}
export function bindMixer(
  root: HTMLElement,
  o: Options,
  b: HTMLButtonElement,
  update?: () => void,
): void {
  bindVoicePicker(root, o, () => {
    save('settings', o);
    update?.();
  });
  const allRadio = root.querySelector<HTMLInputElement>('#all-radio');
  if (allRadio) {
    allRadio.onchange = () => {
      o.allRadio = allRadio.checked;
      save('settings', o);
      update?.();
    };
  }
  for (const k of levels) {
    const input = root.querySelector<HTMLInputElement>('#' + k)!;
    input.oninput = () => {
      o[k] = Number(input.value) / 100;
      root.querySelector(`output[for="${k}"]`)!.textContent = input.value + '%';
      o.muted = !o.volume && !o.effects;
      audioButton(b, o, update);
      save('settings', o);
      update?.();
    };
  }
}
