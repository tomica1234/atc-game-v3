import { createRadioSpeech } from '../rendering/audio/browser-speech';
import { seconds } from '../core/units/time';
import type { Options } from './interface';

const roles = ['controller', 'pilot'] as const;
export function voicePicker(options: Options): string {
  return `<details class="voice-picker">
    <summary>事前収録音声と速度</summary>
    <div class="voice-fields">
      ${roles
        .map(
          (role) =>
            `<div><label>${role === 'controller' ? '管制官' : 'パイロット'}</label><span>${role === 'controller' ? '米国英語・男性' : '米国英語・女性'}</span>
        <button type="button" data-sample="${role}" aria-label="${role === 'controller' ? '管制官' : 'パイロット'}の声を試聴">試聴</button></div>`,
        )
        .join('')}
      <label class="voice-rate" for="tempo">読み上げ速度<input type="range" min="75" max="125" step="1" id="tempo" value="${Math.round(options.tempo * 100)}"><output for="tempo">${Math.round(options.tempo * 100)}%</output></label>
    </div>
    <div class="sample-caption" role="status"></div>
  </details>`;
}

export function bindVoicePicker(root: HTMLElement, o: Options, changed: () => void): void {
  const box = root.querySelector<HTMLDetailsElement>('.voice-picker')!;
  const speed = box.querySelector<HTMLInputElement>('#tempo')!;
  const caption = box.querySelector<HTMLElement>('.sample-caption')!;
  const voice = createRadioSpeech();
  const stop = (): void => voice?.cancel();
  const reset = (): void => stop();
  root.addEventListener('close', reset, { once: true });
  box.addEventListener('toggle', () => {
    if (!box.open) stop();
  });
  function refresh(): void {
    if (!box.isConnected) {
      reset();
      return;
    }
    for (const role of roles) {
      const button = box.querySelector<HTMLButtonElement>('[data-sample="' + role + '"]')!;
      button.onclick = () => {
        stop();
        if (o.muted || !o.volume) {
          caption.textContent = '無線をオンにして試聴してください。';
          return;
        }
        voice?.setOptions({ muted: false, volume: o.volume, rate: o.tempo });
        const controller = role === 'controller';
        const text = controller
          ? 'All Nippon two zero two, runway three two right, cleared to land.'
          : 'Runway three two right, cleared to land, All Nippon two zero two.';
        caption.textContent = text;
        voice?.replay({
          id: 'voice-sample',
          type: controller ? 'CONTROLLER_INSTRUCTION' : 'PILOT_REQUEST',
          from: controller ? 'Osaka Tower' : 'ANA202',
          to: controller ? 'ANA202' : 'Osaka Tower',
          text,
          atSeconds: seconds(0),
          priority: 'NORMAL',
          acknowledged: false,
        });
      };
    }
    caption.textContent = '事前収録音声を使用します。';
  }
  speed.oninput = () => {
    stop();
    o.tempo = speed.valueAsNumber / 100;
    voice?.setOptions({ rate: o.tempo });
    box.querySelector('output')!.textContent = speed.value + '%';
    changed();
  };
  refresh();
}
