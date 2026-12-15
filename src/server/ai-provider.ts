import { db } from './db';

export type AiProviderType = 'gemini' | 'openai' | 'openai_compatible';

export interface AiProviderConfig {
  ai_enabled: boolean;
  ai_provider: AiProviderType;
  ai_api_key: string;
  ai_base_url: string;
  ai_model: string;
  ai_embedding_model: string;
  ai_temperature: number;
  ai_max_tokens: number;
}

export interface AiChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface AiCompletionResult {
  text: string;
  model: string;
  provider: AiProviderType;
  usage?: {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
  };
  latencyMs: number;
}

export async function getAiProviderConfig(): Promise<AiProviderConfig> {
  const res = await db.query<any>(
    `SELECT ai_enabled, ai_provider, ai_api_key, ai_base_url, ai_model, ai_embedding_model, ai_temperature, ai_max_tokens
     FROM channel_connections WHERE id = 1`
  );
  const row = res.rows[0] || {};
  const providerRaw = String(row.ai_provider || 'gemini').toLowerCase();
  const provider: AiProviderType =
    providerRaw === 'openai' || providerRaw === 'openai_compatible' ? providerRaw : 'gemini';

  return {
    ai_enabled: Boolean(row.ai_enabled),
    ai_provider: provider,
    ai_api_key: String(row.ai_api_key || '').trim(),
    ai_base_url: String(row.ai_base_url || '').trim(),
    ai_model:
      String(row.ai_model || '').trim() ||
      (provider === 'gemini' ? 'gemini-3.5-flash-lite' : 'gpt-4o-mini'),
    ai_embedding_model:
      String(row.ai_embedding_model || '').trim() ||
      (provider === 'gemini' ? 'gemini-embedding-001' : 'text-embedding-3-small'),
    ai_temperature: Number.isFinite(Number(row.ai_temperature))
      ? Math.max(0, Math.min(1.5, Number(row.ai_temperature)))
      : 0.4,
    ai_max_tokens: Number.isFinite(Number(row.ai_max_tokens))
      ? Math.max(64, Math.min(4096, Number(row.ai_max_tokens)))
      : 600,
  };
}

function normalizeBaseUrl(raw: string, fallback: string): string {
  const base = (raw || fallback).trim().replace(/\/+$/, '');
  return base;
}

/**
 * Genera un vector de embedding para un texto usando el proveedor configurado.
 * Retorna null si no hay API key o si el proveedor no soporta embeddings (fallback léxico seguro).
 */
export async function generateAiEmbedding(
  text: string,
  overrideCfg?: Partial<AiProviderConfig>
): Promise<number[] | null> {
  const cfg = { ...(await getAiProviderConfig()), ...(overrideCfg || {}) };
  if (!cfg.ai_api_key || !text.trim()) return null;

  const cleanInput = text.trim().slice(0, 6000);

  try {
    if (cfg.ai_provider === 'gemini') {
      const model = (cfg.ai_embedding_model || 'gemini-embedding-001').replace(/^models\//, '');
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        model
      )}:embedContent?key=${encodeURIComponent(cfg.ai_api_key)}`;

      const r = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: `models/${model}`,
          content: { parts: [{ text: cleanInput }] },
        }),
        signal: AbortSignal.timeout(15000),
      });
      if (!r.ok) return null;
      const data: any = await r.json();
      const values = data?.embedding?.values;
      return Array.isArray(values) && values.length > 0 ? values.map(Number) : null;
    }

    // OpenAI / OpenAI-Compatible
    const baseUrl = normalizeBaseUrl(
      cfg.ai_provider === 'openai_compatible' ? cfg.ai_base_url : 'https://api.openai.com/v1',
      'https://api.openai.com/v1'
    );
    const model = cfg.ai_embedding_model || 'text-embedding-3-small';
    const r = await fetch(`${baseUrl}/embeddings`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cfg.ai_api_key}`,
      },
      body: JSON.stringify({
        model,
        input: cleanInput,
      }),
      signal: AbortSignal.timeout(15000),
    });
    if (!r.ok) return null;
    const data: any = await r.json();
    const vec = data?.data?.[0]?.embedding;
    return Array.isArray(vec) && vec.length > 0 ? vec.map(Number) : null;
  } catch {
    return null;
  }
}

/**
 * Ejecuta una generación conversacional con el proveedor configurado (Gemini / OpenAI / Compatible).
 */
export async function generateAiChatCompletion(
  messages: AiChatMessage[],
  overrideCfg?: Partial<AiProviderConfig>
): Promise<AiCompletionResult> {
  const startedAt = Date.now();
  const cfg = { ...(await getAiProviderConfig()), ...(overrideCfg || {}) };

  if (!cfg.ai_api_key) {
    throw new Error('No hay API Key de IA configurada en Conexiones (Modo Dios).');
  }
  if (/\s/.test(cfg.ai_model)) {
    throw new Error(
      `El modelo "${cfg.ai_model}" no es un ID válido (no debe contener espacios). Usa por ejemplo: gemini-2.5-flash o gpt-4o-mini.`
    );
  }

  if (cfg.ai_provider === 'gemini') {
    const model = (cfg.ai_model || 'gemini-3.5-flash-lite').replace(/^models\//, '');
    const systemParts = messages
      .filter((m) => m.role === 'system')
      .map((m) => m.content.trim())
      .filter(Boolean);

    const contents = messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      }));

    if (contents.length === 0) {
      contents.push({ role: 'user', parts: [{ text: 'Hola' }] });
    }

    const body: Record<string, any> = {
      contents,
      generationConfig: {
        temperature: cfg.ai_temperature,
        maxOutputTokens: cfg.ai_max_tokens,
      },
    };
    if (systemParts.length > 0) {
      body.systemInstruction = {
        parts: [{ text: systemParts.join('\n\n') }],
      };
    }

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent?key=${encodeURIComponent(cfg.ai_api_key)}`;

    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30000),
    });

    const data: any = await r.json().catch(() => ({}));
    if (!r.ok) {
      const msg = data?.error?.message || `Google Gemini HTTP ${r.status}`;
      throw new Error(msg);
    }

    const parts = data?.candidates?.[0]?.content?.parts || [];
    const text = parts
      .map((p: any) => (typeof p?.text === 'string' ? p.text : ''))
      .join('')
      .trim();

    if (!text) {
      throw new Error('Google Gemini devolvió una respuesta vacía.');
    }

    return {
      text,
      model,
      provider: 'gemini',
      usage: {
        promptTokens: data?.usageMetadata?.promptTokenCount,
        completionTokens: data?.usageMetadata?.candidatesTokenCount,
        totalTokens: data?.usageMetadata?.totalTokenCount,
      },
      latencyMs: Date.now() - startedAt,
    };
  }

  // OpenAI / OpenAI-Compatible (Groq, OpenRouter, Together, Ollama, etc.)
  const baseUrl = normalizeBaseUrl(
    cfg.ai_provider === 'openai_compatible' ? cfg.ai_base_url : 'https://api.openai.com/v1',
    'https://api.openai.com/v1'
  );
  const model = cfg.ai_model || 'gpt-4o-mini';

  const r = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${cfg.ai_api_key}`,
    },
    body: JSON.stringify({
      model,
      messages: messages.map((m) => ({ role: m.role, content: m.content })),
      temperature: cfg.ai_temperature,
      max_tokens: cfg.ai_max_tokens,
    }),
    signal: AbortSignal.timeout(30000),
  });

  const data: any = await r.json().catch(() => ({}));
  if (!r.ok) {
    const msg = data?.error?.message || data?.message || `Proveedor IA HTTP ${r.status}`;
    throw new Error(msg);
  }

  const text = String(data?.choices?.[0]?.message?.content || '').trim();
  if (!text) {
    throw new Error('El proveedor IA devolvió una respuesta vacía.');
  }

  return {
    text,
    model,
    provider: cfg.ai_provider,
    usage: {
      promptTokens: data?.usage?.prompt_tokens,
      completionTokens: data?.usage?.completion_tokens,
      totalTokens: data?.usage?.total_tokens,
    },
    latencyMs: Date.now() - startedAt,
  };
}

export async function testAiProviderConnection(
  overrideCfg?: Partial<AiProviderConfig>
): Promise<{
  ok: boolean;
  message: string;
  provider: AiProviderType;
  model: string;
  latencyMs: number;
  replyPreview?: string;
}> {
  const cfg = { ...(await getAiProviderConfig()), ...(overrideCfg || {}) };
  const startedAt = Date.now();
  try {
    const res = await generateAiChatCompletion(
      [
        { role: 'system', content: 'Responde únicamente con: CONEXION_OK' },
        { role: 'user', content: 'Verifica conexión.' },
      ],
      { ...cfg, ai_max_tokens: 64, ai_temperature: 0 }
    );
    return {
      ok: true,
      message: `Conexión exitosa con ${cfg.ai_provider.toUpperCase()} (${res.model}) en ${res.latencyMs} ms.`,
      provider: cfg.ai_provider,
      model: res.model,
      latencyMs: res.latencyMs,
      replyPreview: res.text.slice(0, 120),
    };
  } catch (err: any) {
    return {
      ok: false,
      message: err?.message || 'Error al probar conexión con el proveedor IA.',
      provider: cfg.ai_provider,
      model: cfg.ai_model,
      latencyMs: Date.now() - startedAt,
    };
  }
}
