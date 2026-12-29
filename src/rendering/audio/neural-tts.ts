/**
 * On-device Neural TTS client powered by KittenTTS Nano (15M, ~24 MB INT8, WebGPU).
 *
 * Weights are downloaded lazily on first unmuted use and stored in the browser's
 * Cache Storage so subsequent sessions initialize offline in milliseconds.
 * A serialized GPU queue with an LRU waveform cache prioritizes live transmissions
 * while allowing hover/approach pre-synthesis in the background.
 */

import type { NeuralVoiceName } from './vhf-radio-dsp';

export type NeuralTtsStatus = 'idle' | 'loading' | 'ready' | 'unavailable';

const MODEL_CACHE_NAME = 'skyport-kitten-tts-nano-v1';
const NANO_ONNX_URL =
  'https://huggingface.co/KittenML/kitten-tts-nano-0.8-int8/resolve/main/kitten_tts_nano_v0_8.onnx';
const NANO_VOICES_URL =
  'https://huggingface.co/KittenML/kitten-tts-nano-0.8-int8/resolve/main/voices.npz';
const SAMPLE_RATE = 24000;
const MAX_LRU_ENTRIES = 72;

interface KittenEngineLike {
  init(): Promise<void>;
  loadModel(modelUrl: string, voicesUrl: string): Promise<void>;
  generate(
    inputIds: number[],
    voice: string,
    speed: number,
    textLength?: number,
  ): Promise<{ waveform: Float32Array; duration?: number }>;
}

type TextToIdsFn = (text: string) => Promise<{ ids: number[]; method: string }>;

interface QueuedSynthesis {
  readonly key: string;
  readonly text: string;
  readonly voice: NeuralVoiceName;
  readonly urgent: boolean;
  readonly resolve: (pcm: Float32Array | null) => void;
}

async function fetchCachedObjectUrl(url: string): Promise<string> {
  if (typeof caches !== 'undefined') {
    try {
      const cache = await caches.open(MODEL_CACHE_NAME);
      let response = await cache.match(url);
      if (!response) {
        const fetched = await fetch(url, { mode: 'cors' });
        if (!fetched.ok) throw new Error(`TTS weight HTTP ${fetched.status}`);
        await cache.put(url, fetched.clone());
        response = fetched;
      }
      const blob = await response.blob();
      return URL.createObjectURL(blob);
    } catch {
      // Fall back to direct network fetch when Cache Storage is restricted.
    }
  }
  const res = await fetch(url, { mode: 'cors' });
  if (!res.ok) throw new Error(`TTS weight HTTP ${res.status}`);
  return URL.createObjectURL(await res.blob());
}

export class NeuralTtsClient {
  private statusValue: NeuralTtsStatus = 'idle';
  private stageText = '';
  private engine: KittenEngineLike | null = null;
  private textToIds: TextToIdsFn | null = null;
  private loadPromise: Promise<boolean> | null = null;
  private readonly cache = new Map<string, Float32Array>();
  private readonly inflight = new Map<string, Promise<Float32Array | null>>();
  private readonly queue: QueuedSynthesis[] = [];
  private processing = false;
  private readonly listeners = new Set<(status: NeuralTtsStatus, stage: string) => void>();

  get status(): NeuralTtsStatus {
    return this.statusValue;
  }

  get stage(): string {
    return this.stageText;
  }

  get sampleRate(): number {
    return SAMPLE_RATE;
  }

  onStatusChange(listener: (status: NeuralTtsStatus, stage: string) => void): () => void {
    this.listeners.add(listener);
    listener(this.statusValue, this.stageText);
    return () => this.listeners.delete(listener);
  }

  private setStatus(status: NeuralTtsStatus, stage = ''): void {
    this.statusValue = status;
    this.stageText = stage;
    for (const listener of this.listeners) listener(status, stage);
  }

  hasWebGpu(): boolean {
    return typeof navigator !== 'undefined' && 'gpu' in navigator && Boolean(navigator.gpu);
  }

  getCached(text: string, voice: NeuralVoiceName): Float32Array | undefined {
    const key = `${voice}\n${text}`;
    const hit = this.cache.get(key);
    if (!hit) return undefined;
    // Refresh LRU order.
    this.cache.delete(key);
    this.cache.set(key, hit);
    return hit;
  }

  private putCache(key: string, pcm: Float32Array): void {
    if (this.cache.has(key)) this.cache.delete(key);
    else if (this.cache.size >= MAX_LRU_ENTRIES) {
      const oldest = this.cache.keys().next().value;
      if (oldest !== undefined) this.cache.delete(oldest);
    }
    this.cache.set(key, pcm);
  }

  ensureLoaded(): Promise<boolean> {
    if (this.statusValue === 'ready') return Promise.resolve(true);
    if (this.statusValue === 'unavailable') return Promise.resolve(false);
    if (this.loadPromise) return this.loadPromise;

    if (!this.hasWebGpu()) {
      this.setStatus('unavailable', 'WebGPU非対応のためブラウザ音声を使用');
      return Promise.resolve(false);
    }

    this.loadPromise = (async () => {
      let modelBlobUrl = '';
      let voicesBlobUrl = '';
      try {
        this.setStatus('loading', 'Neural TTS エンジンを初期化中…');
        const mod = (await import('kitten-tts-webgpu')) as unknown as {
          KittenTTSEngine: new () => KittenEngineLike;
          textToInputIds: TextToIdsFn;
        };
        const engine = new mod.KittenTTSEngine();
        await engine.init();
        this.setStatus('loading', 'TinyTTS モデル（24 MB）を読込中…');
        [modelBlobUrl, voicesBlobUrl] = await Promise.all([
          fetchCachedObjectUrl(NANO_ONNX_URL),
          fetchCachedObjectUrl(NANO_VOICES_URL),
        ]);
        await engine.loadModel(modelBlobUrl, voicesBlobUrl);
        this.engine = engine;
        this.textToIds = mod.textToInputIds;
        this.setStatus('ready', 'オンデバイス Neural TTS 稼働中（WebGPU）');
        return true;
      } catch (err) {
        console.warn('[SKYPORT TTS] Falling back to Web Speech:', err);
        this.setStatus('unavailable', 'ブラウザ標準音声を使用中');
        return false;
      } finally {
        if (modelBlobUrl) URL.revokeObjectURL(modelBlobUrl);
        if (voicesBlobUrl) URL.revokeObjectURL(voicesBlobUrl);
      }
    })();

    return this.loadPromise;
  }

  /** Synthesize speech (or return from LRU cache). Urgent jobs preempt prefetch jobs. */
  synthesize(text: string, voice: NeuralVoiceName, urgent = true): Promise<Float32Array | null> {
    const trimmed = text.trim();
    if (!trimmed) return Promise.resolve(null);
    const cached = this.getCached(trimmed, voice);
    if (cached) return Promise.resolve(cached);
    if (this.statusValue === 'unavailable') return Promise.resolve(null);

    const key = `${voice}\n${trimmed}`;
    const existing = this.inflight.get(key);
    if (existing) return existing;

    const promise = new Promise<Float32Array | null>((resolve) => {
      const job: QueuedSynthesis = { key, text: trimmed, voice, urgent, resolve };
      if (urgent) {
        const firstNonUrgent = this.queue.findIndex((item) => !item.urgent);
        if (firstNonUrgent >= 0) this.queue.splice(firstNonUrgent, 0, job);
        else this.queue.push(job);
      } else {
        // Keep background prefetch queue bounded so stale hover previews don't pile up.
        while (this.queue.filter((q) => !q.urgent).length >= 3) {
          const idx = this.queue.findIndex((q) => !q.urgent);
          if (idx < 0) break;
          const dropped = this.queue.splice(idx, 1)[0]!;
          this.inflight.delete(dropped.key);
          dropped.resolve(null);
        }
        this.queue.push(job);
      }
      void this.pump();
    });

    this.inflight.set(key, promise);
    return promise;
  }

  private async pump(): Promise<void> {
    if (this.processing) return;
    this.processing = true;
    try {
      while (this.queue.length > 0) {
        const ok = await this.ensureLoaded();
        const job = this.queue.shift();
        if (!job) break;
        if (!ok || !this.engine || !this.textToIds) {
          this.inflight.delete(job.key);
          job.resolve(null);
          continue;
        }
        const hit = this.cache.get(job.key);
        if (hit) {
          this.inflight.delete(job.key);
          job.resolve(hit);
          continue;
        }
        try {
          const { ids } = await this.textToIds(job.text);
          const { waveform } = await this.engine.generate(ids, job.voice, 1.0, job.text.length);
          const copy = new Float32Array(waveform);
          this.putCache(job.key, copy);
          this.inflight.delete(job.key);
          job.resolve(copy);
        } catch (err) {
          console.warn('[SKYPORT TTS] Synthesis failed for phrase:', err);
          this.inflight.delete(job.key);
          job.resolve(null);
        }
      }
    } finally {
      this.processing = false;
    }
  }
}

let sharedClient: NeuralTtsClient | undefined;
export function sharedNeuralTts(): NeuralTtsClient {
  return (sharedClient ??= new NeuralTtsClient());
}
