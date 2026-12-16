# Regenerate the radio recordings

The Itami tower game plays prerecorded AAC audio. To regenerate its recordings on an Apple silicon Mac:

1. Download the config, weights and two voice files from the [Kokoro MLX checkpoint](https://huggingface.co/mlx-community/Kokoro-82M-bf16/tree/a71e4d38b236d968966a2002c4c895dbd12b1c3c). Keep `config.json` and `kokoro-v1_0.safetensors` in a folder named `Kokoro-82M-bf16`, with `am_michael.safetensors` and `af_heart.safetensors` in its `voices/` subfolder.
2. Install the project's Node dependencies and run `node scripts/generate-radio-catalog.mjs` to generate the radio phrase catalog.
3. Run the following command with [uv](https://docs.astral.sh/uv/):

   ```sh
   uv run --no-project --python 3.12 \
     --with mlx-audio==0.6.12 --with 'misaki[en]==0.9.4' \
     --with https://github.com/explosion/spacy-models/releases/download/en_core_web_sm-3.8.0/en_core_web_sm-3.8.0-py3-none-any.whl \
     python scripts/record-radio-audio.py --model /path/to/Kokoro-82M-bf16
   ```

The script uses `afconvert` to write the audio banks and an index to `public/audio/radio`. Commit those files with any phrase changes. The game uses the generated recordings and does not need the model weights.
