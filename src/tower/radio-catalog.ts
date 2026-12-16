import { speakCallsign } from '../core/radio/phraseology';
import { days, orders, parallel, runway, Tower, type Strip } from './operations';

export type RecordedRadioRole = 'controller' | 'pilot';

export interface RecordedRadioPhrase {
  role: RecordedRadioRole;
  text: string;
}

const strips: readonly Strip[] = ['32L', '32R', '14L', '14R'];
const entries = ['W1', 'W2', 'C1'] as const;

/**
 * List every radio sentence the Itami tower game can produce.
 *
 * The values are also used by the offline recording generator. Enumerating all
 * strips, entry points and taxi queue states keeps user-selected runway and route
 * choices backed by a recording instead of falling back to browser speech.
 */
export function buildRadioRecordingCatalog(): RecordedRadioPhrase[] {
  const phrases = new Map<string, RecordedRadioPhrase>();
  const add = (role: RecordedRadioRole, text: string, callsign: string): void => {
    const spoken = text.replace(/\b[A-Z]{2,5}\d{1,4}[A-Z]?\b/g, (token) =>
      token === callsign ? speakCallsign(token) : token,
    );
    phrases.set(role + '\n' + spoken, { role, text: spoken });
  };

  for (const day of days) {
    const game = new Tower(day);
    for (const original of game.planes) {
      for (const strip of strips) {
        for (const entry of entries) {
          for (const taxiQueued of [false, true]) {
            const plane = { ...original, strip, entry, taxiQueued };

            for (const order of Object.keys(orders)) {
              const instruction = game.instruction(plane, order as keyof typeof orders);
              add('controller', `${plane.id}, ${instruction}.`, plane.id);

              const line = game.phrase(plane, order as keyof typeof orders);
              const readback =
                order === 'holdShort'
                  ? `holding short of runway ${runway(plane.strip)}`
                  : order === 'continue'
                    ? 'continuing approach'
                    : order === 'around'
                      ? 'going around'
                      : order === 'slow'
                        ? 'reducing to one three zero knots'
                        : line;
              add('pilot', `${readback}, ${plane.id}.`, plane.id);
            }

            const designation = runway(plane.strip);
            const reports: Record<string, string> = {
              gate: 'request pushback',
              ready: 'ready to taxi',
              taxiQueue: 'holding short of Charlie one',
              taxiC1: 'taxiing to Charlie one',
              hold: `ready for departure, runway ${designation}`,
              crossWait: 'holding short of Charlie one',
              returnWait: `runway ${designation} vacated, holding short of runway ${runway(parallel(plane.strip))}`,
              approach: `eight mile final, runway ${designation}`,
              exit: `runway ${runway(parallel(plane.strip))} vacated`,
              around: 'going around',
            };
            for (const [phase, report] of Object.entries(reports)) {
              const station =
                phase === 'gate' || phase === 'ready'
                  ? 'Osaka Ground, '
                  : phase === 'approach'
                    ? 'Osaka Tower, '
                    : '';
              add('pilot', `${station}${plane.id}, ${report}.`, plane.id);
            }

            add('pilot', `${plane.id}, confirm cleared to land.`, plane.id);
          }
        }
      }
    }
  }

  // The two sample buttons use a stable pair that is included in the same audio bank.
  phrases.set('controller\nAll Nippon two zero two, runway three two right, cleared to land.', {
    role: 'controller',
    text: 'All Nippon two zero two, runway three two right, cleared to land.',
  });
  phrases.set('pilot\nRunway three two right, cleared to land, All Nippon two zero two.', {
    role: 'pilot',
    text: 'Runway three two right, cleared to land, All Nippon two zero two.',
  });

  return [...phrases.values()].sort(
    (a, b) => a.role.localeCompare(b.role) || a.text.localeCompare(b.text),
  );
}
