import { kix, fuk } from '../content/airports/kansai';
import { createRadioSpeech } from '../rendering/audio/browser-speech';
import type { RadioMessage } from '../core/radio/radio-message';
import { seconds } from '../core/units/time';
import { digits } from './engine';
import { hhmmss, icon, type Options } from './interface';
import {
  onFinal,
  parallel,
  readbackPhrase,
  returning,
  runway,
  type Order,
  type Plane,
  type Tower,
} from './operations';

export function radio(
  game: Tower,
  list: HTMLElement,
  options: Options,
  note: (message: string) => void,
): {
  order: (p: Plane, o: Order) => void;
  prefetchOrder: (p: Plane, o: Order) => void;
  update: () => void;
  configure: () => void;
  speaking: () => boolean;
  rebuild: (restore: () => void) => void;
  stop: () => void | undefined;
  focus: (callsign: string | undefined) => void;
} {
  const station = kix ? 'Kansai' : fuk ? 'Fukuoka' : 'Osaka';
  const voice = createRadioSpeech();
  const reports = new Map<Plane, string>(),
    prefetched = new Set<string>(),
    warned = new Set<Plane>();
  const replies: { at: number; p: Plane; text: string; ground: boolean }[] = [];
  let serial = 0;
  let focused: string | undefined;
  let reconstructing = false;
  function rebuild(restore: () => void): void {
    voice?.cancel();
    reports.clear();
    prefetched.clear();
    warned.clear();
    replies.length = 0;
    list.replaceChildren();
    reconstructing = true;
    try {
      restore();
    } finally {
      reconstructing = false;
    }
  }
  function configure(): void {
    voice?.setOptions({
      muted: options.muted || options.volume <= 0,
      volume: options.volume,
      rate: options.tempo,
      towerVoice: options.towerVoice,
      pilotVoice: options.pilotVoice,
    });
  }
  configure();
  function say(
    p: Plane,
    text: string,
    ground: boolean,
    role: 'atc' | 'pilot' | 'readback' = 'pilot',
    at = game.time,
  ): void {
    const control = role === 'atc',
      channel = ground ? 'Ground' : 'Tower';
    const message: RadioMessage = {
      id: String(++serial),
      type: control
        ? 'CONTROLLER_INSTRUCTION'
        : role === 'readback'
          ? 'PILOT_READBACK'
          : 'PILOT_REQUEST',
      from: control ? channel : p.id,
      to: control ? p.id : channel,
      text,
      acknowledged: role === 'readback',
      priority: p.emergency ? 'EMERGENCY' : 'NORMAL',
      atSeconds: seconds(at),
    };
    const row = document.createElement('button');
    row.className = 'call ' + role + (p.emergency ? ' emergency' : '');
    row.title = '交信を再生';
    row.innerHTML = `<span><b>${control ? (ground ? 'GND' : 'TWR') : p.id}</b> ${hhmmss(game.day.hour, at)} ${icon('repeat')}</span><span lang="en"></span>`;
    row.lastElementChild!.textContent = text;
    row.onclick = () => {
      if (!voice || options.muted || options.volume <= 0) {
        note(!voice ? 'この端末では音声を再生できません' : '無線音声がオフです');
        return;
      }
      voice.replay(message);
    };
    list.prepend(row);
    if (list.children.length > 50) list.lastElementChild?.remove();
    if (reconstructing) return;
    if (p.id === focused) voice?.speak(message);
  }
  function prefetchOrder(p: Plane, o: Order): void {
    if (!voice || options.muted || options.volume <= 0 || p.id !== focused) return;
    const atcText = p.id + ', ' + game.instruction(p, o) + '.';
    const pilotText = readbackPhrase(p, o) + ', ' + p.id + '.';
    voice.prefetch({
      id: 'pre-atc',
      type: 'CONTROLLER_INSTRUCTION',
      from: 'Tower',
      to: p.id,
      text: atcText,
      acknowledged: false,
      priority: 'NORMAL',
      atSeconds: seconds(game.time),
    });
    voice.prefetch({
      id: 'pre-rb',
      type: 'PILOT_READBACK',
      from: p.id,
      to: 'Tower',
      text: pilotText,
      acknowledged: true,
      priority: 'NORMAL',
      atSeconds: seconds(game.time + 1.4),
    });
  }
  function order(p: Plane, o: Order): void {
    const ground = [
      'push',
      'taxi',
      'far',
      'taxiW1',
      'taxiW2',
      'taxiC1',
      'park',
      'holdShort',
      'groundHold',
      'resumeGround',
    ].includes(o);
    say(p, p.id + ', ' + game.instruction(p, o) + '.', ground, 'atc');
    const answer = readbackPhrase(p, o);
    replies.push({ at: game.time + 1.4, p, text: answer + ', ' + p.id + '.', ground });
    if (o === 'continue') note(p.id + ' 進入継続。着陸許可は別に必要です');
    if (o === 'around') reports.set(p, 'around');
  }
  function update(): void {
    while (replies[0] && replies[0].at <= game.time) {
      const r = replies.shift()!;
      say(r.p, r.text, r.ground, 'readback', r.at);
    }
    for (const p of game.visible) {
      if (p.id === focused && voice && !options.muted && options.volume > 0) {
        if (p.phase === 'inbound' && !onFinal(p, game.time) && p.eta - game.time <= 230) {
          const key = p.id + ':approach:' + p.strip;
          if (!prefetched.has(key)) {
            prefetched.add(key);
            voice.prefetch({
              id: 'pre-app',
              type: 'PILOT_REQUEST',
              from: p.id,
              to: 'Tower',
              text: `${station} Tower, ${p.id}, eight mile final, runway ${runway(p.strip)}.`,
              acknowledged: false,
              priority: 'NORMAL',
              atSeconds: seconds(game.time),
            });
          }
        } else if (
          (p.phase === 'push' || p.phase === 'taxi' || p.phase === 'land') &&
          p.end - game.time <= 14
        ) {
          const key = p.id + ':end:' + p.phase + ':' + p.strip;
          if (!prefetched.has(key)) {
            prefetched.add(key);
            const upcoming =
              p.phase === 'push'
                ? `${p.id}, ready to taxi.`
                : p.phase === 'taxi'
                  ? `${p.id}, ready for departure, runway ${runway(p.strip)}.`
                  : `${p.id}, runway ${runway(kix || fuk ? p.strip : parallel(p.strip))} vacated.`;
            voice.prefetch({
              id: 'pre-gnd',
              type: 'PILOT_REQUEST',
              from: p.id,
              to: 'Ground',
              text: upcoming,
              acknowledged: false,
              priority: 'NORMAL',
              atSeconds: seconds(game.time),
            });
          }
        }
      }
      const phase = returning(p, game.time)
        ? 'around'
        : p.phase === 'inbound' && onFinal(p, game.time)
          ? 'approach'
          : p.phase;
      if (phase === 'approach' && p.eta - game.time <= 60 && !warned.has(p)) {
        reports.set(p, phase);
        warned.add(p);
        note(p.id + ' 未許可。接地15秒前に自動復行します');
        say(p, p.id + ', confirm cleared to land.', false);
      }
      if (phase === 'around') warned.delete(p);
      if (reports.get(p) === phase) continue;
      reports.set(p, phase);
      if (
        phase === 'inbound' &&
        p.emergency?.type === 'fuel' &&
        p.emergency.fuelDeadline !== undefined
      ) {
        const minutes = Math.ceil((p.emergency.fuelDeadline - game.time) / 60);
        say(
          p,
          'MAYDAY, MAYDAY, MAYDAY, FUEL. ' +
            station +
            ' Tower, ' +
            p.id +
            ', fuel endurance ' +
            digits(minutes) +
            ' minutes, ' +
            digits(p.emergency.personsOnBoard) +
            ' persons on board, request immediate landing.',
          false,
        );
        note(p.id + ' MAYDAY FUEL。燃料残り ' + minutes + ' 分、緊急着陸を要請');
        continue;
      }
      if (phase === 'inbound' && p.emergency?.type === 'medical') {
        say(
          p,
          'PAN-PAN, PAN-PAN, PAN-PAN, MEDICAL. ' +
            station +
            ' Tower, ' +
            p.id +
            ', critically ill passenger on board, ' +
            digits(p.emergency.personsOnBoard) +
            ' persons on board, request priority landing.',
          false,
        );
        note(p.id + ' PAN-PAN MEDICAL。急病人発生、優先着陸を要請');
        continue;
      }
      const line: Partial<Record<typeof phase, string>> = {
        gate: 'request pushback',
        ready: 'ready to taxi',
        taxiQueue: 'holding short of Charlie one',
        taxiC1: 'taxiing to Charlie one',
        hold: 'ready for departure, runway ' + runway(p.strip),
        crossWait: 'holding short of Charlie one',
        returnWait:
          'runway ' +
          runway(p.strip) +
          ' vacated, holding short of runway ' +
          runway(parallel(p.strip)),
        approach:
          'eight mile final, runway ' +
          runway(p.strip) +
          (p.emergency?.type === 'fuel' && p.emergency.fuelDeadline !== undefined
            ? ', fuel endurance ' +
              Math.ceil((p.emergency.fuelDeadline - game.time) / 60) +
              ' minutes, request immediate landing'
            : p.emergency?.type === 'medical'
              ? ', medical priority, request ambulance at stand'
              : ''),
        exit: 'runway ' + runway(kix || fuk ? p.strip : parallel(p.strip)) + ' vacated',
        around: 'going around',
      };
      const text = line[phase];
      const ground = phase === 'gate' || phase === 'ready' || phase === 'exit';
      if (text)
        say(
          p,
          (phase === 'gate'
            ? station + ' Ground, '
            : phase === 'approach'
              ? station + ' Tower, '
              : '') +
            p.id +
            ', ' +
            text +
            '.',
          ground,
        );
      if (phase === 'approach') note(p.id + ' 8 NM　着陸許可を確認');
    }
  }
  return {
    order,
    prefetchOrder,
    update,
    configure,
    speaking: () => voice?.isSpeaking ?? false,
    rebuild,
    stop: () => voice?.cancel(),
    focus: (callsign) => {
      if (focused === callsign) return;
      focused = callsign;
      voice?.cancel();
    },
  };
}
