import { createRadioSpeech } from '../rendering/audio/browser-speech';
import { sharedNeuralTts } from '../rendering/audio/neural-tts';
import {
  NEURAL_VOICES,
  NEURAL_VOICE_LABELS,
  isNeuralVoice,
} from '../rendering/audio/vhf-radio-dsp';
import { seconds } from '../core/units/time';
import type { Options } from './interface';

const roles = ['controller', 'pilot'] as const;

export function voicePicker(options: Options): string {
  const towerCurrent =
    options.towerVoice === 'browser'
      ? 'browser'
      : isNeuralVoice(options.towerVoice)
        ? options.towerVoice
        : 'Jasper';
  const pilotCurrent = isNeuralVoice(options.pilotVoice) ? options.pilotVoice : 'auto';
  const towerChoices = [
    ...NEURAL_VOICES.map(
      (v) =>
        `<option value="${v}" ${v === towerCurrent ? 'selected' : ''}>${NEURAL_VOICE_LABELS[v]}</option>`,
    ),
    `<option value="browser" ${towerCurrent === 'browser' ? 'selected' : ''}>ブラウザ標準音声（軽量）</option>`,
  ].join('');
  const pilotChoices = [
    `<option value="auto" ${pilotCurrent === 'auto' ? 'selected' : ''}>自動（便ごとに7話者を声分け）</option>`,
    ...NEURAL_VOICES.map(
      (v) =>
        `<option value="${v}" ${v === pilotCurrent ? 'selected' : ''}>${NEURAL_VOICE_LABELS[v]}</option>`,
    ),
  ].join('');

  return `<details class="voice-picker">
    <summary>リアルタイム音声合成（TinyTTS）と速度</summary>
    <div class="voice-fields">
      <div><label for="tower-voice">管制官</label><select id="tower-voice">${towerChoices}</select>
        <button type="button" data-sample="controller" aria-label="管制官の声を試聴">試聴</button></div>
      <div><label for="pilot-voice">パイロット</label><select id="pilot-voice">${pilotChoices}</select>
        <button type="button" data-sample="pilot" aria-label="パイロットの声を試聴">試聴</button></div>
      <label class="voice-rate" for="tempo">読み上げ速度<input type="range" min="75" max="125" step="1" id="tempo" value="${Math.round(options.tempo * 100)}"><output for="tempo">${Math.round(options.tempo * 100)}%</output></label>
    </div>
    <div class="sample-caption" role="status"></div>
  </details>`;
}

export function bindVoicePicker(root: HTMLElement, o: Options, changed: () => void): void {
  const box = root.querySelector<HTMLDetailsElement>('.voice-picker')!;
  const speed = box.querySelector<HTMLInputElement>('#tempo')!;
  const towerSelect = box.querySelector<HTMLSelectElement>('#tower-voice')!;
  const pilotSelect = box.querySelector<HTMLSelectElement>('#pilot-voice')!;
  const caption = box.querySelector<HTMLElement>('.sample-caption')!;
  const voice = createRadioSpeech();
  const tts = sharedNeuralTts();
  const stop = (): void => voice?.cancel();
  const unsubscribe = tts.onStatusChange((status, stage) => {
    if (!box.isConnected) return;
    if (o.towerVoice === 'browser') {
      caption.textContent = 'ブラウザ標準音声を使用します。';
      return;
    }
    caption.textContent =
      stage ||
      (status === 'ready'
        ? 'オンデバイス Neural TTS（VHF無線フィルタ付き）が有効です。'
        : status === 'unavailable'
          ? 'WebGPU非対応のため端末の英語音声で再生します。'
          : '初回通話または試聴時に軽量 TinyTTS モデル（24 MB）をキャッシュします。');
  });
  const reset = (): void => {
    unsubscribe();
    stop();
  };
  root.addEventListener('close', reset, { once: true });
  box.addEventListener('toggle', () => {
    if (box.open && !o.muted && o.volume > 0 && o.towerVoice !== 'browser') {
      void tts.ensureLoaded();
    } else if (!box.open) stop();
  });

  towerSelect.onchange = () => {
    stop();
    o.towerVoice = towerSelect.value;
    voice?.setOptions({ towerVoice: o.towerVoice });
    changed();
  };
  pilotSelect.onchange = () => {
    stop();
    o.pilotVoice = pilotSelect.value === 'auto' ? '' : pilotSelect.value;
    voice?.setOptions({ pilotVoice: o.pilotVoice });
    changed();
  };

  for (const role of roles) {
    const button = box.querySelector<HTMLButtonElement>('[data-sample="' + role + '"]')!;
    button.onclick = async () => {
      stop();
      if (o.muted || !o.volume) {
        caption.textContent = '無線をオンにして試聴してください。';
        return;
      }
      if (o.towerVoice !== 'browser' && tts.status === 'idle') {
        await tts.ensureLoaded();
      }
      voice?.setOptions({
        muted: false,
        volume: o.volume,
        rate: o.tempo,
        towerVoice: o.towerVoice,
        pilotVoice: o.pilotVoice,
      });
      const controller = role === 'controller';
      const text = controller
        ? 'ANA202, runway three two right, cleared to land, wind three one zero at five knots.'
        : 'Runway three two right, cleared to land, ANA202.';
      caption.textContent = text;
      voice?.replay({
        id: 'voice-sample',
        type: controller ? 'CONTROLLER_INSTRUCTION' : 'PILOT_READBACK',
        from: controller ? 'Osaka Tower' : 'ANA202',
        to: controller ? 'ANA202' : 'Osaka Tower',
        text,
        atSeconds: seconds(0),
        priority: 'NORMAL',
        acknowledged: !controller,
      });
    };
  }

  speed.oninput = () => {
    stop();
    o.tempo = speed.valueAsNumber / 100;
    voice?.setOptions({ rate: o.tempo });
    box.querySelector('output')!.textContent = speed.value + '%';
    changed();
  };
}
