/**
 * AHLIMEDIA LLM-AS-JUDGE BACKEND
 * Google Apps Script backend for Blogger.
 *
 * Required Script Property:
 * OPENROUTER_API_KEY = your_api_key
 *
 * Deploy:
 * Execute as: Me
 * Who has access: Anyone
 */

var OPENROUTER_API_KEY = '';
var OPENROUTER_DEFAULT_MODEL = 'google/gemini-2.5-flash-lite';
var OPENROUTER_REFERER = 'https://ahlimedia.com';
var OPENROUTER_TITLE = 'Ahlimedia LLM-as-Judge';

var DRIVE_ROOT_FOLDER = 'ahlimedia_llm_as_judge';
var DRIVE_REPORT_FOLDER = 'reports';

var MAX_TEXT_CHARS = 90000;
var MAX_JUDGE_TEXT_CHARS = 70000;
var MAX_EVALUATORS = 4;

function doGet(e) {
  var p = e && e.parameter ? e.parameter : {};
  var callback = p.callback || '';

  try {
    var action = p.action || 'ping';
    var result;

    if (action === 'ping') {
      result = {
        ok: true,
        message: 'Ahlimedia LLM-as-Judge backend aktif.',
        time: new Date().toISOString(),
        defaultModel: OPENROUTER_DEFAULT_MODEL
      };
    } else if (action === 'getJobResult') {
      result = getJobResult_(p.jobId || '');
    } else {
      result = { ok: false, status: 'error', error: 'Action GET tidak dikenal.', action: action };
    }

    return jsonOutput_(result, callback);
  } catch (err) {
    return jsonOutput_(errorObject_(err), callback);
  }
}

function doPost(e) {
  try {
    var body = parseBody_(e);
    var action = body.action || '';

    if (action === 'startAnalysisJob') {
      return jsonOutput_(startAnalysisJob_(body));
    }

    if (action === 'startJudgeEvaluationJob') {
      return jsonOutput_(startJudgeEvaluationJob_(body));
    }

    if (action === 'startSavePdfJob') {
      return jsonOutput_(startSavePdfJob_(body));
    }

    return jsonOutput_({ ok: false, status: 'error', error: 'Action POST tidak dikenal.', action: action });
  } catch (err) {
    return jsonOutput_(errorObject_(err));
  }
}

function parseBody_(e) {
  if (!e || !e.postData || !e.postData.contents) return {};
  try {
    return JSON.parse(e.postData.contents);
  } catch (err) {
    return {};
  }
}

function jsonOutput_(obj, callback) {
  var text = JSON.stringify(obj || {});
  if (callback) {
    return ContentService
      .createTextOutput(callback + '(' + text + ');')
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  }

  return ContentService
    .createTextOutput(text)
    .setMimeType(ContentService.MimeType.JSON);
}

function errorObject_(err) {
  return {
    ok: false,
    status: 'error',
    error: String(err && err.message ? err.message : err),
    stack: String(err && err.stack ? err.stack : '')
  };
}

function jobKey_(jobId) {
  return 'ahlimedia_judge_job_' + String(jobId || '').trim();
}

function putJob_(jobId, data) {
  var safe = data || {};
  var text = JSON.stringify(safe);

  if (text.length > 95000) {
    if (safe.report) safe.report = compactReport_(safe.report);
    if (safe.rawText) safe.rawText = String(safe.rawText).substring(0, 3000);
    if (safe.evaluation) safe.evaluation = compactEvaluation_(safe.evaluation);
    text = JSON.stringify(safe);
  }

  if (text.length > 95000) {
    safe = {
      ok: true,
      status: 'done',
      jobId: jobId,
      note: 'Hasil otomatis diringkas karena terlalu besar.',
      report: compactReport_(safe.report || {}),
      evaluation: compactEvaluation_(safe.evaluation || {})
    };
    text = JSON.stringify(safe);
  }

  CacheService.getScriptCache().put(jobKey_(jobId), text, 21600);
}

function getJobResult_(jobId) {
  jobId = String(jobId || '').trim();

  if (!jobId) {
    return { ok: false, status: 'error', error: 'jobId kosong.' };
  }

  var raw = CacheService.getScriptCache().get(jobKey_(jobId));

  if (!raw) {
    return {
      ok: true,
      status: 'running',
      jobId: jobId,
      message: 'Job belum selesai atau hasil sudah kedaluwarsa.'
    };
  }

  try {
    return JSON.parse(raw);
  } catch (err) {
    return { ok: false, status: 'error', jobId: jobId, error: 'Gagal membaca hasil job.' };
  }
}

function startAnalysisJob_(body) {
  body = body || {};
  var jobId = String(body.jobId || Utilities.getUuid()).trim();

  putJob_(jobId, {
    ok: true,
    status: 'running',
    jobId: jobId,
    started_at: new Date().toISOString()
  });

  try {
    var payload = mergePayload_(body);
    var result = analyzeSubmission_(payload);

    result.ok = true;
    result.status = 'done';
    result.jobId = jobId;
    result.finished_at = new Date().toISOString();

    putJob_(jobId, result);

    return { ok: true, status: 'submitted', jobId: jobId };
  } catch (err) {
    var errorResult = errorObject_(err);
    errorResult.ok = true;
    errorResult.status = 'error';
    errorResult.jobId = jobId;
    errorResult.friendly_error = friendlyModelError_('', body && body.payload ? body.payload.mimeType : '', err);

    putJob_(jobId, errorResult);
    return errorResult;
  }
}

function analyzeSubmission_(payload) {
  payload = payload || {};

  var prompt = buildAnalysisPrompt_(payload);
  var cfg = getGenerationConfig_(payload);
  var model = getModelFromPayload_(payload);
  var modelResult = callAhlimediaModel_(prompt, payload, model, cfg);

  var parsed = parseJsonLoose_(modelResult.text) || fallbackReport_(modelResult.text);
  var report = normalizeReport_(parsed);

  return {
    ok: true,
    provider: 'Ahlimedia',
    model: model,
    generationConfig: cfg,
    usage: modelResult.usage,
    latency_ms: modelResult.latency_ms,
    fileName: String(payload.fileName || ''),
    mimeType: String(payload.mimeType || ''),
    analysisMode: String(payload.analysisMode || 'resume'),
    report: report,
    rawText: modelResult.text.substring(0, 8000)
  };
}

function buildAnalysisPrompt_(payload) {
  var fileName = String(payload.fileName || 'file upload').trim();
  var mimeType = String(payload.mimeType || '').trim();
  var analysisMode = String(payload.analysisMode || 'resume').trim();
  var targetType = String(payload.targetType || 'generic').trim();
  var outputLanguage = String(payload.outputLanguage || 'id').trim();
  var extraInstruction = String(payload.extraInstruction || '').trim();
  var textContent = String(payload.textContent || '').trim();

  if (textContent.length > MAX_TEXT_CHARS) {
    textContent = textContent.substring(0, MAX_TEXT_CHARS) + '\n\n[Teks dipotong karena terlalu panjang.]';
  }

  var modeText = analysisMode === 'recommendation'
    ? 'Buat analisis dan rekomendasi praktis berdasarkan isi file.'
    : 'Buat resume isi file secara jelas, runtut, dan mudah dipahami.';

  return [
    'Anda adalah analis dokumen profesional.',
    'Tugas Anda adalah membaca isi file yang diunggah pengguna, lalu membuat laporan ringkas yang siap dijadikan PDF.',
    '',
    'INFORMASI FILE',
    'Nama file: ' + fileName,
    'MIME type: ' + mimeType,
    'Jenis keluaran: ' + modeText,
    'Fokus konten: ' + targetType,
    'Bahasa laporan: ' + (outputLanguage === 'en' ? 'English' : 'Bahasa Indonesia'),
    '',
    'INSTRUKSI TAMBAHAN',
    extraInstruction || 'Tidak ada instruksi tambahan.',
    '',
    'ISI FILE HASIL EKSTRAKSI',
    textContent || '[Tidak ada teks hasil ekstraksi. Jika file berupa gambar, gunakan lampiran gambar jika tersedia.]',
    '',
    'ATURAN ANALISIS',
    '1. Jangan mengarang bagian yang tidak ada pada file.',
    '2. Jika isi file tidak terbaca, tulis keterbatasannya dengan jujur.',
    '3. Jika mode resume, fokus pada inti isi, struktur, poin penting, dan kesimpulan.',
    '4. Jika mode rekomendasi, fokus pada masalah, peluang, saran perbaikan, dan rencana tindak lanjut.',
    '5. Gunakan bahasa yang jelas, singkat, dan profesional.',
    '6. Kembalikan JSON valid saja. Jangan gunakan markdown.',
    '',
    'STRUKTUR JSON WAJIB',
    '{',
    '  "report_title": "judul laporan",',
    '  "executive_summary": "ringkasan umum satu paragraf",',
    '  "file_resume": "resume isi file 3 sampai 6 paragraf",',
    '  "key_points": ["poin penting"],',
    '  "content_structure": ["struktur isi file"],',
    '  "important_terms": ["istilah atau variabel penting"],',
    '  "findings": [{"aspect":"aspek", "finding":"temuan", "impact":"dampak"}],',
    '  "recommendations": ["rekomendasi praktis"],',
    '  "content_ideas": ["ide konten atau tindak lanjut"],',
    '  "data_notes": ["catatan data jika ada"],',
    '  "limitations": ["keterbatasan analisis"],',
    '  "conclusion": "kesimpulan singkat"',
    '}'
  ].join('\n');
}

function startJudgeEvaluationJob_(body) {
  body = body || {};
  var jobId = String(body.jobId || Utilities.getUuid()).trim();

  putJob_(jobId, {
    ok: true,
    status: 'running',
    jobId: jobId,
    started_at: new Date().toISOString()
  });

  try {
    var payload = mergePayload_(body);
    var result = runJudgeEvaluation_(payload);

    result.ok = true;
    result.status = 'done';
    result.jobId = jobId;
    result.finished_at = new Date().toISOString();

    putJob_(jobId, result);

    return { ok: true, status: 'submitted', jobId: jobId };
  } catch (err) {
    var errorResult = errorObject_(err);
    errorResult.ok = true;
    errorResult.status = 'error';
    errorResult.jobId = jobId;

    putJob_(jobId, errorResult);
    return errorResult;
  }
}

function runJudgeEvaluation_(payload) {
  payload = payload || {};

  var evaluators = payload.evaluators || [];
  if (!Array.isArray(evaluators) || !evaluators.length) {
    throw new Error('Model evaluator belum dipilih.');
  }

  evaluators = evaluators.slice(0, MAX_EVALUATORS);

  var results = [];

  for (var i = 0; i < evaluators.length; i++) {
    var evaluator = evaluators[i] || {};
    var model = String(evaluator.model || '').trim();
    var cfg = getGenerationConfig_(evaluator);
    var prompt = buildJudgePrompt_(payload, evaluator, i + 1);

    if (!model) continue;

    try {
      var modelResult = callAhlimediaModel_(prompt, payload, model, cfg);
      var parsed = parseJsonLoose_(modelResult.text) || fallbackJudge_(modelResult.text);
      var normalized = normalizeJudgeResult_(parsed);

      normalized.status = 'success';
      normalized.error_note = '';
      normalized.evaluator_index = i + 1;
      normalized.evaluator_model = model;
      normalized.generationConfig = cfg;
      normalized.usage = modelResult.usage;
      normalized.latency_ms = modelResult.latency_ms;
      normalized.rawText = modelResult.text.substring(0, 2500);

      results.push(normalized);
    } catch (err) {
      results.push({
        status: 'failed',
        error_note: friendlyModelError_(model, payload.mimeType, err),
        evaluator_index: i + 1,
        evaluator_model: model,
        generationConfig: cfg,
        usage: emptyUsage_(),
        latency_ms: 0,
        scores: {},
        final_score: null,
        verdict: 'Gagal',
        summary: '',
        strengths: [],
        weaknesses: [],
        revision_suggestions: [],
        risk_notes: [friendlyModelError_(model, payload.mimeType, err)]
      });
    }
  }

  if (!results.length) {
    throw new Error('Tidak ada evaluator valid yang bisa dijalankan.');
  }

  var aggregate = aggregateJudgeResults_(results);

  return {
    ok: true,
    provider: 'Ahlimedia',
    evaluationType: 'llm_as_judges',
    generatorModel: String(payload.generatorModel || ''),
    evaluatedFile: String(payload.fileName || ''),
    evaluatorCount: results.length,
    evaluation: {
      aggregate: aggregate,
      evaluators: results
    }
  };
}

function buildJudgePrompt_(payload, evaluator, index) {
  var fileName = String(payload.fileName || 'file upload').trim();
  var analysisMode = String(payload.analysisMode || '').trim();
  var targetType = String(payload.targetType || '').trim();
  var extraInstruction = String(payload.extraInstruction || '').trim();
  var generatorModel = String(payload.generatorModel || '').trim();

  var textContent = String(payload.textContent || '').trim();
  if (textContent.length > MAX_JUDGE_TEXT_CHARS) {
    textContent = textContent.substring(0, MAX_JUDGE_TEXT_CHARS) + '\n\n[Teks sumber dipotong karena terlalu panjang.]';
  }

  var generatedReport = String(payload.generatedReportText || '').trim();
  if (!generatedReport && payload.generatedReport) {
    generatedReport = JSON.stringify(payload.generatedReport);
  }

  if (generatedReport.length > 45000) {
    generatedReport = generatedReport.substring(0, 45000) + '\n\n[Laporan dipotong karena terlalu panjang.]';
  }

  return [
    'Anda adalah evaluator kualitas hasil AI.',
    'Tugas Anda adalah menilai hasil keluaran model AI berdasarkan instruksi pengguna, input sumber, dan output generator.',
    'Anda tidak boleh membuat ulang jawaban. Anda hanya menilai kualitas output.',
    '',
    'IDENTITAS EVALUASI',
    'Evaluator ke: ' + index,
    'Nama file: ' + fileName,
    'Model generator: ' + generatorModel,
    'Mode tugas: ' + analysisMode,
    'Fokus konten: ' + targetType,
    '',
    'INSTRUKSI PENGGUNA',
    extraInstruction || 'Tidak ada instruksi tambahan.',
    '',
    'INPUT SUMBER',
    textContent || '[Tidak ada teks sumber. Jika file berupa gambar, gunakan lampiran gambar jika tersedia.]',
    '',
    'OUTPUT MODEL GENERATOR YANG DINILAI',
    generatedReport || '[Laporan kosong.]',
    '',
    'RUBRIK PENILAIAN',
    'Berikan skor 0 sampai 100 untuk setiap metrik.',
    '1. relevansi: kesesuaian output dengan instruksi pengguna.',
    '2. akurasi: ketepatan isi output terhadap input sumber.',
    '3. kelengkapan: kecukupan poin penting yang diambil dari sumber.',
    '4. groundedness: seberapa kuat output didukung oleh input sumber.',
    '5. format: kepatuhan struktur dan format.',
    '6. kejelasan: bahasa jelas, runtut, dan mudah dipahami.',
    '7. anti_hallucination: semakin tinggi berarti semakin minim klaim tanpa dukungan sumber.',
    '',
    'ATURAN',
    '1. Nilai berdasarkan bukti dari input sumber.',
    '2. Jika ada klaim yang tidak ditemukan pada sumber, turunkan skor akurasi, groundedness, dan anti_hallucination.',
    '3. Kembalikan JSON valid saja. Jangan gunakan markdown.',
    '',
    'STRUKTUR JSON WAJIB',
    '{',
    '  "summary": "ringkasan hasil evaluasi satu paragraf",',
    '  "scores": {',
    '    "relevansi": 0,',
    '    "akurasi": 0,',
    '    "kelengkapan": 0,',
    '    "groundedness": 0,',
    '    "format": 0,',
    '    "kejelasan": 0,',
    '    "anti_hallucination": 0',
    '  },',
    '  "final_score": 0,',
    '  "verdict": "Sangat layak / Layak / Perlu revisi ringan / Perlu revisi besar / Tidak layak",',
    '  "strengths": ["kelebihan"],',
    '  "weaknesses": ["kekurangan"],',
    '  "revision_suggestions": ["saran revisi"],',
    '  "risk_notes": ["catatan risiko"]',
    '}'
  ].join('\n');
}

function callAhlimediaModel_(prompt, payload, model, cfg) {
  var apiKey = getApiKey_();
  if (!apiKey) throw new Error('OPENROUTER_API_KEY belum diisi di Script Properties.');

  model = String(model || OPENROUTER_DEFAULT_MODEL).trim();
  cfg = cfg || getGenerationConfig_(payload || {});

  var mimeType = String(payload && payload.mimeType ? payload.mimeType : '').trim();
  var base64 = cleanBase64_(payload && payload.base64 ? payload.base64 : '');

  var content;

  if (base64 && mimeType.indexOf('image/') === 0) {
    content = [
      { type: 'text', text: prompt },
      { type: 'image_url', image_url: { url: 'data:' + mimeType + ';base64,' + base64 } }
    ];
  } else {
    content = prompt;
  }

  var body = {
    model: model,
    messages: [{ role: 'user', content: content }]
  };

  if (cfg.temperature !== null && cfg.temperature !== undefined) body.temperature = cfg.temperature;
  if (cfg.top_p !== null && cfg.top_p !== undefined && cfg.top_p > 0) body.top_p = cfg.top_p;
  if (cfg.top_k !== null && cfg.top_k !== undefined && cfg.top_k > 0) body.top_k = cfg.top_k;
  if (cfg.max_tokens !== null && cfg.max_tokens !== undefined && cfg.max_tokens > 0) body.max_tokens = cfg.max_tokens;

  var started = new Date().getTime();

  var response = UrlFetchApp.fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'post',
    contentType: 'application/json',
    headers: {
      Authorization: 'Bearer ' + apiKey,
      'HTTP-Referer': OPENROUTER_REFERER,
      'X-Title': OPENROUTER_TITLE
    },
    payload: JSON.stringify(body),
    muteHttpExceptions: true
  });

  var latency = new Date().getTime() - started;
  var status = response.getResponseCode();
  var text = response.getContentText();

  if (status < 200 || status >= 300) {
    throw new Error('Server model error ' + status + ': ' + text.substring(0, 1200));
  }

  var json = JSON.parse(text);

  return {
    text: extractChatText_(json),
    usage: normalizeUsage_(json.usage || {}),
    latency_ms: latency
  };
}

function extractChatText_(json) {
  var choices = json && json.choices ? json.choices : [];
  if (!choices.length) return '';

  var msg = choices[0].message || {};
  var content = msg.content;

  if (typeof content === 'string') return content.trim();

  if (Array.isArray(content)) {
    var out = [];
    for (var i = 0; i < content.length; i++) {
      if (typeof content[i] === 'string') out.push(content[i]);
      else if (content[i] && content[i].text) out.push(content[i].text);
    }
    return out.join('\n').trim();
  }

  return '';
}

function normalizeUsage_(usage) {
  usage = usage || {};

  return {
    input_tokens: Number(usage.prompt_tokens || usage.input_tokens || 0),
    output_tokens: Number(usage.completion_tokens || usage.output_tokens || 0),
    total_tokens: Number(usage.total_tokens || 0),
    cost: usage.cost !== undefined ? Number(usage.cost) : null
  };
}

function emptyUsage_() {
  return {
    input_tokens: 0,
    output_tokens: 0,
    total_tokens: 0,
    cost: null
  };
}

function friendlyModelError_(model, mimeType, err) {
  var raw = String(err && err.message ? err.message : err || '');
  var type = detectInputType_(mimeType);

  if (raw.indexOf('No endpoints found that support image input') !== -1 || raw.toLowerCase().indexOf('image input') !== -1) {
    return 'Model ' + (model || 'yang dipilih') + ' tidak menerima analisis gambar.';
  }

  if (raw.toLowerCase().indexOf('video') !== -1) {
    return 'Model ' + (model || 'yang dipilih') + ' tidak menerima analisis video.';
  }

  if (raw.toLowerCase().indexOf('unsupported') !== -1) {
    return 'Model ' + (model || 'yang dipilih') + ' tidak menerima analisis ' + type + '.';
  }

  return 'Model ' + (model || 'yang dipilih') + ' gagal dipanggil. Coba model lain.';
}

function detectInputType_(mimeType) {
  mimeType = String(mimeType || '').toLowerCase();
  if (mimeType.indexOf('image/') === 0) return 'gambar';
  if (mimeType.indexOf('video/') === 0) return 'video';
  if (mimeType.indexOf('text/') === 0) return 'teks';
  if (mimeType.indexOf('pdf') !== -1) return 'PDF';
  if (mimeType.indexOf('spreadsheet') !== -1 || mimeType.indexOf('excel') !== -1) return 'tabel';
  return 'file';
}

function getApiKey_() {
  return PropertiesService.getScriptProperties().getProperty('OPENROUTER_API_KEY') || OPENROUTER_API_KEY;
}

function getGenerationConfig_(payload) {
  payload = payload || {};
  var cfg = payload.aiConfig || payload.generationConfig || {};
  var props = PropertiesService.getScriptProperties();

  return {
    temperature: getNumberSetting_(firstValue_(cfg.temperature, payload.temperature, props.getProperty('DEFAULT_TEMPERATURE'), 0.2), 0.2, 0, 2),
    top_p: getNumberSetting_(firstValue_(cfg.top_p, cfg.topP, payload.top_p, payload.topP, props.getProperty('DEFAULT_TOP_P'), 0.95), 0.95, 0, 1),
    top_k: Math.round(getNumberSetting_(firstValue_(cfg.top_k, cfg.topK, payload.top_k, payload.topK, props.getProperty('DEFAULT_TOP_K'), 0), 0, 0, 200)),
    max_tokens: Math.round(getNumberSetting_(firstValue_(cfg.max_tokens, cfg.maxTokens, payload.max_tokens, payload.maxTokens, props.getProperty('DEFAULT_MAX_TOKENS'), 8192), 8192, 0, 12000))
  };
}

function getModelFromPayload_(payload) {
  payload = payload || {};
  var cfg = payload.aiConfig || {};
  return String(firstValue_(payload.openrouterModel, payload.model, cfg.model, OPENROUTER_DEFAULT_MODEL)).trim();
}

function mergePayload_(body) {
  body = body || {};
  var payload = body.payload || {};
  var merged = {};

  copyProps_(merged, payload);
  copyProps_(merged, body);

  if (payload.aiConfig || body.aiConfig) merged.aiConfig = payload.aiConfig || body.aiConfig;

  return merged;
}

function copyProps_(target, source) {
  source = source || {};

  Object.keys(source).forEach(function (k) {
    if (k === 'payload' || k === 'action' || k === 'jobId') return;
    if (source[k] !== undefined && source[k] !== null && source[k] !== '') target[k] = source[k];
  });
}

function parseJsonLoose_(text) {
  text = String(text || '').trim();
  if (!text) return null;

  try { return JSON.parse(text); } catch (err) {}

  var match = text.match(/\{[\s\S]*\}/);
  if (match) {
    try { return JSON.parse(match[0]); } catch (err2) {}
  }

  return null;
}

function normalizeJudgeResult_(obj) {
  obj = obj || {};
  var scores = obj.scores || {};

  var s = {
    relevansi: score_(scores.relevansi),
    akurasi: score_(scores.akurasi),
    kelengkapan: score_(scores.kelengkapan),
    groundedness: score_(scores.groundedness),
    format: score_(scores.format),
    kejelasan: score_(scores.kejelasan),
    anti_hallucination: score_(scores.anti_hallucination)
  };

  var finalScore = obj.final_score;
  if (finalScore === null || finalScore === undefined || finalScore === '') {
    finalScore = s.relevansi * 0.15 + s.akurasi * 0.20 + s.kelengkapan * 0.15 + s.groundedness * 0.20 + s.format * 0.10 + s.kejelasan * 0.10 + s.anti_hallucination * 0.10;
  }

  finalScore = score_(finalScore);

  return {
    summary: asText_(obj.summary, ''),
    scores: s,
    final_score: finalScore,
    verdict: asText_(obj.verdict, verdictFromScore_(finalScore)),
    strengths: asArray_(obj.strengths),
    weaknesses: asArray_(obj.weaknesses),
    revision_suggestions: asArray_(obj.revision_suggestions),
    risk_notes: asArray_(obj.risk_notes)
  };
}

function aggregateJudgeResults_(items) {
  var success = (items || []).filter(function (x) { return x && x.status === 'success'; });
  var metrics = ['relevansi', 'akurasi', 'kelengkapan', 'groundedness', 'format', 'kejelasan', 'anti_hallucination'];

  var avgScores = {};
  for (var m = 0; m < metrics.length; m++) {
    var key = metrics[m];
    var total = 0;

    for (var i = 0; i < success.length; i++) total += Number(success[i].scores[key] || 0);

    avgScores[key] = success.length ? round1_(total / success.length) : 0;
  }

  var totalFinal = 0;
  for (var j = 0; j < success.length; j++) totalFinal += Number(success[j].final_score || 0);

  var finalAverage = success.length ? round1_(totalFinal / success.length) : 0;

  var usageSummary = aggregateUsage_(success);

  return {
    final_score: finalAverage,
    verdict: success.length ? verdictFromScore_(finalAverage) : 'Gagal',
    average_scores: avgScores,
    usage_summary: usageSummary,
    consensus_summary: buildConsensusSummary_(finalAverage, avgScores, success.length),
    main_weaknesses: uniqueShort_(concatField_(success, 'weaknesses'), 8),
    main_revision_suggestions: uniqueShort_(concatField_(success, 'revision_suggestions'), 8),
    risk_notes: uniqueShort_(concatField_(items, 'risk_notes'), 8)
  };
}

function aggregateUsage_(items) {
  var totalInput = 0;
  var totalOutput = 0;
  var totalTokens = 0;
  var totalCost = 0;
  var costCount = 0;
  var totalLatency = 0;

  for (var i = 0; i < items.length; i++) {
    var u = items[i].usage || {};
    totalInput += Number(u.input_tokens || 0);
    totalOutput += Number(u.output_tokens || 0);
    totalTokens += Number(u.total_tokens || 0);
    totalLatency += Number(items[i].latency_ms || 0);

    if (u.cost !== null && u.cost !== undefined && !isNaN(Number(u.cost))) {
      totalCost += Number(u.cost);
      costCount++;
    }
  }

  return {
    total_input_tokens: totalInput,
    total_output_tokens: totalOutput,
    total_tokens: totalTokens,
    total_cost: costCount ? totalCost : null,
    average_latency_ms: items.length ? round1_(totalLatency / items.length) : 0
  };
}

function buildConsensusSummary_(finalScore, scores, count) {
  if (!count) return 'Tidak ada evaluator yang berhasil memberikan penilaian.';

  var weak = [];
  Object.keys(scores || {}).forEach(function (k) {
    if (Number(scores[k]) < 75) weak.push(k);
  });

  var text = 'Rata-rata skor evaluator adalah ' + finalScore + '/100. ';
  text += 'Status evaluasi: ' + verdictFromScore_(finalScore) + '. ';

  if (weak.length) text += 'Aspek yang perlu diperhatikan: ' + weak.join(', ') + '.';
  else text += 'Mayoritas aspek berada pada kategori baik.';

  return text;
}

function concatField_(items, field) {
  var out = [];
  items = items || [];

  for (var i = 0; i < items.length; i++) out = out.concat(items[i][field] || []);

  return out;
}

function fallbackJudge_(text) {
  return {
    summary: String(text || '').substring(0, 1200),
    scores: {
      relevansi: 70,
      akurasi: 70,
      kelengkapan: 70,
      groundedness: 70,
      format: 70,
      kejelasan: 70,
      anti_hallucination: 70
    },
    final_score: 70,
    verdict: 'Perlu revisi ringan',
    strengths: [],
    weaknesses: ['Output evaluator tidak berbentuk JSON penuh.'],
    revision_suggestions: ['Ulangi evaluasi dengan model evaluator lain.'],
    risk_notes: ['Hasil penilaian perlu dicek manual.']
  };
}

function fallbackReport_(text) {
  return {
    report_title: 'Laporan Analisis File',
    executive_summary: String(text || '').substring(0, 1500),
    file_resume: String(text || '').substring(0, 5000),
    key_points: [],
    content_structure: [],
    important_terms: [],
    findings: [],
    recommendations: ['Ulangi analisis dengan file yang lebih jelas atau instruksi yang lebih spesifik.'],
    content_ideas: [],
    data_notes: [],
    limitations: ['Output AI tidak berbentuk JSON penuh, sehingga sistem memakai format cadangan.'],
    conclusion: 'Laporan berhasil dibuat, tetapi perlu dicek ulang secara manual.'
  };
}

function normalizeReport_(report) {
  report = report || {};
  return {
    report_title: asText_(report.report_title, 'Laporan Analisis File'),
    executive_summary: asText_(report.executive_summary, ''),
    file_resume: asText_(report.file_resume || report.full_resume, ''),
    key_points: asArray_(report.key_points),
    content_structure: asArray_(report.content_structure),
    important_terms: asArray_(report.important_terms),
    findings: asArray_(report.findings),
    recommendations: asArray_(report.recommendations),
    content_ideas: asArray_(report.content_ideas),
    data_notes: asArray_(report.data_notes),
    limitations: asArray_(report.limitations),
    conclusion: asText_(report.conclusion, '')
  };
}

function compactReport_(report) {
  report = normalizeReport_(report || {});
  report.file_resume = report.file_resume.substring(0, 5000);
  report.key_points = report.key_points.slice(0, 10);
  report.findings = report.findings.slice(0, 8);
  report.recommendations = report.recommendations.slice(0, 10);
  return report;
}

function compactEvaluation_(evaluation) {
  evaluation = evaluation || {};
  if (evaluation.evaluators && Array.isArray(evaluation.evaluators)) {
    evaluation.evaluators = evaluation.evaluators.slice(0, 4).map(function (x) {
      x.rawText = '';
      return x;
    });
  }
  return evaluation;
}

function startSavePdfJob_(body) {
  body = body || {};
  var jobId = String(body.jobId || Utilities.getUuid()).trim();

  putJob_(jobId, { ok: true, status: 'running', jobId: jobId, started_at: new Date().toISOString() });

  try {
    var result = savePdfToDrive_(body.payload || body);
    result.ok = true;
    result.status = 'done';
    result.jobId = jobId;
    putJob_(jobId, result);
    return { ok: true, status: 'submitted', jobId: jobId };
  } catch (err) {
    var errorResult = errorObject_(err);
    errorResult.ok = true;
    errorResult.status = 'error';
    errorResult.jobId = jobId;
    putJob_(jobId, errorResult);
    return errorResult;
  }
}

function savePdfToDrive_(payload) {
  payload = payload || {};
  var raw = String(payload.pdfBase64 || payload.base64 || '').trim();
  if (!raw) throw new Error('Data PDF kosong.');

  var comma = raw.indexOf(',');
  if (raw.indexOf('base64') !== -1 && comma !== -1) raw = raw.substring(comma + 1);

  var fileName = sanitizeFileName_(payload.fileName || 'laporan-ai.pdf');
  if (!/\.pdf$/i.test(fileName)) fileName += '.pdf';

  var folder = getReportFolder_();
  var blob = Utilities.newBlob(Utilities.base64Decode(raw), 'application/pdf', fileName);
  var file = folder.createFile(blob);
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);

  return {
    ok: true,
    fileName: file.getName(),
    fileId: file.getId(),
    driveUrl: file.getUrl(),
    folderUrl: folder.getUrl(),
    folderName: folder.getName()
  };
}

function getReportFolder_() {
  var root = getOrCreateFolder_(DriveApp.getRootFolder(), DRIVE_ROOT_FOLDER);
  var reportRoot = getOrCreateFolder_(root, DRIVE_REPORT_FOLDER);
  var date = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  return getOrCreateFolder_(reportRoot, date);
}

function getOrCreateFolder_(parent, name) {
  var folders = parent.getFoldersByName(name);
  if (folders.hasNext()) return folders.next();
  return parent.createFolder(name);
}

function sanitizeFileName_(name) {
  return String(name || 'file')
    .replace(/[\\\/:*?"<>|#%{}~&]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .substring(0, 120) || 'file';
}

function asText_(value, fallback) {
  if (value === null || value === undefined) return fallback || '';
  if (typeof value === 'string') return value.trim();
  return String(value).trim();
}

function asArray_(value) {
  if (Array.isArray(value)) return value;
  if (value === null || value === undefined || value === '') return [];
  return [String(value)];
}

function firstValue_() {
  for (var i = 0; i < arguments.length; i++) {
    if (arguments[i] !== null && arguments[i] !== undefined && arguments[i] !== '') return arguments[i];
  }
  return '';
}

function getNumberSetting_(value, fallback, min, max) {
  var n = Number(value);
  if (isNaN(n)) n = Number(fallback);
  if (isNaN(n)) n = 0;
  if (min !== null && min !== undefined && n < min) n = min;
  if (max !== null && max !== undefined && n > max) n = max;
  return n;
}

function cleanBase64_(value) {
  value = String(value || '').trim();
  var comma = value.indexOf(',');
  if (value.indexOf('base64') !== -1 && comma !== -1) return value.substring(comma + 1);
  return value;
}

function score_(value) {
  var n = Number(value);
  if (isNaN(n)) n = 0;
  if (n < 0) n = 0;
  if (n > 100) n = 100;
  return round1_(n);
}

function round1_(n) {
  return Math.round(Number(n || 0) * 10) / 10;
}

function verdictFromScore_(score) {
  score = Number(score || 0);
  if (score >= 90) return 'Sangat layak';
  if (score >= 80) return 'Layak';
  if (score >= 70) return 'Perlu revisi ringan';
  if (score >= 60) return 'Perlu revisi besar';
  return 'Tidak layak';
}

function uniqueShort_(arr, max) {
  var seen = {};
  var out = [];
  arr = asArray_(arr);

  for (var i = 0; i < arr.length; i++) {
    var t = String(arr[i] || '').trim();
    if (!t) continue;

    var key = t.toLowerCase();
    if (seen[key]) continue;

    seen[key] = true;
    out.push(t);

    if (out.length >= max) break;
  }

  return out;
}
