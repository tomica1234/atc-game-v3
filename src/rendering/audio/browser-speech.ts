import { speakCallsign } from '../../core/radio/phraseology';
import type { RadioMessage } from '../../core/radio/radio-message';
import type {
  SpeechOutput,
  SpeechSynthesisLike,
  UtteranceFactory,
} from '../../core/radio/speech-output';

/** Keep fast-forward from building up minutes of stale radio traffic. */
export const MAX_SPEECH_QUEUE = 4;

export interface BrowserRadioVoiceOptions {
  readonly muted: boolean;
  readonly volume: number;
  readonly rate: number;
  readonly towerVoice?: string;
  readonly pilotVoice?: string;
}

export const DEFAULT_VOICE_OPTIONS: BrowserRadioVoiceOptions = {
  muted: false,
  volume: 1,
  rate: 0.9,
};

function voiceIndexFor(callsign: string, voiceCount: number): number {
  let hash = 0;
  for (const letter of callsign) hash = (hash * 31 + letter.charCodeAt(0)) >>> 0;
  return hash % voiceCount;
}

/** Expand callsigns for speech while preserving their short form in the log and flight strips. */
export function radioSpeechText(message: RadioMessage): string {
  return message.text.replace(/\b[A-Z]{2,5}\d{1,4}[A-Z]?\b/g, (token) =>
    token === message.from || token === message.to ? speakCallsign(token) : token,
  );
}

export function englishVoices(
  initial: readonly SpeechSynthesisVoice[] = [],
): SpeechSynthesisVoice[] {
  let voices = initial;
  try {
    const available = globalThis.speechSynthesis?.getVoices();
    if (available?.length) voices = available;
  } catch {
    // The initial list is still usable if a browser cannot refresh it.
  }

  // macOS exposes novelty effects as ordinary English voices through Web Speech.
  const effects =
    /^(albert|bad news|bahh|bells|boing|bubbles|cellos|wobble|fred|good news|jester|junior|kathy|organ|ralph|superstar|trinoids|whisper|zarvox|grandma|grandpa|rocko|reed|shelley|eddy|flo|sandy)(?:$|\s*\()/i;
  const quality = (voice: SpeechSynthesisVoice): number => {
    const enhanced = /premium|enhanced|natural|neural/i.test(voice.name);
    const locale = /^(en-US|en-GB)$/i.test(voice.lang);
    return (
      Number(enhanced) * 8 +
      Number(locale) * 4 +
      Number(voice.default) * 2 +
      Number(voice.localService)
    );
  };

  return voices
    .filter((voice) => /^en(?:[-_]|$)/i.test(voice.lang) && !effects.test(voice.name.trim()))
    .sort((a, b) => quality(b) - quality(a) || a.name.localeCompare(b.name));
}

export function voiceKey(v: SpeechSynthesisVoice): string {
  return v.voiceURI || v.lang + ' / ' + v.name;
}

export function selectRadioVoice(
  voices: readonly SpeechSynthesisVoice[],
  controller: boolean,
  callsign: string,
  options: Pick<BrowserRadioVoiceOptions, 'towerVoice' | 'pilotVoice'>,
): SpeechSynthesisVoice | undefined {
  const find = (key?: string): SpeechSynthesisVoice | undefined =>
    key ? voices.find((v) => voiceKey(v) === key) : undefined;
  const tower = find(options.towerVoice) ?? voices[0];
  if (controller) return tower;
  const chosen = find(options.pilotVoice);
  if (chosen) return chosen;
  const alternatives = voices.filter((v) => v !== tower);
  // Use a small pool of clear voices. Avoid assigning an obscure low-quality
  // system effect to one particular flight when many voices are installed.
  const enhanced = alternatives.filter((v) => /premium|enhanced|natural|neural/i.test(v.name));
  const pool = enhanced.length ? enhanced : alternatives.slice(0, 4);
  return pool.length ? pool[voiceIndexFor(callsign, pool.length)] : tower;
}

export class BrowserRadioSpeech implements SpeechOutput {
  private readonly queue: RadioMessage[] = [];
  private active: object | null = null;
  private watchdog: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly synthesis: SpeechSynthesisLike | null,
    private readonly createUtterance: UtteranceFactory | null,
    private readonly voices: readonly SpeechSynthesisVoice[],
    private options: BrowserRadioVoiceOptions = DEFAULT_VOICE_OPTIONS,
  ) {}

  get isSpeaking(): boolean {
    return this.active !== null;
  }

  setOptions(options: Partial<BrowserRadioVoiceOptions>): void {
    this.options = { ...this.options, ...options };
    if (this.options.muted) this.cancel();
  }

  speak(message: RadioMessage): void {
    if (this.options.muted || !this.synthesis || !this.createUtterance) return;
    if (this.queue.length >= MAX_SPEECH_QUEUE) this.queue.shift();
    this.queue.push(message);
    this.drainQueue();
  }

  /** User-initiated replay takes precedence over waiting traffic. */
  replay(message: RadioMessage): void {
    this.cancel();
    this.speak(message);
  }

  private drainQueue(): void {
    if (this.active !== null || !this.synthesis || !this.createUtterance) return;
    const message = this.queue.shift();
    if (!message) return;

    const text = radioSpeechText(message);
    const token = {};
    this.active = token;
    const done = (): void => {
      if (this.active !== token) return;
      this.active = null;
      clearTimeout(this.watchdog);
      this.drainQueue();
    };

    try {
      const utterance = this.createUtterance(text) as SpeechSynthesisUtterance;
      const controller = message.type === 'CONTROLLER_INSTRUCTION';
      const voice = selectRadioVoice(
        englishVoices(this.voices),
        controller,
        message.from,
        this.options,
      );
      if (voice) utterance.voice = voice;
      utterance.lang = voice?.lang ?? 'en-US';
      utterance.pitch = controller ? 0.94 : 1.02;
      utterance.volume = this.options.volume;
      utterance.rate = Math.min(2, Math.max(0.5, this.options.rate + (controller ? 0 : 0.04)));
      utterance.onend = done;
      utterance.onerror = done;

      // Some platforms omit both events on audio-device or synthesis failure.
      this.watchdog = setTimeout(
        () => {
          if (this.active !== token) return;
          this.active = null;
          this.cancelSynthesis();
          this.drainQueue();
        },
        Math.max(15000, text.length * 130),
      );
      this.synthesis.speak(utterance);
    } catch {
      done();
    }
  }

  cancel(): void {
    this.queue.length = 0;
    this.active = null;
    clearTimeout(this.watchdog);
    this.cancelSynthesis();
  }

  private cancelSynthesis(): void {
    try {
      this.synthesis?.cancel();
    } catch {
      // A failed audio device must not interrupt the simulation.
    }
  }
}

interface RecordedClip {
  readonly file: string;
  readonly start: number;
  readonly duration: number;
}

type RecordedClipIndex = Readonly<Record<string, RecordedClip>>;

/** Play prerecorded radio speech, preserving the same queue/mute controls as live speech. */
export class RecordedRadioSpeech implements SpeechOutput {
  private readonly queue: RadioMessage[] = [];
  private readonly audio: Record<'controller' | 'pilot', HTMLAudioElement>;
  private active: object | null = null;
  private watchdog: ReturnType<typeof setTimeout> | undefined;
  private options = DEFAULT_VOICE_OPTIONS;
  private readonly index: Promise<RecordedClipIndex | null>;

  constructor(
    private readonly fallback: BrowserRadioSpeech | null,
    fetchIndex: () => Promise<RecordedClipIndex | null>,
    createAudio: () => HTMLAudioElement,
  ) {
    this.index = fetchIndex();
    this.audio = { controller: createAudio(), pilot: createAudio() };
    for (const audio of Object.values(this.audio)) {
      audio.preload = 'metadata';
      audio.volume = this.options.volume;
    }
  }

  get isSpeaking(): boolean {
    return this.active !== null || this.fallback?.isSpeaking === true;
  }

  setOptions(options: Partial<BrowserRadioVoiceOptions>): void {
    this.options = { ...this.options, ...options };
    this.fallback?.setOptions(options);
    for (const audio of Object.values(this.audio)) {
      audio.volume = this.options.volume;
      audio.playbackRate = Math.min(1.25, Math.max(0.75, this.options.rate));
    }
    if (this.options.muted) this.cancel();
  }

  speak(message: RadioMessage): void {
    if (this.options.muted) return;
    if (this.queue.length >= MAX_SPEECH_QUEUE) this.queue.shift();
    this.queue.push(message);
    this.drainQueue();
  }

  replay(message: RadioMessage): void {
    this.cancel();
    this.speak(message);
  }

  private drainQueue(): void {
    if (this.active !== null) return;
    const message = this.queue.shift();
    if (!message) return;
    const token = {};
    this.active = token;
    void this.play(message, token);
  }

  private async play(message: RadioMessage, token: object): Promise<void> {
    const role = message.type === 'CONTROLLER_INSTRUCTION' ? 'controller' : 'pilot';
    const text = radioSpeechText(message);
    const clip = (await this.index)?.[role + '\n' + text];
    if (this.active !== token) return;
    if (!clip) {
      this.playFallback(message, token);
      return;
    }

    const audio = this.audio[role];
    const done = (): void => {
      if (this.active !== token) return;
      clearTimeout(this.watchdog);
      audio.pause();
      audio.removeEventListener('timeupdate', checkEnd);
      audio.removeEventListener('error', failed);
      this.active = null;
      this.drainQueue();
    };
    const checkEnd = (): void => {
      if (audio.currentTime >= clip.start + clip.duration - 0.015) done();
    };
    const failed = (): void => {
      if (this.active !== token) return;
      clearTimeout(this.watchdog);
      audio.pause();
      audio.removeEventListener('timeupdate', checkEnd);
      audio.removeEventListener('error', failed);
      this.playFallback(message, token);
    };

    try {
      const source = `${import.meta.env.BASE_URL}audio/radio/${clip.file}`;
      if (audio.dataset.source !== source) {
        audio.pause();
        audio.src = source;
        audio.dataset.source = source;
        audio.load();
        await this.waitFor(audio, 'loadedmetadata', 'error', 15000);
      }
      if (this.active !== token) return;
      if (Math.abs(audio.currentTime - clip.start) > 0.02) {
        audio.currentTime = clip.start;
        await this.waitFor(audio, 'seeked', 'error', 8000);
      }
      if (this.active !== token) return;
      audio.volume = this.options.volume;
      audio.playbackRate = Math.min(1.25, Math.max(0.75, this.options.rate));
      audio.addEventListener('timeupdate', checkEnd);
      audio.addEventListener('error', failed, { once: true });
      this.watchdog = setTimeout(done, (clip.duration / audio.playbackRate) * 1000 + 900);
      await audio.play();
    } catch {
      if (this.active === token) this.playFallback(message, token);
    }
  }

  private waitFor(
    audio: HTMLAudioElement,
    successEvent: string,
    failureEvent: string,
    timeoutMs: number,
  ): Promise<void> {
    if (successEvent === 'loadedmetadata' && audio.readyState >= HTMLMediaElement.HAVE_METADATA)
      return Promise.resolve();
    return new Promise((resolve, reject) => {
      const cleanup = (): void => {
        audio.removeEventListener(successEvent, success);
        audio.removeEventListener(failureEvent, failure);
        clearTimeout(timer);
      };
      const success = (): void => {
        cleanup();
        resolve();
      };
      const failure = (): void => {
        cleanup();
        reject(new Error('Recorded radio audio could not be loaded.'));
      };
      const timer = setTimeout(failure, timeoutMs);
      audio.addEventListener(successEvent, success, { once: true });
      audio.addEventListener(failureEvent, failure, { once: true });
    });
  }

  private playFallback(message: RadioMessage, token: object): void {
    if (!this.fallback) {
      this.active = null;
      this.drainQueue();
      return;
    }
    this.fallback.replay(message);
    const check = (): void => {
      if (this.active !== token) return;
      if (!this.fallback?.isSpeaking) {
        this.active = null;
        this.drainQueue();
        return;
      }
      this.watchdog = setTimeout(check, 120);
    };
    this.watchdog = setTimeout(check, 120);
  }

  cancel(): void {
    this.queue.length = 0;
    this.active = null;
    clearTimeout(this.watchdog);
    for (const audio of Object.values(this.audio)) audio.pause();
    this.fallback?.cancel();
  }
}

/**
 * Build the browser radio voice, or null when speech synthesis is unavailable.
 *
 * Voices load asynchronously in most browsers, so this reads whatever is present at startup and
 * leaves per-utterance selection to selectRadioVoice, using a new snapshot of the
 * list on every transmission. A missing API yields null and the game stays text-only.
 */
function createBrowserRadioSpeech(): BrowserRadioSpeech | null {
  const synth = typeof window !== 'undefined' ? (window.speechSynthesis ?? null) : null;
  if (synth === null) return null;

  const speechSynthesisLike: SpeechSynthesisLike = {
    speak: (u) => synth.speak(u as SpeechSynthesisUtterance),
    cancel: () => synth.cancel(),
    get speaking() {
      return synth.speaking;
    },
  };

  const createUtterance: UtteranceFactory = (text) => new SpeechSynthesisUtterance(text);

  // The voice list is usually empty this early; the getter re-reads it per transmission.
  const voices = englishVoices();

  return new BrowserRadioSpeech(speechSynthesisLike, createUtterance, voices);
}

/** Use static radio recordings where available, with device speech as a compatibility fallback. */
export function createRadioSpeech(): RecordedRadioSpeech | null {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
  const fallback = createBrowserRadioSpeech();
  const fetchIndex = async (): Promise<RecordedClipIndex | null> => {
    try {
      const response = await fetch(`${import.meta.env.BASE_URL}audio/radio/index.json`, {
        cache: 'no-cache',
      });
      if (!response.ok) return null;
      return (await response.json()) as RecordedClipIndex;
    } catch {
      return null;
    }
  };
  return new RecordedRadioSpeech(fallback, fetchIndex, () => new Audio());
}
