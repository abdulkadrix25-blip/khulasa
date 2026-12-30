/* الاتصال المباشر بـ Gemini وClaude من المتصفح */
(function (g) {
  const GEM = 'https://generativelanguage.googleapis.com/v1beta';
  const ANT = 'https://api.anthropic.com/v1';

  class ApiError extends Error { constructor(msg, status) { super(msg); this.status = status; } }

  async function req(url, opts) {
    const r = await fetch(url, opts);
    if (!r.ok) {
      let msg = r.statusText;
      try { msg = (await r.json()).error.message || msg; } catch (e) {}
      throw new ApiError(msg, r.status);
    }
    return r;
  }
  const antHeaders = key => ({ 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' });
  const gemHeaders = key => ({ 'content-type': 'application/json', 'x-goog-api-key': key });

  async function listModels(provider, key) {
    if (provider === 'claude') {
      const j = await (await req(ANT + '/models?limit=100', { headers: antHeaders(key) })).json();
      return j.data.map(m => m.id);
    }
    const j = await (await req(GEM + '/models?pageSize=200', { headers: gemHeaders(key) })).json();
    return j.models.filter(m => (m.supportedGenerationMethods || []).includes('generateContent') && /gemini/.test(m.name) && !/image|tts|audio|live|embedding|robotics|computer/.test(m.name))
      .map(m => m.name.replace('models/', ''));
  }

  async function sse(response, onData) {
    const reader = response.body.getReader(), dec = new TextDecoder();
    let buf = '';
    for (;;) {
      const { done, value } = await reader.read();
      buf += done ? '\n' : dec.decode(value, { stream: true });
      const lines = buf.split('\n'); buf = lines.pop();
      for (const l of lines) if (l.startsWith('data:')) {
        const d = l.slice(5).trim();
        if (d && d !== '[DONE]') onData(JSON.parse(d));
      }
      if (done) return;
    }
  }

  /* يعيد {text, truncated} */
  async function call({ provider, key, model, system, user, images = [], signal }) {
    let text = '', stop = '';
    if (provider === 'claude') {
      const r = await req(ANT + '/messages', { method: 'POST', signal, headers: antHeaders(key),
        body: JSON.stringify({ model, max_tokens: 32000, stream: true, system, messages: [{ role: 'user', content: [...images.map(i => ({ type: 'image', source: { type: 'base64', media_type: i.mime, data: i.data } })), { type: 'text', text: user }] }] }) });
      await sse(r, d => {
        if (d.type === 'content_block_delta' && d.delta.type === 'text_delta') text += d.delta.text;
        if (d.type === 'message_delta') stop = d.delta.stop_reason;
        if (d.type === 'error') throw new ApiError(d.error.message, 529);
      });
      if (stop === 'refusal') throw new ApiError('امتنع النموذج عن معالجة هذا المقطع', 400);
      if (!stop) throw new ApiError('انقطع الرد قبل تمامه', 0);
      return { text, truncated: stop === 'max_tokens' };
    }
    const r = await req(`${GEM}/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`, { method: 'POST', signal, headers: gemHeaders(key),
      body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents: [{ role: 'user', parts: [...images.map(i => ({ inlineData: { mimeType: i.mime, data: i.data } })), { text: user }] }],
        generationConfig: { responseMimeType: 'application/json' } }) });
    await sse(r, d => {
      const c = d.candidates && d.candidates[0];
      if (!c) return;
      for (const p of (c.content && c.content.parts) || []) if (p.text && !p.thought) text += p.text;
      if (c.finishReason) stop = c.finishReason;
    });
    if (!stop) throw new ApiError('انقطع الرد قبل تمامه', 0);
    if (stop !== 'STOP' && stop !== 'MAX_TOKENS') throw new ApiError('امتنع النموذج عن إتمام الرد: ' + stop, 400);
    return { text, truncated: stop === 'MAX_TOKENS' };
  }

  async function countClaude({ key, model, text }) {
    const j = await (await req(ANT + '/messages/count_tokens', { method: 'POST', headers: antHeaders(key),
      body: JSON.stringify({ model, messages: [{ role: 'user', content: text }] }) })).json();
    return j.input_tokens;
  }

  g.LLM = { listModels, call, countClaude, ApiError };
})(window);
