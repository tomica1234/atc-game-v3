import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { speakCallsign } from '../../src/core/radio/phraseology';
import { radioClips, recordedVoice, recordedVoices } from '../../src/rendering/audio/radio-clips';
import {
  days,
  orders,
  Tower,
  type Entry,
  type Order,
  type Phase,
  type Strip,
} from '../../src/tower/operations';
import { radioReadback, radioReport } from '../../src/tower/radio-phrases';

describe('prerecorded radio corpus', () => {
  it('generates clauses from every shipped shift, runway, route and pilot response', () => {
    const clips = new Set<string>();
    const add = (text: string): void => {
      for (const clip of radioClips(text)) clips.add(clip);
    };
    const strips: Strip[] = ['32L', '32R', '14L', '14R'];
    const entries: Entry[] = ['W1', 'W2', 'C1'];
    const reports: (Phase | 'approach' | 'around')[] = [
      'gate',
      'ready',
      'taxiQueue',
      'taxiC1',
      'hold',
      'crossWait',
      'returnWait',
      'approach',
      'exit',
      'around',
    ];
    for (const day of days) {
      const game = new Tower(day);
      for (const plane of game.planes) {
        add(speakCallsign(plane.radioCallsign ?? plane.id));
        for (const strip of strips) {
          for (const entry of entries) {
            for (const taxiQueued of [false, true]) {
              const p = { ...plane, strip, entry, taxiQueued };
              for (const o of Object.keys(orders) as Order[]) {
                add(game.instruction(p, o));
                add(radioReadback(game, p, o));
              }
              for (const phase of reports) {
                const text = radioReport(p, phase);
                if (text) add(text);
              }
            }
          }
        }
      }
    }
    add('Osaka Ground, Osaka Tower, confirm cleared to land');
    add('All Nippon two zero two, runway three two right, cleared to land.');
    expect(clips.has('hold position')).toBe(true);
    expect(clips.has('holding')).toBe(true);
    expect(clips.has('j air one two one')).toBe(true);
    expect(clips.has('stop immediately')).toBe(false);
    expect(clips.size).toBeGreaterThan(40);
    const destination = process.env.RADIO_CORPUS_PATH;
    if (destination) {
      writeFileSync(
        destination,
        JSON.stringify({ voices: recordedVoices.map((v) => v.id), clips: [...clips].sort() }),
      );
    }
  });

  it('keeps callsigns, runway numbers and phrase chunks intact', () => {
    expect(radioClips('J Air one two one, runway three two right, cleared to land.')).toEqual([
      'j air one two one',
      'runway three two right',
      'cleared to land',
    ]);
    expect(recordedVoice(true, 'JAL123')).toBe(recordedVoices[0].id);
    expect(recordedVoice(false, 'JLJ121')).toBe(recordedVoice(false, 'JLJ121'));
  });
});
