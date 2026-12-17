const test = require('node:test');
const assert = require('node:assert/strict');

const {
  parseSolverResponse,
  buildGeminiPayload,
  solveQuizImage,
  testApiKey,
  listAvailableModels,
  formatHttpError,
} = require('../src/main/geminiSolver');

test('parseSolverResponse handles all 5 question types accurately', () => {
  const single = parseSolverResponse('{"status":"ok","type":"single_choice","answer":"B. Titan"}');
  assert.deepEqual(single, { status: 'ok', type: 'single_choice', answer: 'B. Titan' });

  const multi = parseSolverResponse('```json\n{"status":"ok","type":"multi_choice","answer":"A. Oxygen | C. Nitrogen"}\n```');
  assert.deepEqual(multi, { status: 'ok', type: 'multi_choice', answer: 'A. Oxygen | C. Nitrogen' });

  const fill = parseSolverResponse('{"status":"ok","type":"fill_blank","answer":"Photosynthesis"}');
  assert.deepEqual(fill, { status: 'ok', type: 'fill_blank', answer: 'Photosynthesis' });

  const ordering = parseSolverResponse('Here is the JSON: {"status":"ok","type":"ordering","answer":"A, D, C, B"}');
  assert.deepEqual(ordering, { status: 'ok', type: 'ordering', answer: 'A, D, C, B' });

  const numeric = parseSolverResponse('{"status":"ok","type":"numeric","answer":30}');
  assert.deepEqual(numeric, { status: 'ok', type: 'numeric', answer: '30' });
});

test('parseSolverResponse handles no_question and plain text fallback', () => {
  const none = parseSolverResponse('{"status":"no_question","type":"none","answer":"Không thấy câu hỏi"}');
  assert.equal(none.status, 'no_question');
  assert.equal(none.answer, 'Không thấy câu hỏi');

  const plain = parseSolverResponse('C. Hà Nội');
  assert.equal(plain.status, 'ok');
  assert.equal(plain.answer, 'C. Hà Nội');

  const empty = parseSolverResponse('   ');
  assert.equal(empty.status, 'error');
});

test('buildGeminiPayload configures search grounding and flash thinking budget cleanly', () => {
  const defaultPayload = buildGeminiPayload({
    imageBase64: 'abc',
    model: 'gemini-2.5-flash',
  });
  assert.equal(defaultPayload.tools, undefined);
  assert.equal(defaultPayload.generationConfig.responseMimeType, 'application/json');
  assert.deepEqual(defaultPayload.generationConfig.thinkingConfig, { thinkingBudget: 0 });

  const withSearch = buildGeminiPayload({
    imageBase64: 'abc',
    model: 'gemini-2.5-flash',
    useSearchGrounding: true,
  });
  assert.deepEqual(withSearch.tools, [{ google_search: {} }]);
  assert.equal(withSearch.generationConfig.responseMimeType, undefined);
  assert.deepEqual(withSearch.generationConfig.thinkingConfig, { thinkingBudget: 0 });

  const withoutSearchPro = buildGeminiPayload({
    imageBase64: 'abc',
    model: 'gemini-2.5-pro',
    useSearchGrounding: false,
  });
  assert.equal(withoutSearchPro.tools, undefined);
  assert.equal(withoutSearchPro.generationConfig.responseMimeType, 'application/json');
  assert.equal(withoutSearchPro.generationConfig.thinkingConfig, undefined);

  const gemini3Flash = buildGeminiPayload({
    imageBase64: 'abc',
    model: 'gemini-3-flash',
    useSearchGrounding: false,
  });
  assert.equal(gemini3Flash.generationConfig.thinkingConfig, undefined);
});

test('solveQuizImage sends request and parses mocked Gemini response', async () => {
  let capturedUrl = '';
  const mockFetch = async (url) => {
    capturedUrl = url;
    return {
      ok: true,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [{ text: '{"status":"ok","type":"single_choice","answer":"B. Titan"}' }],
            },
          },
        ],
      }),
    };
  };

  const result = await solveQuizImage({
    apiKey: 'secret-key',
    model: 'gemini-2.5-flash',
    imageBuffer: Buffer.from('fake-jpeg'),
    fetchFn: mockFetch,
  });

  assert.match(capturedUrl, /gemini-2\.5-flash:generateContent/);
  assert.equal(result.answer, 'B. Titan');
});

test('solveQuizImage throws formatted errors on HTTP failure or missing inputs', async () => {
  await assert.rejects(
    () => solveQuizImage({ apiKey: '', imageBuffer: Buffer.from('x') }),
    /Chưa nhập API key/
  );
  await assert.rejects(
    () => solveQuizImage({ apiKey: 'k', imageBuffer: Buffer.alloc(0) }),
    /Ảnh chụp màn hình trống/
  );

  const mock429 = async () => ({
    ok: false,
    status: 429,
    json: async () => ({ error: { message: 'Quota exceeded for model' } }),
  });
  await assert.rejects(
    () => solveQuizImage({ apiKey: 'k', imageBuffer: Buffer.from('x'), fetchFn: mock429 }),
    /429.*Quota exceeded for model/
  );
  assert.match(formatHttpError(401), /API key sai/);
});

test('solveQuizImage falls back once without google_search when grounding returns 429', async () => {
  const bodies = [];
  const mockFetch = async (_url, init) => {
    const parsed = JSON.parse(init.body);
    bodies.push(parsed);
    if (bodies.length === 1) {
      return {
        ok: false,
        status: 429,
        json: async () => ({ error: { message: 'Search grounding quota exhausted' } }),
      };
    }
    return {
      ok: true,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: '{"status":"ok","type":"numeric","answer":"30"}' }] } }],
      }),
    };
  };

  const res = await solveQuizImage({
    apiKey: 'secret-key',
    model: 'gemini-2.5-flash',
    useSearchGrounding: true,
    imageBuffer: Buffer.from('fake-jpeg'),
    fetchFn: mockFetch,
  });

  assert.equal(bodies.length, 2);
  assert.deepEqual(bodies[0].tools, [{ google_search: {} }]);
  assert.equal(bodies[1].tools, undefined);
  assert.equal(res.answer, '30');
});

test('testApiKey checks model endpoint health', async () => {
  const okRes = await testApiKey({
    apiKey: 'good-key',
    model: 'gemini-2.5-flash',
    fetchFn: async () => ({ ok: true }),
  });
  assert.equal(okRes.ok, true);

  const badRes = await testApiKey({
    apiKey: 'bad-key',
    model: 'gemini-2.5-flash',
    fetchFn: async () => ({
      ok: false,
      status: 400,
      json: async () => ({ error: { message: 'API key not valid' } }),
    }),
  });
  assert.equal(badRes.ok, false);
  assert.match(badRes.message, /không hợp lệ/);
});

test('listAvailableModels filters non-quiz models and testApiKey probes generateContent on 404 to skip restricted 2.5 models', async () => {
  const mockFetch = async (url, init) => {
    // Both 2.5-flash and 2.5-flash-lite appear in models.list yet reject :generateContent with 404 on new keys
    if (url.includes('/models/gemini-2.5-flash:generateContent') || url.includes('/models/gemini-2.5-flash-lite:generateContent')) {
      const body = JSON.parse(init.body);
      assert.ok(body.contents[0].parts.some((p) => p.inlineData?.mimeType === 'image/png'));
      return {
        ok: false,
        status: 404,
        json: async () => ({ error: { message: 'This model is no longer available to new users' } }),
      };
    }
    if (url.includes('/models/gemini-3-flash:generateContent')) {
      return { ok: true, json: async () => ({}) };
    }
    return {
      ok: true,
      json: async () => ({
        models: [
          { name: 'models/gemini-embedding-001', supportedGenerationMethods: ['embedContent'] },
          { name: 'models/gemini-3.1-flash-image', supportedGenerationMethods: ['generateContent'] },
          { name: 'models/gemini-3.5-transcribe', supportedGenerationMethods: ['generateContent'] },
          { name: 'models/gemini-omni-1.2-flash', supportedGenerationMethods: ['generateContent'] },
          { name: 'models/gemini-2.5-pro', supportedGenerationMethods: ['generateContent'] },
          { name: 'models/gemini-2.5-flash-lite', supportedGenerationMethods: ['generateContent'] },
          { name: 'models/gemini-2.5-flash-preview-tts', supportedGenerationMethods: ['generateContent'] },
          { name: 'models/gemini-3-flash', supportedGenerationMethods: ['generateContent'] },
        ],
      }),
    };
  };

  const listed = await listAvailableModels({ apiKey: 'new-key', fetchFn: mockFetch });
  assert.equal(listed.ok, true);
  assert.deepEqual(listed.models.map((m) => m.id), [
    'gemini-3-flash',
    'gemini-2.5-flash-lite',
    'gemini-2.5-pro',
  ]);

  const probe = await testApiKey({
    apiKey: 'new-key',
    model: 'gemini-2.5-flash-lite',
    preferLite: true,
    fetchFn: mockFetch,
  });
  assert.equal(probe.ok, false);
  assert.equal(probe.notFoundModel, true);
  assert.equal(probe.verifiedSuggestion, true);
  assert.equal(probe.suggestedModel, 'gemini-3-flash');
});

