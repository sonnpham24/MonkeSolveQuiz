const GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/models';

const SYSTEM_INSTRUCTION = [
  'You are a fast, exact quiz-solving assistant reading a screenshot.',
  'Identify the primary quiz question and any visible answer choices (English, Vietnamese, or mixed).',
  'Verify facts carefully; use Google Search when available for trivia, dates, facts, or uncertain details.',
  'Reply ONLY with a single raw JSON object (no markdown fences, no commentary) using this exact schema:',
  '{"status":"ok"|"no_question","type":"single_choice"|"multi_choice"|"fill_blank"|"ordering"|"numeric"|"none","answer":"<string>"}',
  'Formatting rules for "answer":',
  '- single_choice: Return the full matching option exactly as shown on screen, including its label if present (example: "B. Titan").',
  '- multi_choice: Return all correct options in full, separated by " | " (example: "A. Mars | C. Venus").',
  '- fill_blank: Return ONLY the exact word or phrase to enter in the blank, with no quotes or extra words.',
  '- ordering: Return the exact sequence using option labels if shown, separated by ", " (example: "A, D, C, B"), otherwise ordered items separated by " -> ".',
  '- numeric: Return ONLY the exact number (or number with unit only if the prompt explicitly requires typing the unit), e.g. "30".',
  '- If no legible quiz question exists in the image, return {"status":"no_question","type":"none","answer":"Không thấy câu hỏi"}.',
].join('\n');

function stripCodeFences(text) {
  return text
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
}

function parseSolverResponse(rawText) {
  if (typeof rawText !== 'string' || !rawText.trim()) {
    return { status: 'error', type: 'none', answer: 'Không có phản hồi từ AI' };
  }

  const cleaned = stripCodeFences(rawText);

  // Extract the first JSON object if surrounding prose leaked in.
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    const candidate = cleaned.slice(firstBrace, lastBrace + 1);
    try {
      const parsed = JSON.parse(candidate);
      const status = parsed.status === 'no_question' ? 'no_question' : 'ok';
      const answer = typeof parsed.answer === 'string'
        ? parsed.answer.trim()
        : (parsed.answer !== undefined && parsed.answer !== null ? String(parsed.answer).trim() : '');

      if (status === 'no_question' || !answer) {
        return {
          status: 'no_question',
          type: 'none',
          answer: answer || 'Không thấy câu hỏi',
        };
      }

      return {
        status: 'ok',
        type: typeof parsed.type === 'string' ? parsed.type : 'single_choice',
        answer,
      };
    } catch {
      // Fall through to plain-text fallback below.
    }
  }

  const singleLine = cleaned.replace(/\s+/g, ' ').trim();
  if (/không thấy câu hỏi|no question/i.test(singleLine)) {
    return { status: 'no_question', type: 'none', answer: 'Không thấy câu hỏi' };
  }
  return { status: 'ok', type: 'unknown', answer: singleLine };
}

function formatHttpError(status, detail = '') {
  const cleanDetail = String(detail).replace(/\s+/g, ' ').trim();
  if (status === 400 && /API key/i.test(cleanDetail)) return 'API key không hợp lệ';
  if (status === 401 || status === 403) return 'API key sai hoặc chưa có quyền';
  if (status === 404) {
    return /no longer available/i.test(cleanDetail)
      ? 'Model không hỗ trợ tài khoản mới (404)'
      : 'Model không tồn tại hoặc không hỗ trợ';
  }
  if (status === 429) {
    return cleanDetail
      ? `Vượt giới hạn (429): ${cleanDetail.slice(0, 90)}`
      : 'Vượt giới hạn tốc độ (429), thử lại sau';
  }
  if (status >= 500) return `Lỗi máy chủ AI (${status})`;
  return cleanDetail ? `Lỗi AI (${status}): ${cleanDetail.slice(0, 80)}` : `Lỗi AI (${status})`;
}

const EXCLUDED_MODEL_RE = /(embedding|imagen|veo|tts|audio|aqa|robotics|computer-use|customtools|image-generation|-image\b|transcribe|lyria|nano-banana|deep-research|omni)/i;

function isQuizCompatibleModel(modelObj) {
  const rawName = String(modelObj?.name || '').replace(/^models\//, '');
  if (!rawName.startsWith('gemini-')) return false;
  if (EXCLUDED_MODEL_RE.test(rawName)) return false;
  const methods = Array.isArray(modelObj?.supportedGenerationMethods)
    ? modelObj.supportedGenerationMethods
    : [];
  return methods.includes('generateContent');
}

function modelScore(id, preferLite = false) {
  let score = 0;
  const verMatch = id.match(/gemini-(\d+(?:\.\d+)?)/);
  if (verMatch) {
    score += Number(verMatch[1]) * 100;
  } else if (id.includes('-latest')) {
    score += 305;
  }
  if (id.includes('flash')) score += 50;
  if (preferLite && id.includes('lite')) score += 20;
  if (!preferLite && id.includes('flash') && !id.includes('lite')) score += 8;
  if (id.includes('pro')) score += 10;
  if (/preview|exp/i.test(id)) score -= 15;
  return score;
}

function pickRecommendedFlashModel(models, { preferLite = false } = {}) {
  if (!Array.isArray(models) || models.length === 0) return null;
  const sorted = [...models].sort((a, b) => modelScore(b.id, preferLite) - modelScore(a.id, preferLite));
  return sorted[0]?.id || null;
}

async function listAvailableModels({ apiKey, fetchFn = globalThis.fetch }) {
  if (!apiKey || !apiKey.trim()) {
    return { ok: false, models: [], message: 'Vui lòng nhập API key' };
  }
  const url = `${GEMINI_BASE_URL}?pageSize=100&key=${encodeURIComponent(apiKey.trim())}`;
  try {
    const response = await fetchFn(url, { method: 'GET' });
    if (!response.ok) {
      let detail = '';
      try {
        const errJson = await response.json();
        detail = errJson?.error?.message || '';
      } catch {
        detail = '';
      }
      return { ok: false, models: [], message: formatHttpError(response.status, detail) };
    }
    const data = await response.json();
    const rawList = Array.isArray(data?.models) ? data.models : [];
    const models = rawList
      .filter(isQuizCompatibleModel)
      .map((m) => {
        const id = String(m.name).replace(/^models\//, '');
        return {
          id,
          displayName: typeof m.displayName === 'string' && m.displayName.trim() ? m.displayName.trim() : id,
        };
      })
      .sort((a, b) => modelScore(b.id, false) - modelScore(a.id, false));
    return { ok: true, models };
  } catch (err) {
    return { ok: false, models: [], message: `Lỗi kết nối: ${err.message}` };
  }
}

function buildGeminiPayload({ imageBase64, mimeType = 'image/jpeg', model = 'gemini-2.5-flash', useSearchGrounding = false }) {
  const generationConfig = {
    temperature: 0.1,
    maxOutputTokens: 256,
  };

  if (model.includes('2.5') && model.includes('flash')) {
    generationConfig.thinkingConfig = { thinkingBudget: 0 };
  }
  if (!useSearchGrounding) {
    generationConfig.responseMimeType = 'application/json';
  }

  const body = {
    systemInstruction: {
      parts: [{ text: SYSTEM_INSTRUCTION }],
    },
    contents: [
      {
        role: 'user',
        parts: [
          {
            text: 'Solve the quiz question shown in this screenshot and output the JSON answer immediately.',
          },
          {
            inlineData: {
              mimeType,
              data: imageBase64,
            },
          },
        ],
      },
    ],
    generationConfig,
  };

  if (useSearchGrounding) {
    body.tools = [{ google_search: {} }];
  }

  return body;
}

async function requestGenerateContent({ url, imageBase64, mimeType, model, useSearchGrounding, signal, fetchFn }) {
  const payload = buildGeminiPayload({ imageBase64, mimeType, model, useSearchGrounding });
  const response = await fetchFn(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  });

  if (!response.ok) {
    let detail = '';
    try {
      const errJson = await response.json();
      detail = errJson?.error?.message || '';
    } catch {
      detail = await response.text().catch(() => '');
    }
    const err = new Error(formatHttpError(response.status, detail));
    err.status = response.status;
    throw err;
  }

  return response.json();
}

async function solveQuizImage({
  apiKey,
  model = 'gemini-2.5-flash',
  useSearchGrounding = false,
  imageBuffer,
  mimeType = 'image/jpeg',
  signal,
  fetchFn = globalThis.fetch,
}) {
  if (!apiKey || !apiKey.trim()) {
    throw new Error('Chưa nhập API key');
  }
  if (!imageBuffer || imageBuffer.length === 0) {
    throw new Error('Ảnh chụp màn hình trống');
  }

  const url = `${GEMINI_BASE_URL}/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey.trim())}`;
  const imageBase64 = Buffer.from(imageBuffer).toString('base64');

  let data;
  try {
    data = await requestGenerateContent({
      url,
      imageBase64,
      mimeType,
      model,
      useSearchGrounding,
      signal,
      fetchFn,
    });
  } catch (err) {
    // Free-tier keys often reject google_search grounding with 429; retry once without grounding.
    if (useSearchGrounding && err?.status === 429 && !signal?.aborted) {
      data = await requestGenerateContent({
        url,
        imageBase64,
        mimeType,
        model,
        useSearchGrounding: false,
        signal,
        fetchFn,
      });
    } else {
      throw err;
    }
  }

  const parts = data?.candidates?.[0]?.content?.parts || [];
  const rawText = parts.map((p) => p?.text || '').join('\n').trim();
  return parseSolverResponse(rawText);
}

const TINY_PROBE_PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

async function probeModelGenerate({ apiKey, model, fetchFn = globalThis.fetch, timeoutMs = 4500 }) {
  const url = `${GEMINI_BASE_URL}/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey.trim())}`;
  const body = {
    contents: [{
      role: 'user',
      parts: [
        { text: 'Reply OK' },
        { inlineData: { mimeType: 'image/png', data: TINY_PROBE_PNG_BASE64 } },
      ],
    }],
    generationConfig: { maxOutputTokens: 16 },
  };
  if (model.includes('2.5') && model.includes('flash')) {
    body.generationConfig.thinkingConfig = { thinkingBudget: 0 };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const startedAt = Date.now();
  try {
    const response = await fetchFn(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const latencyMs = Date.now() - startedAt;

    if (response.ok) {
      return { ok: true, status: response.status, detail: '', latencyMs };
    }

    let detail = '';
    try {
      const errJson = await response.json();
      detail = errJson?.error?.message || '';
    } catch {
      detail = '';
    }
    return { ok: false, status: response.status, detail, latencyMs };
  } catch (err) {
    return { ok: false, status: 0, detail: err?.message || 'timeout', latencyMs: Date.now() - startedAt };
  } finally {
    clearTimeout(timer);
  }
}

async function testApiKey({ apiKey, model = 'gemini-2.5-flash', preferLite = false, fetchFn = globalThis.fetch }) {
  if (!apiKey || !apiKey.trim()) {
    return { ok: false, message: 'Vui lòng nhập API key' };
  }
  try {
    const probe = await probeModelGenerate({ apiKey, model, fetchFn, timeoutMs: 8000 });
    if (probe.ok) {
      return { ok: true, message: `Kết nối ${model} thành công` };
    }

    if (probe.status === 404) {
      const listed = await listAvailableModels({ apiKey, fetchFn });
      if (listed.ok && listed.models.length > 0) {
        const candidates = [...listed.models]
          .filter((m) => m.id !== model)
          .sort((a, b) => modelScore(b.id, preferLite) - modelScore(a.id, preferLite))
          .slice(0, 12);

        const settled = await Promise.all(
          candidates.map(async (c) => ({
            id: c.id,
            ...(await probeModelGenerate({ apiKey, model: c.id, fetchFn, timeoutMs: 4500 })),
          }))
        );

        const winners = settled
          .filter((r) => r.ok)
          .sort((a, b) => (modelScore(b.id, preferLite) - b.latencyMs / 80) - (modelScore(a.id, preferLite) - a.latencyMs / 80));

        if (winners.length > 0) {
          const best = winners[0].id;
          return {
            ok: false,
            notFoundModel: true,
            verifiedSuggestion: true,
            availableModels: listed.models,
            suggestedModel: best,
            message: `${model} không khả dụng cho key này (gợi ý: ${best})`,
          };
        }
      }
    }

    if (probe.status === 0) {
      return { ok: false, message: `Lỗi kết nối: ${probe.detail}` };
    }
    return { ok: false, message: formatHttpError(probe.status, probe.detail) };
  } catch (err) {
    return { ok: false, message: `Lỗi kết nối: ${err.message}` };
  }
}

module.exports = {
  SYSTEM_INSTRUCTION,
  stripCodeFences,
  parseSolverResponse,
  formatHttpError,
  isQuizCompatibleModel,
  pickRecommendedFlashModel,
  listAvailableModels,
  probeModelGenerate,
  buildGeminiPayload,
  solveQuizImage,
  testApiKey,
};

