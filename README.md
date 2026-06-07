# Ahlimedia LLM-as-Judge Protocol

A reusable Blogger + Google Apps Script package for evaluating GenAI outputs using 1 to 4 evaluator models.

## What It Does

```text
Input or file
↓
Generator model creates output
↓
Evaluator panel appears
↓
User selects 1 to 4 evaluator models
↓
Each evaluator uses its own model and parameters
↓
System returns score table, token table, notes, and PDF-ready result
```

## Main Features

- Blogger frontend template
- Google Apps Script backend
- OpenRouter-compatible chat completion endpoint
- 1 to 4 evaluator models
- Dynamic sliders per evaluator:
  - temperature
  - top_p
  - top_k
  - max_tokens
- Token usage capture:
  - input tokens
  - output tokens
  - total tokens
  - cost, when available
  - latency
- Transposed evaluation table for PDF-friendly output
- Transposed token and parameter table
- Friendly error messages for unsupported file types
- Dummy progress bar for long processing
- PDF save to Google Drive

## Folder Structure

```text
apps-script/
  Code.gs
  appsscript.json

blogger/
  blogger_llm_as_judge_template.html

docs/
  LLM_AS_JUDGE_PROTOCOL.md
  SETUP_GUIDE.md

templates/
  evaluator_prompt_template.txt

examples/
  llm_as_judge_demo.html
  sample_result_report.html
  sample_result.json
```

## Quick Setup

### 1. Google Apps Script

1. Open Google Apps Script.
2. Create a new project.
3. Copy `apps-script/Code.gs` into the script editor.
4. Add Script Property:

```text
OPENROUTER_API_KEY = your_api_key
```

5. Deploy as Web App.

Recommended deployment:

```text
Execute as: Me
Who has access: Anyone
```

6. Copy the `/exec` URL.

### 2. Blogger

1. Open `blogger/blogger_llm_as_judge_template.html`.
2. Find this block:

```javascript
var GENERIC_GAS_URL = 'https://script.google.com/macros/s/ISI_URL_GAS_BAPAK/exec';
```

3. Replace the URL with your deployed Apps Script Web App URL.
4. Paste the HTML into Blogger HTML mode.

## Recommended Models

```html
<option value="google/gemini-2.5-flash-lite">Gemini 2.5 Flash Lite</option>
<option value="openai/gpt-4o-mini">GPT-4o-mini</option>
<option value="deepseek/deepseek-v4-flash">DeepSeek V4 Flash</option>
<option value="qwen/qwen3.5-9b">Qwen3.5-9B</option>
<option value="anthropic/claude-3-haiku">Claude 3 Haiku</option>
<option value="custom">Custom model ID</option>
```

## Evaluation Metrics

| Metric | Weight |
|---|---:|
| Relevance | 15% |
| Accuracy | 20% |
| Completeness | 15% |
| Groundedness | 20% |
| Format Compliance | 10% |
| Clarity | 10% |
| Anti Hallucination | 10% |

## License

MIT License.
