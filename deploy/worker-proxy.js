/**
 * Shared Cloudflare Worker / Pages Functions API Proxy cho ClipMini Studio.
 * Giấu kín GEMINI_API_KEY / GROQ_API_KEY / OPENAI_API_KEY trên Cloudflare Secrets,
 * giúp bất kỳ ai mở link đều dùng được AI Edit + Whisper STT mà KHÔNG cần tự nhập key.
 *
 * Routes:
 *   GET  /api/health
 *   POST /api/gemini/:model
 *   POST /api/whisper/transcriptions
 *   POST /api/openai/chat/completions
 */

function corsHeaders(request, env) {
  const allowedRaw = (env && env.ALLOWED_ORIGIN) || '*';
  const origin = request.headers.get('Origin') || '';
  if (allowedRaw === '*') {
    return {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    };
  }
  const allowList = allowedRaw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const allowOrigin = allowList.includes(origin) ? origin : allowList[0] || '*';
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    Vary: 'Origin',
  };
}

function jsonResponse(payload, status, headers) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8' },
  });
}

export async function handleApiRequest(request, env) {
  const headers = corsHeaders(request, env);

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers });
  }

  const url = new URL(request.url);
  // Normalize both "/api/..." and direct Worker routes "/gemini/..."
  const path = url.pathname.replace(/^\/api(?=\/|$)/, '') || '/';

  if (request.method === 'GET' && path === '/health') {
    return jsonResponse(
      {
        ok: true,
        service: 'clipmini-worker',
        providers: {
          gemini: Boolean(env && env.GEMINI_API_KEY),
          groq: Boolean(env && env.GROQ_API_KEY),
          openai: Boolean(env && env.OPENAI_API_KEY),
        },
      },
      200,
      headers
    );
  }

  if (request.method !== 'POST') {
    return jsonResponse({ error: 'Method Not Allowed' }, 405, headers);
  }

  // 1. Gemini generateContent & audio transcription proxy
  if (path.startsWith('/gemini/')) {
    const model = decodeURIComponent(path.slice('/gemini/'.length).trim()) || 'gemini-2.5-flash';
    if (!/^[a-zA-Z0-9._-]+$/.test(model)) {
      return jsonResponse({ error: 'Invalid model name' }, 400, headers);
    }
    if (!env || !env.GEMINI_API_KEY) {
      return jsonResponse(
        { error: 'Cloudflare Worker chưa cấu hình secret GEMINI_API_KEY.' },
        503,
        headers
      );
    }
    const upstream = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(env.GEMINI_API_KEY)}`;
    const body = await request.text();
    const res = await fetch(upstream, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
    });
    const respBody = await res.text();
    return new Response(respBody, {
      status: res.status,
      headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8' },
    });
  }

  // 2. Whisper Speech-to-Text proxy (prioritizes Groq Whisper for speed, falls back to OpenAI)
  if (path === '/whisper/transcriptions') {
    const useGroq = Boolean(env && env.GROQ_API_KEY);
    const useOpenAI = Boolean(env && env.OPENAI_API_KEY);
    if (!useGroq && !useOpenAI) {
      return jsonResponse(
        { error: 'Cloudflare Worker chưa cấu hình GROQ_API_KEY hoặc OPENAI_API_KEY.' },
        503,
        headers
      );
    }
    const incomingForm = await request.formData();
    const form = new FormData();
    for (const [k, v] of incomingForm.entries()) {
      form.append(k, v);
    }
    // Enforce matching model for the configured provider
    if (useGroq) {
      form.set('model', 'whisper-large-v3-turbo');
    } else {
      form.set('model', 'whisper-1');
    }
    const endpoint = useGroq
      ? 'https://api.groq.com/openai/v1/audio/transcriptions'
      : 'https://api.openai.com/v1/audio/transcriptions';
    const key = useGroq ? env.GROQ_API_KEY : env.OPENAI_API_KEY;

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}` },
      body: form,
    });
    const respBody = await res.text();
    return new Response(respBody, {
      status: res.status,
      headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8' },
    });
  }

  // 3. OpenAI-compatible Chat Completions proxy (OpenAI or Groq)
  if (path === '/openai/chat/completions') {
    const useOpenAI = Boolean(env && env.OPENAI_API_KEY);
    const useGroq = Boolean(env && env.GROQ_API_KEY);
    if (!useOpenAI && !useGroq) {
      return jsonResponse(
        { error: 'Cloudflare Worker chưa cấu hình OPENAI_API_KEY hoặc GROQ_API_KEY.' },
        503,
        headers
      );
    }
    const rawBody = await request.json();
    const payload = {
      ...rawBody,
      model: rawBody.model || (useGroq ? 'llama-3.3-70b-versatile' : 'gpt-4o-mini'),
    };
    const endpoint = useGroq
      ? 'https://api.groq.com/openai/v1/chat/completions'
      : 'https://api.openai.com/v1/chat/completions';
    const key = useGroq ? env.GROQ_API_KEY : env.OPENAI_API_KEY;

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify(payload),
    });
    const respBody = await res.text();
    return new Response(respBody, {
      status: res.status,
      headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8' },
    });
  }

  return jsonResponse({ error: 'Unknown API route', path }, 404, headers);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (
      url.pathname.startsWith('/api/') ||
      url.pathname === '/api' ||
      url.pathname === '/health' ||
      url.pathname.startsWith('/gemini/') ||
      url.pathname.startsWith('/whisper/') ||
      url.pathname.startsWith('/openai/')
    ) {
      return handleApiRequest(request, env);
    }
    // Serve static frontend assets when deployed as unified Cloudflare Worker
    if (env && env.ASSETS && typeof env.ASSETS.fetch === 'function') {
      return env.ASSETS.fetch(request);
    }
    return new Response('ClipMini Worker API is running. Use /api/health to check status.', {
      status: 200,
      headers: corsHeaders(request, env),
    });
  },
};
