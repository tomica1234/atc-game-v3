/** Use natural clause boundaries; keep numbers, callsigns and clearances together. */
export function radioClips(text: string): string[] {
  return text
    .split(',')
    .map((clause) => clause.trim().replace(/[.!?]+$/, '').toLowerCase())
    .filter(Boolean);
}

export const recordedVoices = [
  { id: 'af_heart', label: 'US Female' },
  { id: 'am_michael', label: 'US Male' },
  { id: 'bf_emma', label: 'UK Female' },
  { id: 'bm_george', label: 'UK Male' },
] as const;

export function recordedVoice(controller: boolean, callsign: string, preferred?: string): string {
  if (recordedVoices.some((v) => v.id === preferred)) return preferred!;
  if (controller) return recordedVoices[0].id;
  let hash = 0;
  for (const char of callsign) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return recordedVoices[1 + (hash % (recordedVoices.length - 1))]!.id;
}
