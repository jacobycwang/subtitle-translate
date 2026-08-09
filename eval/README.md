# Prompt evaluation

Official Netflix subtitle payloads, aligned samples, API outputs, and scores stay local under ignored `eval-data/` and `eval-results/`. Do not commit or redistribute them.

1. In Netflix playback, capture the official Japanese and Traditional Chinese timed-text payloads with Chrome DevTools and save them under `eval-data/raw/`.
2. Build an aligned, evenly sampled dataset:

   `npm run eval:dataset -- --netflix-id 82117239 --title "Title" --ja eval-data/raw/82117239.ja.ttml --zh-tw eval-data/raw/82117239.zh-TW.ttml --limit 48`

3. Compare candidate system prompts with the official translation as a reference, not an exact lexical gold answer:

   `npm run eval:prompts -- --limit 24`

The evaluator reads `GEMINI_API_KEY` from `.env`, never prints it, and stores detailed output in ignored `eval-results/`. Review individual low scores before changing the production prompt; automatic judging is directional evidence, not ground truth.
