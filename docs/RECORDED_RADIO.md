# Prerecorded Itami radio

The actual flight-plan callsign is separate from the marketing flight number and
operator. J-AIR-operated JAL flights may still file JAL (JAPANAIR); fictional
JLJ-filed flights are explicitly selected in the scenario. Do not infer a filed
callsign from the livery. Routine ground holds use HOLD POSITION / HOLDING;
STOP IMMEDIATELY is reserved for the appropriate urgent procedure.

References:
- ICAO Doc 4444, chapter 12 (phraseology), and Japan AIP ENR 1.1.
- https://www.jair.co.jp/about/ayumi.html (JAL flight-number operation)
- https://www.faa.gov/air_traffic/publications/atpubs/cnt_html/chap3_section_3.html
- https://huggingface.co/hexgrad/Kokoro-82M (model and voice source, Apache-2.0 weights)

## Build on a developer machine

Install Python 3.11, ffmpeg and espeak-ng. Use an isolated Python environment and
install the appropriate PyTorch build for your CPU or GPU, then the requirements.

```sh
pnpm install --frozen-lockfile
RADIO_CORPUS_PATH=/tmp/itami-radio.json pnpm exec vitest run test/unit/radio-corpus.test.ts
python -m pip install -r scripts/radio/requirements.txt
python scripts/radio/generate.py /tmp/itami-radio.json
pnpm run build
```

Use `--device cuda` for a configured CUDA PyTorch environment. Generated clips
are intentionally ignored by git and are copied from public/radio into dist by
Vite. The Pages build job exports the corpus and generates or restores the recordings
before Vite builds; pull requests build and test without deploying. No TTS service is required during
play. If a manifest is missing or an utterance is not covered, the game falls
back to browser speech. The clause corpus comes from the same live phrase
functions as the game; voice assets are generated with four different voices.
Band-limited compressed audio is generated offline. This initial pass still
needs listening tests for aviation pronunciation, timing, iOS playback, and
a full phraseology review against the current Japanese procedures.
