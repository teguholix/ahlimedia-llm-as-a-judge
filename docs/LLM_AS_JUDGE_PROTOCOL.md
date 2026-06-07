# LLM-as-Judge Protocol

## Purpose

This protocol evaluates the quality of a generated AI output.

It is not limited to RAG. It can be used for:
- pure text generation
- document analysis
- report generation
- image analysis, when the selected evaluator supports image input
- prompt-output evaluation

## Main Principle

```text
Prompt or instruction = evaluation reference
Source input = evidence
Generated output = object being evaluated
Evaluator models = judges
Scores = evaluation result
```

## Required Evaluator Controls

Every evaluator model must have:

```text
model dropdown
custom model ID
temperature slider
top_p slider
top_k slider
max_tokens slider
```

## Recommended Default Parameters

```text
temperature = 0.1
top_p = 0.95
top_k = 0
max_tokens = 4096
```

## Metrics

All metric scores use 0 to 100.

| Metric | Meaning | Weight |
|---|---|---:|
| Relevance | Output matches user instruction | 15% |
| Accuracy | Output is correct based on source input | 20% |
| Completeness | Output covers important points | 15% |
| Groundedness | Claims are supported by source input | 20% |
| Format | Output follows requested format | 10% |
| Clarity | Output is clear and easy to understand | 10% |
| Anti Hallucination | High score means low unsupported claims | 10% |

## Output JSON

Evaluator must return JSON only.

```json
{
  "summary": "Short evaluation summary.",
  "scores": {
    "relevansi": 0,
    "akurasi": 0,
    "kelengkapan": 0,
    "groundedness": 0,
    "format": 0,
    "kejelasan": 0,
    "anti_hallucination": 0
  },
  "final_score": 0,
  "verdict": "Sangat layak / Layak / Perlu revisi ringan / Perlu revisi besar / Tidak layak",
  "strengths": [],
  "weaknesses": [],
  "revision_suggestions": [],
  "risk_notes": []
}
```

## Table Layout

Use transposed tables because evaluator count is limited to 4.

### Evaluation Table

| Metric | Evaluator 1 | Evaluator 2 | Evaluator 3 | Evaluator 4 | Average |
|---|---:|---:|---:|---:|---:|

### Token Table

| Usage Metric | Evaluator 1 | Evaluator 2 | Evaluator 3 | Evaluator 4 | Total or Average |
|---|---:|---:|---:|---:|---:|

## Error Handling

If an evaluator fails, continue running other evaluators.

Friendly message format:

```text
Model [model name] tidak menerima analisis gambar.
Model [model name] tidak menerima analisis teks.
Model [model name] tidak menerima analisis video.
Model [model name] gagal dipanggil. Coba model lain.
```

Failed evaluator must appear in the status table but must not be included in average score.
