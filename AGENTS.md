# Agent notes

## Testing

Ordinary suites and how a change selects them are in [docs/testing.md](docs/testing.md).

One live check follows three synthetic statements through ingest and two questions to net worth. It calls the configured model and grades the figures itself:

```sh
python3 scripts/core_job_check.py
```

The command reads `VIVA_MODEL_*` the way the product does (`load_dotenv`, then the environment). When those are unset it uses OpenRouter `google/gemini-2.5-flash-lite` and `OPENROUTER_API_KEY`. No key prints `skipped: no key` and exits 2, which is not a pass. The run stops if it would make more than 16 model calls. Expected figures live in `scripts/core_job_truth.json`.
