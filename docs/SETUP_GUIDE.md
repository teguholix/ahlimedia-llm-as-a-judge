# Setup Guide

## A. Google Apps Script Setup

1. Create a new Google Apps Script project.
2. Copy all content from `apps-script/Code.gs`.
3. Save the project.
4. Open Project Settings.
5. Add this Script Property:

```text
OPENROUTER_API_KEY = your_api_key
```

6. Deploy as Web App.

Deployment settings:

```text
Execute as: Me
Who has access: Anyone
```

7. Copy the Web App URL ending with `/exec`.

## B. Blogger Setup

1. Open `blogger/blogger_llm_as_judge_template.html`.
2. Replace this placeholder:

```javascript
var GENERIC_GAS_URL = 'https://script.google.com/macros/s/ISI_URL_GAS_BAPAK/exec';
```

3. Paste your real Apps Script `/exec` URL.
4. Paste the HTML into Blogger HTML mode.
5. Publish the page.

## C. Testing

Open the deployed Blogger page.

Try:

1. Upload a text file or PDF.
2. Click Analyze.
3. Wait until the report appears.
4. Open Evaluator Panel.
5. Choose 1 to 4 evaluator models.
6. Run evaluation.
7. Check score table and token usage table.

## D. Important Notes

- Some models do not support image input.
- If a model fails, the system keeps other evaluator results.
- Failed evaluator models do not enter the average calculation.
- Temperature for evaluator should normally be low, between 0.0 and 0.2.
- `top_k = 0` means it will not be sent to the model.
- `max_tokens = 0` means it will not be sent to the model.
