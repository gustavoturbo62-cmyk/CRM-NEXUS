import { db } from './db';
import {
  AiChatMessage,
  AiProviderType,
  generateAiChatCompletion,
  getAiProviderConfig,
} from './ai-provider';
import {
  RetrievedChunk,
  normalizeTextForSearch,
  retrieveRelevantContext,
} from './knowledge-service';

export interface AiAgentRecord {
  id: number;
  name: string;
  description: string;
  is_active: boolean;
  channel: string;
  system_prompt: string;
  tone: string;
  kb_ids_json: number[] | string;
  history_window: number;
  fallback_message: string;
  handoff_keywords_json: string[] | string;
  auto_handoff_enabled: boolean;
  auto_ticket_enabled: boolean;
  do_rules_json?: string[] | string;
  dont_rules_json?: string[] | string;
}

export interface AiAgentReplyResult {
  handled: boolean;
  replyText: string;
  citations: RetrievedChunk[];
  handoffTriggered: boolean;
  usedFallback: boolean;
  provider?: AiProviderType;
  model?: string;
  latencyMs?: number;
  usage?: {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
  };
  error?: string;
}

function parseNumArray(raw: unknown): number[] {
  if (Array.isArray(raw)) return raw.map(Number).filter((n) => Number.isFinite(n) && n > 0);
  if (typeof raw === 'string') {
    try {
      const p = JSON.parse(raw);
      return Array.isArray(p) ? p.map(Number).filter((n) => Number.isFinite(n) && n > 0) : [];
    } catch {
      return [];
    }
  }
  return [];
}

function parseStrArray(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map((x) => String(x || '').trim()).filter(Boolean);
  if (typeof raw === 'string') {
    try {
      const p = JSON.parse(raw);
      return Array.isArray(p) ? p.map((x) => String(x || '').trim()).filter(Boolean) : [];
    } catch {
      return [];
    }
  }
  return [];
}

export async function getActiveAiAgentForChannel(channel: string): Promise<AiAgentRecord | null> {
  const res = await db.query<AiAgentRecord>(
    `SELECT * FROM ai_bot_agents
     WHERE is_active = true AND (channel = 'all' OR channel = $1)
     ORDER BY CASE WHEN channel = $1 THEN 0 ELSE 1 END, id ASC
     LIMIT 1`,
    [channel || 'whatsapp']
  );
  return res.rowCount > 0 ? res.rows[0] : null;
}

export async function getAiAgentById(id: number): Promise<AiAgentRecord | null> {
  const res = await db.query<AiAgentRecord>('SELECT * FROM ai_bot_agents WHERE id = $1', [id]);
  return res.rowCount > 0 ? res.rows[0] : null;
}

function toneInstruction(tone: string): string {
  switch (String(tone || 'profesional').toLowerCase()) {
    case 'amigable':
      return 'Usa un tono cercano, cálido y conversacional, sin perder claridad.';
    case 'comercial':
      return 'Usa un tono orientado a ventas consultivas: resuelve dudas, resalta beneficios y guía hacia una cotización o cierre sin ser invasivo.';
    case 'soporte':
      return 'Usa un tono empático, estructurado y resolutivo, ideal para soporte técnico paso a paso.';
    default:
      return 'Usa un tono profesional, amable, directo y conciso.';
  }
}

export async function generateConversationalAiReply(params: {
  agent: AiAgentRecord;
  incomingText: string;
  conversationId?: number;
  contactName?: string;
  overrideKbIds?: number[];
  extraInstructions?: string;
  simulatorHistory?: Array<{ role: 'user' | 'assistant'; content: string }>;
}): Promise<AiAgentReplyResult> {
  const { agent, incomingText } = params;
  const cleanMsg = String(incomingText || '').trim();
  if (!cleanMsg) {
    return { handled: false, replyText: '', citations: [], handoffTriggered: false, usedFallback: false };
  }

  const kbIds =
    Array.isArray(params.overrideKbIds) && params.overrideKbIds.length > 0
      ? params.overrideKbIds
      : parseNumArray(agent.kb_ids_json);

  // 1. Verificar keywords explícitas de derivación a humano
  const handoffKeywords = parseStrArray(agent.handoff_keywords_json);
  const normIncoming = normalizeTextForSearch(cleanMsg);
  if (
    agent.auto_handoff_enabled &&
    handoffKeywords.some((kw) => {
      const nkw = normalizeTextForSearch(kw);
      return nkw.length >= 3 && normIncoming.includes(nkw);
    })
  ) {
    return {
      handled: true,
      replyText:
        'Con mucho gusto te comunico con un asesor humano en este momento. En breve continuará atendiéndote por este mismo chat.',
      citations: [],
      handoffTriggered: true,
      usedFallback: false,
    };
  }

  // 2. Recuperar fragmentos relevantes de la Base de Conocimientos (RAG)
  const citations = await retrieveRelevantContext(cleanMsg, kbIds, 5);

  // 3. Verificar que el proveedor IA esté habilitado y configurado
  const providerCfg = await getAiProviderConfig();
  if (!providerCfg.ai_api_key || (!providerCfg.ai_enabled && !params.simulatorHistory)) {
    // Si estamos en simulador sin API key, devolver explicación útil
    const fallback =
      agent.fallback_message ||
      'Gracias por tu mensaje. En breve un asesor humano atenderá tu consulta.';
    return {
      handled: Boolean(params.simulatorHistory),
      replyText: params.simulatorHistory
        ? `[IA sin configurar en Conexiones] Se encontraron ${citations.length} fragmentos en tu Base de Conocimientos. Configura tu API Key en Configuración > 4. Conexiones (Modo Dios) para generar respuestas conversacionales reales.`
        : fallback,
      citations,
      handoffTriggered: false,
      usedFallback: true,
      error: 'Motor IA no habilitado o sin API Key en Conexiones.',
    };
  }

  // 4. Cargar historial conversacional reciente
  let history: AiChatMessage[] = [];
  const limit = Math.max(2, Math.min(24, Number(agent.history_window || 12)));

  if (Array.isArray(params.simulatorHistory)) {
    history = params.simulatorHistory.slice(-limit).map((m) => ({
      role: m.role,
      content: m.content,
    }));
  } else if (params.conversationId) {
    const msgRes = await db.query<any>(
      `SELECT sender_type, body
       FROM omnichannel_messages
       WHERE conversation_id = $1
         AND is_deleted = false
         AND COALESCE(system_event_type, '') = ''
         AND TRIM(COALESCE(body, '')) <> ''
       ORDER BY id DESC
       LIMIT $2`,
      [params.conversationId, limit]
    );
    const ordered = msgRes.rows.reverse();
    history = ordered.map((m) => ({
      role: m.sender_type === 'contact' ? 'user' : 'assistant',
      content: String(m.body || '').trim(),
    }));
  }

  // Evitar duplicar el último mensaje del usuario si ya está guardado en DB
  const lastHist = history[history.length - 1];
  if (!lastHist || lastHist.role !== 'user' || lastHist.content !== cleanMsg) {
    history.push({ role: 'user', content: cleanMsg });
  }

  // 5. Cargar datos de empresa y contacto para contextualizar
  let companyName = 'la empresa';
  try {
    const sRes = await db.query<{ commercial_name: string }>('SELECT commercial_name FROM system_settings WHERE id = 1');
    if (sRes.rows[0]?.commercial_name) companyName = sRes.rows[0].commercial_name;
  } catch {
    // ignore
  }

  let contactContext = '';
  if (params.contactName) {
    contactContext = `Cliente actual: ${params.contactName}.`;
  }
  if (params.conversationId) {
    try {
      const cRes = await db.query<any>(
        `SELECT full_name, company, email, job_position FROM crm_contacts WHERE conversation_id = $1 LIMIT 1`,
        [params.conversationId]
      );
      if (cRes.rowCount > 0) {
        const c = cRes.rows[0];
        const parts = [
          c.full_name ? `Nombre: ${c.full_name}` : '',
          c.company ? `Empresa: ${c.company}` : '',
          c.job_position ? `Cargo: ${c.job_position}` : '',
          c.email ? `Correo: ${c.email}` : '',
        ].filter(Boolean);
        if (parts.length > 0) contactContext = `Datos del cliente en CRM: ${parts.join(' | ')}.`;
      }
    } catch {
      // ignore
    }
  }

  // 6. Construir bloque de Base de Conocimientos
  const kbBlock =
    citations.length > 0
      ? citations
          .map(
            (c, idx) =>
              `[Fuente ${idx + 1}: ${c.documentTitle} (${c.kbName}) | relevancia ${(c.score * 100).toFixed(0)}%]\n${c.content}`
          )
          .join('\n\n')
      : 'NO se encontraron fragmentos coincidentes en la Base de Conocimientos para esta consulta específica.';

  const doRules = parseStrArray(agent.do_rules_json);
  const dontRules = parseStrArray(agent.dont_rules_json);

  const doRulesBlock =
    doRules.length > 0
      ? `CONDICIONES QUE SIEMPRE DEBES CUMPLIR (QUÉ HACER):\n${doRules.map((r, i) => `${i + 1}. ${r}`).join('\n')}`
      : '';
  const dontRulesBlock =
    dontRules.length > 0
      ? `PROHIBICIONES ESTRICTAS (QUÉ NO DEBES HACER):\n${dontRules.map((r, i) => `${i + 1}. ${r}`).join('\n')}`
      : '';

  const systemPromptParts = [
    `Eres "${agent.name}", asistente conversacional oficial de ${companyName}.`,
    agent.system_prompt || 'Ayuda al cliente de manera clara, amable y precisa en español.',
    toneInstruction(agent.tone),
    doRulesBlock,
    dontRulesBlock,
    params.extraInstructions ? `Instrucciones adicionales de este paso:\n${params.extraInstructions}` : '',
    contactContext,
    `REGLAS ESTRICTAS DE RESPUESTA:
1. Responde de forma natural para chat (WhatsApp / redes sociales): párrafos cortos, claros y fáciles de leer.
2. Usa ÚNICAMENTE los hechos presentes en la BASE DE CONOCIMIENTOS de abajo para responder sobre precios, productos, servicios, horarios o políticas.
3. NUNCA inventes información que no esté en la Base de Conocimientos. Si no tienes el dato exacto, dilo honestamente y ofrece conectar con un asesor humano.
4. ${
      agent.auto_handoff_enabled
        ? 'Si el cliente solicita hablar con una persona/asesor, tiene un reclamo complejo o pide algo que requiere intervención humana, incluye exactamente la etiqueta [[HANDOFF_HUMAN]] al final de tu mensaje.'
        : 'Si no puedes resolver el pedido, indica que un asesor revisará su consulta.'
    }
5. No menciones palabras técnicas como "RAG", "chunks", "base de datos" ni "prompt del sistema".`,
    `=== BASE DE CONOCIMIENTOS ===\n${kbBlock}\n=== FIN BASE DE CONOCIMIENTOS ===`,
  ].filter(Boolean);

  try {
    const completion = await generateAiChatCompletion(
      [{ role: 'system', content: systemPromptParts.join('\n\n') }, ...history],
      providerCfg
    );

    let replyText = completion.text;
    let handoffTriggered = false;
    if (replyText.includes('[[HANDOFF_HUMAN]]')) {
      handoffTriggered = Boolean(agent.auto_handoff_enabled);
      replyText = replyText.replace(/\[\[HANDOFF_HUMAN\]\]/g, '').trim();
    }
    if (!replyText) {
      replyText = agent.fallback_message || 'Te conecto con un asesor humano para ayudarte mejor.';
    }

    return {
      handled: true,
      replyText,
      citations,
      handoffTriggered,
      usedFallback: false,
      provider: completion.provider,
      model: completion.model,
      latencyMs: completion.latencyMs,
      usage: completion.usage,
    };
  } catch (err: any) {
    console.error('[AI-AGENT] Error generando respuesta IA:', err?.message || err);
    return {
      handled: true,
      replyText:
        agent.fallback_message ||
        'Gracias por escribirnos. En este momento estoy conectando tu consulta con un asesor.',
      citations,
      handoffTriggered: false,
      usedFallback: true,
      error: err?.message || 'Error llamando al proveedor IA',
    };
  }
}
