# Regenerate the radio recordings

The game uses pre-rendered AAC audio banks so clearances do not depend on the browser's installed voices.

1. Install `piper-tts` and download the John and Kristin Piper voice models. Keep each `.onnx` model beside its `.onnx.json` configuration.
2. Run `node scripts/generate-radio-catalog.mjs` to enumerate all tower-game radio messages, including each runway direction and taxi routing variant.
3. Run `python3 scripts/record-radio-audio.py --controller-model /path/to/en_US-john-medium.onnx --pilot-model /path/to/en_US-kristin-medium.onnx` on macOS. The script uses `afconvert` to make seekable AAC banks and writes `public/audio/radio/index.json`.

Only the generated AAC files, message index and voice credits are shipped. Model weights are not included in the game.
