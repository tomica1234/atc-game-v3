import type { RadioMessage } from '../../core/radio/radio-message';
import {
  createRadioSpeech,
  DEFAULT_VOICE_OPTIONS,
  MAX_SPEECH_QUEUE,
  radioSpeechText,
  type BrowserRadioVoiceOptions,
} from './browser-speech';
import { radioClips, recordedVoice } from './radio-clips';

type RadioBank = Record<string, Record<string, string>>;
const root = import.meta.env.BASE_URL + 'radio/';
let bankRequest: Promise<RadioBank | null> | undefined;

export function loadRadioBank(): Promise<RadioBank | null> {
  bankRequest ??= fetch(root + 'manifest.json')
    .then(async (response) => {
      if (!response.ok) return null;
      const data = (await response.json()) as { version?: number; voices?: RadioBank };
      return data.version === 1 && data.voices ? data.voices : null;
    })
    .catch(() => null);
  return bankRequest;
}

/** Static audio on Pages; browser speech remains a fallback for local builds and missing clips. */
export function createRecordedRadioSpeech() {
  const fallback = createRadioSpeech();
  if (typeof Audio === 'undefined') return fallback;
  let options = DEFAULT_VOICE_OPTIONS;
  let bank: RadioBank | null = null;
  let active: object | null = null;
  let player: HTMLAudioElement | undefined;
  let finish: (() => void) | undefined;
  const queue: RadioMessage[] = [];
  void loadRadioBank().then((value) => {
    bank = value;
  });

  function clips(message: RadioMessage): string[] | undefined {
    const controller = message.type === 'CONTROLLER_INSTRUCTION';
    const voice = recordedVoice(
      controller,
      message.from,
      controller ? options.towerVoice : options.pilotVoice,
    );
    const parts = radioClips(radioSpeechText(message));
    const urls = parts.map((part) => bank?.[voice]?.[part]);
    return urls.length && urls.every((url) => url !== undefined) ? (urls as string[]) : undefined;
  }

  function cancel(): void {
    queue.length = 0;
    active = null;
    player?.pause();
    finish?.();
    player = undefined;
    fallback?.cancel();
  }

  function play(url: string): Promise<boolean> {
    return new Promise((resolve) => {
      const audio = new Audio(root + url);
      player = audio;
      audio.volume = options.volume;
      audio.playbackRate = options.rate;
      let done = false;
      const complete = (ok: boolean): void => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        audio.onended = audio.onerror = null;
        audio.pause();
        finish = undefined;
        if (player === audio) player = undefined;
        resolve(ok);
      };
      const timer = setTimeout(() => complete(false), 30000);
      finish = () => complete(false);
      audio.onended = () => complete(true);
      audio.onerror = () => complete(false);
      void audio.play().catch(() => complete(false));
    });
  }

  function drain(): void {
    if (active || !queue.length) return;
    const message = queue.shift()!;
    const urls = clips(message);
    if (!urls || fallback?.isSpeaking) {
      fallback?.speak(message);
      drain();
      return;
    }
    const token = {};
    active = token;
    void (async () => {
      for (const url of urls) {
        const ok = await play(url);
        if (!ok || active !== token) break;
      }
      if (active !== token) return;
      active = null;
      drain();
    })();
  }

  function speak(message: RadioMessage): void {
    if (options.muted || options.volume <= 0) return;
    if (queue.length >= MAX_SPEECH_QUEUE) queue.shift();
    queue.push(message);
    drain();
  }

  return {
    get isSpeaking() {
      return active !== null || (fallback?.isSpeaking ?? false);
    },
    setOptions(next: Partial<BrowserRadioVoiceOptions>): void {
      options = { ...options, ...next };
      fallback?.setOptions(next);
      if (options.muted || options.volume <= 0) cancel();
      if (player) {
        player.volume = options.volume;
        player.playbackRate = options.rate;
      }
    },
    speak,
    cancel,
    replay(message: RadioMessage): void {
      cancel();
      speak(message);
    },
  };
}
