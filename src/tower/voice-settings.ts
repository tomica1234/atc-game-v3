import { englishVoices, voiceKey, selectRadioVoice } from '../rendering/audio/browser-speech';
import type { Options } from './interface';
import { createRecordedRadioSpeech, loadRadioBank } from '../rendering/audio/recorded-speech';
import { recordedVoices } from '../rendering/audio/radio-clips';
import { seconds } from '../core/units/time';

const roles = ['towerVoice', 'pilotVoice'] as const;
export function voicePicker(options: Options): string {
  return `<details class="voice-picker">
    <summary>無線の話者と速度</summary>
    <div class="voice-fields">
      ${roles
        .map(
          (
            key,
          ) => `<div><label for="${key}">${key === 'towerVoice' ? '管制官' : 'パイロット'}</label><select id="${key}"></select>
        <button type="button" data-sample="${key}" aria-label="${key === 'towerVoice' ? '管制官' : 'パイロット'}の声を試聴">試聴</button></div>`,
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
  const synth = window.speechSynthesis;
  if (!synth || !window.SpeechSynthesisUtterance) {
    box.querySelector<HTMLElement>('.voice-fields')!.hidden = true;
    caption.textContent = 'この端末では英語音声を使用できません。交信記録は文字で確認できます。';
    return;
  }
  const abort = new AbortController();
  let playing: SpeechSynthesisUtterance | undefined;
  let recorded = false;
  const preview = createRecordedRadioSpeech();
  function stop(): void {
    preview?.cancel();
    if (playing) {
      playing = undefined;
      synth.cancel();
    }
  }
  function reset(): void {
    abort.abort();
    stop();
  }
  root.addEventListener('close', reset, { once: true });
  box.addEventListener('toggle', () => {
    if (!box.open) stop();
  });
  function refresh(): void {
    if (!box.isConnected) {
      reset();
      return;
    }
    const voices = englishVoices();
    for (const key of roles) {
      const select = box.querySelector<HTMLSelectElement>('#' + key)!;
      const auto = key === 'towerVoice' ? '自動' : '自動（便ごと）';
      select.replaceChildren(new Option(auto, ''));
      if (recorded) {
        for (const v of recordedVoices) select.add(new Option(v.label, v.id));
      } else {
        for (const v of voices) select.add(new Option(v.name + ' · ' + v.lang, voiceKey(v)));
      }
      select.value = Array.from(select.options).some((v) => v.value === o[key]) ? o[key] : '';
      select.disabled = !recorded && !voices.length;
      select.onchange = () => {
        stop();
        o[key] = select.value;
        changed();
      };
      const button = box.querySelector<HTMLButtonElement>('[data-sample="' + key + '"]')!;
      button.onclick = () => {
        stop();
        if (!o.volume) {
          caption.textContent = '無線音量を上げて試聴してください。';
          return;
        }
        const control = key === 'towerVoice';
        const text = control
          ? 'All Nippon two zero two, runway three two right, cleared to land.'
          : 'Runway three two right, cleared to land, All Nippon two zero two.';
        caption.textContent = text;
        if (recorded && preview) {
          preview.setOptions({
            muted: false,
            volume: o.volume,
            rate: o.tempo,
            towerVoice: o.towerVoice,
            pilotVoice: o.pilotVoice,
          });
          preview.replay({
            id: 'voice-preview',
            from: control ? 'Tower' : 'ANA202',
            to: control ? 'ANA202' : 'Tower',
            text,
            type: control ? 'CONTROLLER_INSTRUCTION' : 'PILOT_READBACK',
            priority: 'NORMAL',
            acknowledged: false,
            atSeconds: seconds(0),
          });
          return;
        }
        const voice = selectRadioVoice(englishVoices(), control, 'ANA202', o);
        const u = new SpeechSynthesisUtterance(text);
        u.lang = voice?.lang ?? 'en-US';
        if (voice) u.voice = voice;
        u.rate = o.tempo + (control ? 0 : 0.04);
        u.pitch = 1;
        u.volume = o.volume;
        u.onend = () => {
          if (playing === u) playing = undefined;
        };
        u.onerror = () => {
          if (playing === u) {
            playing = undefined;
            caption.textContent = '音声を再生できません。別の英語音声を選んでください。';
          }
        };
        playing = u;
        try {
          synth.speak(u);
        } catch {
          playing = undefined;
          caption.textContent = 'この端末では試聴できません。';
        }
      };
    }
    caption.textContent = recorded
      ? '事前生成した無線音声を使用します。'
      : voices.length
        ? '端末の英語音声を使用します。'
        : '利用できる声がある場合は端末の標準音声を使用します。';
  }
  speed.oninput = () => {
    stop();
    o.tempo = speed.valueAsNumber / 100;
    box.querySelector('output')!.textContent = speed.value + '%';
    changed();
  };
  synth.addEventListener?.('voiceschanged', refresh, { signal: abort.signal });
  refresh();
  void loadRadioBank().then((bank) => {
    if (!bank || abort.signal.aborted) return;
    recorded = true;
    refresh();
  });
}
