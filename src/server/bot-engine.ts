import { db } from './db';
import { emitRealtimeEvent } from './realtime';
import { sendWhatsAppQrDirectMessage } from './whatsapp-qr-service';
import { sendFacebookMessage } from './facebook-service';
import { sendInstagramMessage } from './instagram-service';
import {
  getActiveAiAgentForChannel,
  getAiAgentById,
  generateConversationalAiReply,
} from './ai-agent-service';

export type BotNodeType =
  | 'bot_says'
  | 'customer_says'
  | 'interactive_buttons'
  | 'interactive_list'
  | 'cta_url_button'
  | 'send_media'
  | 'octuvia_template'
  | 'octuvia_flow'
  | 'send_location'
  | 'octuvia_webhook'
  | 'menu_options'
  | 'decision_box'
  | 'wait_followup'
  | 'create_ticket'
  | 'assign_agent'
  | 'add_tag'
  | 'move_pipeline'
  | 'custom_field'
  | 'ai_agent'
  | 'end_connection';

export interface BotButtonOption {
  id: string;
  title: string;
  description?: string;
  next_node_id?: string;
  next_node_ids?: string[];
}

export interface BotNode {
  id: string;
  type: BotNodeType;
  label: string;
  pos_x?: number;
  pos_y?: number;
  is_entry?: boolean;
  text?: string;
  header_text?: string;
  footer_text?: string;
  variable?: string;
  placeholder?: string;
  options?: string[];
  option_targets?: Record<string, string>;
  buttons?: BotButtonOption[];
  list_button_label?: string;
  cta_label?: string;
  cta_url?: string;
  media_type?: 'image' | 'video' | 'audio' | 'document';
  media_url?: string;
  media_filename?: string;
  template_name?: string;
  template_lang?: string;
  template_params?: string[];
  flow_id?: string;
  flow_cta?: string;
  flow_screen?: string;
  location_name?: string;
  location_address?: string;
  location_lat?: string;
  location_lng?: string;
  webhook_url?: string;
  webhook_method?: 'POST' | 'GET';
  condition?: 'contains' | 'equals' | 'starts_with' | 'not_empty';
  value?: string;
  true_action?: string;
  false_action?: string;
  true_node_id?: string;
  false_node_id?: string;
  next_node_id?: string;
  next_node_ids?: string[];
  delay_amount?: number;
  delay_unit?: 'minutes' | 'hours' | 'days';
  cancel_on_reply?: boolean;
  reply_delay_sec?: number;
  crm_field?: 'none' | 'full_name' | 'email' | 'company' | 'phone' | 'tax_id' | 'job_position' | 'address' | 'website' | 'custom';
  ticket_category?: string;
  ticket_priority?: 'low' | 'medium' | 'high' | 'critical';
  ticket_subject?: string;
  assigned_user_id?: number | null;
  pause_bot?: boolean;
  tag_name?: string;
  stage_slug?: string;
  deal_amount?: number;
  field_name?: string;
  trigger_survey?: boolean;
  ai_agent_id?: number | null;
  ai_instructions?: string;
  ai_kb_ids?: number[];
  ai_keep_conversing?: boolean;
}

export interface BotFlowRecord {
  id: number;
  name: string;
  description: string;
  channel: string;
  trigger_type: 'keyword' | 'first_message' | 'always';
  trigger_keywords: string[] | string;
  is_active: boolean;
  nodes_json: BotNode[] | string;
  created_at?: string;
  updated_at?: string;
}

function nowTimeLabel(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function parseJsonArray<T>(raw: unknown): T[] {
  if (Array.isArray(raw)) return raw as T[];
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as T[]) : [];
    } catch {
      return [];
    }
  }
  return [];
}

export function parseJsonObject(raw: unknown): Record<string, any> {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw as Record<string, any>;
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }
  return {};
}

function interpolateVars(text: string, vars: Record<string, any>, contactName: string): string {
  return String(text || '')
    .replace(/\{\{\s*nombre\s*\}\}/gi, contactName || 'Cliente')
    .replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_m, key) => {
      const val = vars[key];
      return val !== undefined && val !== null ? String(val) : '';
    });
}

/**
 * Inserta un evento de sistema en línea (o tarjeta embebida de ticket) dentro del hilo del chat.
 */
export async function createSystemChatEvent(
  conversationId: number,
  eventType: string,
  body: string,
  meta: Record<string, any> = {},
  senderName = 'Sistema'
): Promise<any> {
  const timeLabel = nowTimeLabel();
  const ins = await db.query(
    `INSERT INTO omnichannel_messages
       (conversation_id, sender_type, sender_name, body, delivery_via, time_label, delivery_status, system_event_type, system_event_meta)
     VALUES ($1, 'chatbot', $2, $3, 'system', $4, 'read', $5, $6::jsonb)
     RETURNING *`,
    [conversationId, senderName, body, timeLabel, eventType, JSON.stringify(meta)]
  );
  const msg = ins.rows[0];
  emitRealtimeEvent('message.new', { conversationId, message: msg });
  return msg;
}

/**
 * Envía payload enriquecido (botones, listas, plantillas, flows, media, ubicación) vía Octuvia API (api.octuvia.com/v1)
 * cuando la modalidad activa es 'api' y hay API Key + Account ID configurados.
 */
async function sendViaOctuviaApi(
  recipient: string,
  payload: Record<string, any>,
  octuviaConversationId?: string
): Promise<{ sent: boolean; viaOctuvia: boolean; messageId?: string }> {
  try {
    const connRes = await db.query<any>(
      `SELECT wa_active_mode, octuvia_api_key, octuvia_account_id, wa_access_token
       FROM channel_connections WHERE id = 1`
    );
    const row = connRes.rows[0];
    if (!row || row.wa_active_mode !== 'api') return { sent: false, viaOctuvia: false };
    const apiKey = String(row.octuvia_api_key || row.wa_access_token || '').trim();
    const accountId = String(row.octuvia_account_id || '').trim();
    if (!apiKey || !accountId) return { sent: false, viaOctuvia: false };

    let resolvedOctConvId = String(octuviaConversationId || '').trim();

    // Para mensajes interactivos (cta_url, buttons, list, flow), la documentación oficial de Octuvia
    // usa POST /v1/conversations/{conversation_id}/messages
    if (payload.type === 'interactive' && !resolvedOctConvId) {
      try {
        const listResp = await fetch(
          `https://api.octuvia.com/v1/conversations?account_id=${encodeURIComponent(accountId)}&limit=50`,
          { headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' } }
        );
        if (listResp.ok) {
          const listJson = (await listResp.json().catch(() => ({}))) as any;
          const items = Array.isArray(listJson?.data) ? listJson.data : [];
          const cleanTarget = recipient.replace(/\D/g, '');
          const found = items.find((c: any) => {
            const cid = String(c?.contact?.id || c?.contact?.phone || c?.contact?.whatsapp?.wa_id || '').replace(/\D/g, '');
            return cid && cleanTarget && (cid === cleanTarget || cid.endsWith(cleanTarget) || cleanTarget.endsWith(cid));
          });
          if (found?.id) {
            resolvedOctConvId = String(found.id);
          }
        }
      } catch {
        // ignore lookup failure
      }
    }

    const useConversationEndpoint = Boolean(payload.type === 'interactive' && resolvedOctConvId);
    const endpoint = useConversationEndpoint
      ? `https://api.octuvia.com/v1/conversations/${encodeURIComponent(resolvedOctConvId)}/messages`
      : 'https://api.octuvia.com/v1/messages';
    const requestBody = useConversationEndpoint
      ? payload
      : { account_id: accountId, to: recipient, ...payload };

    const r = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(requestBody),
    });
    if (!r.ok) {
      const errTxt = await r.text().catch(() => '');
      console.warn(
        `[BOT-OCTUVIA] Error enviando (${endpoint}):`,
        r.status,
        errTxt.slice(0, 300),
        'Body:',
        JSON.stringify(requestBody).slice(0, 260)
      );
      return { sent: false, viaOctuvia: true };
    }
    const json = (await r.json().catch(() => ({}))) as any;
    const messageId = String(json?.id || json?.data?.id || json?.platform_message_id || '');
    console.log(`[BOT-OCTUVIA] Enviado OK (${payload.type}) vía ${useConversationEndpoint ? 'conversations/' + resolvedOctConvId : 'messages'} -> ${messageId}`);
    return { sent: true, viaOctuvia: true, messageId };
  } catch (err) {
    console.warn('[BOT-OCTUVIA] Excepción enviando:', (err as Error).message);
    return { sent: false, viaOctuvia: false };
  }
}

/**
 * Envía un mensaje saliente del bot hacia el canal real (Octuvia API o QR/Meta) y lo guarda en omnichannel_messages.
 */
async function dispatchBotOutboundMessage(
  conversation: {
    id: number;
    channel: string;
    contact_handle: string;
    contact_name: string;
    octuvia_conversation_id?: string;
  },
  text: string,
  opts?: {
    octuviaPayload?: Record<string, any>;
    media_type?: 'none' | 'image' | 'video' | 'audio' | 'document';
    media_url?: string;
    media_filename?: string;
    system_event_type?: string;
    system_event_meta?: Record<string, any>;
  }
): Promise<void> {
  const cleanText = text.trim();
  if (!cleanText && !opts?.media_url && !opts?.octuviaPayload) return;

  let deliveryVia = 'wa-chatbot';
  let botWaMsgId = '';
  try {
    let oct = opts?.octuviaPayload
      ? await sendViaOctuviaApi(
          conversation.contact_handle,
          opts.octuviaPayload,
          conversation.octuvia_conversation_id
        )
      : await sendViaOctuviaApi(
          conversation.contact_handle,
          { type: 'text', text: { body: cleanText } },
          conversation.octuvia_conversation_id
        );

    if (oct.viaOctuvia && !oct.sent && opts?.octuviaPayload && cleanText) {
      oct = await sendViaOctuviaApi(
        conversation.contact_handle,
        { type: 'text', text: { body: cleanText } },
        conversation.octuvia_conversation_id
      );
    }

    if (oct.viaOctuvia) {
      deliveryVia = 'wa-api';
      botWaMsgId = oct.messageId || '';
    } else if (conversation.channel === 'whatsapp') {
      await sendWhatsAppQrDirectMessage(conversation.contact_handle, cleanText || opts?.media_url || '').catch(() => {});
      deliveryVia = 'wa-chatbot';
    } else if (conversation.channel === 'facebook') {
      const conn = await db.query<{ fb_access_token: string }>(
        `SELECT fb_access_token FROM channel_connections WHERE id = 1`
      );
      const token = conn.rows[0]?.fb_access_token || '';
      if (token) {
        await sendFacebookMessage(token, conversation.contact_handle, cleanText).catch(() => {});
      }
      deliveryVia = 'meta';
    } else if (conversation.channel === 'instagram') {
      const conn = await db.query<{ ig_access_token: string }>(
        `SELECT ig_access_token FROM channel_connections WHERE id = 1`
      );
      const token = conn.rows[0]?.ig_access_token || '';
      if (token) {
        await sendInstagramMessage(token, conversation.contact_handle, cleanText).catch(() => {});
      }
      deliveryVia = 'meta';
    }
  } catch {
    // Si el canal no está conectado, igual guardamos el mensaje en bandeja
  }

  const timeLabel = nowTimeLabel();
  const ins = await db.query(
    `INSERT INTO omnichannel_messages
       (conversation_id, sender_type, sender_name, body, delivery_via, time_label, delivery_status, media_type, media_url, media_filename, wa_message_id, system_event_type, system_event_meta)
     VALUES ($1, 'chatbot', 'Bot CRM', $2, $3, $4, 'sent', $5, $6, $7, $8, $9, $10::jsonb)
     RETURNING *`,
    [
      conversation.id,
      cleanText || `[${opts?.media_type || 'octuvia'}]`,
      deliveryVia,
      timeLabel,
      opts?.media_type || 'none',
      opts?.media_url || '',
      opts?.media_filename || '',
      botWaMsgId,
      opts?.system_event_type || '',
      JSON.stringify(opts?.system_event_meta || {}),
    ]
  );

  const updConv = await db.query(
    `UPDATE omnichannel_conversations
     SET last_message_text = $1, last_message_time = $2, updated_at = CURRENT_TIMESTAMP
     WHERE id = $3
     RETURNING *`,
    [(cleanText || opts?.media_filename || 'Mensaje Bot').slice(0, 140), timeLabel, conversation.id]
  );

  emitRealtimeEvent('message.new', {
    conversationId: conversation.id,
    message: ins.rows[0],
    conversation: updConv.rows[0] || null,
  });
  emitRealtimeEvent('conversation.update', {
    conversationId: conversation.id,
    conversation: updConv.rows[0] || null,
  });
}

export async function generateNextTicketCode(): Promise<string> {
  const res = await db.query<{ count: string }>('SELECT COUNT(*) as count FROM crm_tickets');
  const nextNum = Number(res.rows[0]?.count || 0) + 1;
  return `#${String(nextNum).padStart(4, '0')}`;
}

async function ensureContactForConversation(conv: {
  id: number;
  contact_name: string;
  contact_handle: string;
  channel: string;
  avatar_url?: string;
}): Promise<number> {
  const existing = await db.query<{ id: number }>(
    `SELECT id FROM crm_contacts WHERE conversation_id = $1 LIMIT 1`,
    [conv.id]
  );
  if (existing.rowCount > 0) return existing.rows[0].id;

  const phone = conv.channel === 'whatsapp' ? conv.contact_handle : '';
  const ins = await db.query<{ id: number }>(
    `INSERT INTO crm_contacts (full_name, phone, avatar_url, conversation_id)
     VALUES ($1, $2, $3, $4) RETURNING id`,
    [conv.contact_name || 'Cliente', phone, conv.avatar_url || '', conv.id]
  );
  return ins.rows[0].id;
}

/**
 * Evalúa si el mensaje entrante responde a una encuesta CSAT/NPS/CES pendiente.
 */
async function tryCaptureSurveyResponse(conversationId: number, incomingText: string): Promise<boolean> {
  const trimmed = incomingText.trim();
  const scoreMatch = trimmed.match(/^(10|[0-9])\b/);
  if (!scoreMatch) return false;

  const pending = await db.query<{ id: number; survey_id: number }>(
    `SELECT id, survey_id FROM crm_survey_responses
     WHERE conversation_id = $1 AND status = 'sent'
     ORDER BY created_at DESC LIMIT 1`,
    [conversationId]
  );
  if (pending.rowCount === 0) return false;

  const score = Number(scoreMatch[1]);
  const comment = trimmed.slice(scoreMatch[0].length).trim();
  await db.query(
    `UPDATE crm_survey_responses
     SET score = $1, comment = $2, status = 'answered'
     WHERE id = $3`,
    [score, comment, pending.rows[0].id]
  );

  await createSystemChatEvent(
    conversationId,
    'survey_answered',
    `Encuesta respondida con calificación ${score}/10`,
    { survey_id: pending.rows[0].survey_id, score, comment },
    'Encuestas'
  );
  emitRealtimeEvent('survey.updated', { surveyId: pending.rows[0].survey_id, conversationId, score });
  return true;
}

function normalizeBotMatch(s: string): string {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function getNodeOutgoingTargets(node: BotNode): string[] {
  const out: string[] = [];
  if (Array.isArray(node.next_node_ids)) {
    for (const id of node.next_node_ids) {
      if (id && !out.includes(id)) out.push(id);
    }
  }
  if (node.next_node_id && !out.includes(node.next_node_id)) {
    out.push(node.next_node_id);
  }
  return out;
}

function getButtonOutgoingTargets(b: BotButtonOption): string[] {
  const out: string[] = [];
  if (Array.isArray(b.next_node_ids)) {
    for (const id of b.next_node_ids) {
      if (id && !out.includes(id)) out.push(id);
    }
  }
  if (b.next_node_id && !out.includes(b.next_node_id)) {
    out.push(b.next_node_id);
  }
  return out;
}

function hasExplicitGraphEdges(nodes: BotNode[]): boolean {
  return nodes.some(
    (n) =>
      n.is_entry ||
      Boolean(n.next_node_id) ||
      (Array.isArray(n.next_node_ids) && n.next_node_ids.length > 0) ||
      Boolean(n.true_node_id) ||
      Boolean(n.false_node_id) ||
      (Array.isArray(n.buttons) && n.buttons.some((b) => Boolean(b.next_node_id) || (Array.isArray(b.next_node_ids) && b.next_node_ids.length > 0)))
  );
}

function resolveOptionJumpTargets(waitNode: BotNode, customerText: string): string[] {
  const norm = normalizeBotMatch(customerText);
  if (!norm) return [];

  if (waitNode.type === 'interactive_buttons' || waitNode.type === 'interactive_list') {
    const items = waitNode.buttons || [];
    for (let idx = 0; idx < items.length; idx++) {
      const b = items[idx];
      const byId = b.id && normalizeBotMatch(b.id) === norm;
      const byTitle = b.title && (normalizeBotMatch(b.title) === norm || norm.includes(normalizeBotMatch(b.title)));
      const byNum = norm === String(idx + 1);
      if (byId || byTitle || byNum) {
        return getButtonOutgoingTargets(b);
      }
    }
  } else if (waitNode.type === 'menu_options' && waitNode.option_targets) {
    const opts = waitNode.options || [];
    for (let idx = 0; idx < opts.length; idx++) {
      const opt = opts[idx];
      const byNum = norm === String(idx + 1);
      const byTitle = opt && (normalizeBotMatch(opt) === norm || norm.includes(normalizeBotMatch(opt)));
      if (byNum || byTitle) {
        const target = waitNode.option_targets[String(idx + 1)] || waitNode.option_targets[opt];
        return target ? [String(target)] : [];
      }
    }
  }
  return [];
}

function resolveOptionJumpTarget(waitNode: BotNode, customerText: string): string | null {
  const list = resolveOptionJumpTargets(waitNode, customerText);
  return list[0] || null;
}

function computeFollowupDelayMs(amount?: number, unit?: 'minutes' | 'hours' | 'days'): number {
  const safeAmount = Math.max(1, Number(amount || 30));
  if (unit === 'days') return safeAmount * 24 * 60 * 60 * 1000;
  if (unit === 'hours') return safeAmount * 60 * 60 * 1000;
  return safeAmount * 60 * 1000;
}

function formatDelayLabel(amount?: number, unit?: 'minutes' | 'hours' | 'days'): string {
  const n = Math.max(1, Number(amount || 30));
  if (unit === 'days') return n === 1 ? '1 día' : `${n} días`;
  if (unit === 'hours') return n === 1 ? '1 hora' : `${n} horas`;
  return n === 1 ? '1 minuto' : `${n} minutos`;
}

/**
 * Invoca al Agente IA Conversacional (con Base de Conocimientos RAG) y despacha la respuesta por el canal real.
 */
async function handleDirectAiConversation(
  conv: any,
  incomingText: string,
  specificAgentId?: number,
  extraInstructions?: string,
  overrideKbIds?: number[]
): Promise<{ handled: boolean; handoffTriggered: boolean }> {
  try {
    const agent = specificAgentId
      ? await getAiAgentById(specificAgentId)
      : await getActiveAiAgentForChannel(conv.channel || 'whatsapp');

    if (!agent) {
      return { handled: false, handoffTriggered: false };
    }

    const aiRes = await generateConversationalAiReply({
      agent,
      incomingText,
      conversationId: conv.id,
      contactName: conv.contact_name,
      extraInstructions,
      overrideKbIds,
    });

    if (!aiRes.handled || !aiRes.replyText) {
      return { handled: false, handoffTriggered: false };
    }

    await dispatchBotOutboundMessage(conv, aiRes.replyText);

    if (aiRes.handoffTriggered) {
      await db.query(
        `UPDATE omnichannel_conversations SET bot_enabled = false, updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
        [conv.id]
      );
      await createSystemChatEvent(
        conv.id,
        'bot_handoff',
        `Agente IA (${agent.name}) derivó la conversación a un asesor humano y pausó las respuestas automáticas.`,
        { agent_id: agent.id, agent_name: agent.name },
        agent.name
      );
      emitRealtimeEvent('conversation.update', { conversationId: conv.id, bot_enabled: false });
    }

    return { handled: true, handoffTriggered: aiRes.handoffTriggered };
  } catch (err: any) {
    console.error('[BOT-ENGINE] Error en handleDirectAiConversation:', err?.message || err);
    return { handled: false, handoffTriggered: false };
  }
}

/**
 * Punto de entrada principal: se llama cuando llega un mensaje real de un contacto.
 */
export async function handleIncomingMessageForBot(
  conversationId: number,
  incomingText: string
): Promise<void> {
  const text = String(incomingText || '').trim();
  if (!text) return;

  // 0. Cancelar seguimientos automáticos pendientes que se cancelan al responder el cliente
  try {
    await db.query(
      `UPDATE bot_scheduled_followups
       SET status = 'cancelled', executed_at = CURRENT_TIMESTAMP
       WHERE conversation_id = $1 AND status = 'pending' AND cancel_on_reply = true`,
      [conversationId]
    );
  } catch {
    // ignore if table not ready
  }

  // 1. Verificar si es respuesta a una encuesta pendiente
  const capturedSurvey = await tryCaptureSurveyResponse(conversationId, text);
  if (capturedSurvey) return;

  // 2. Cargar conversación y validar que el bot no esté pausado manualmente
  const convRes = await db.query<any>(
    `SELECT id, channel, contact_name, contact_handle, avatar_url, bot_enabled, tags_json, octuvia_conversation_id
     FROM omnichannel_conversations WHERE id = $1`,
    [conversationId]
  );
  if (convRes.rowCount === 0) return;
  const conv = convRes.rows[0];
  if (conv.bot_enabled === false) return;

  // 3. Buscar sesión activa esperando respuesta
  const sessionRes = await db.query<any>(
    `SELECT bs.*, bf.nodes_json, bf.name as flow_name, bf.is_active
     FROM bot_sessions bs
     JOIN bot_flows bf ON bf.id = bs.flow_id
     WHERE bs.conversation_id = $1 AND bs.state = 'waiting_input' AND bf.is_active = true
     ORDER BY bs.updated_at DESC LIMIT 1`,
    [conversationId]
  );

  let flowId: number | null = null;
  let nodes: BotNode[] = [];
  let startIndex = 0;
  let vars: Record<string, any> = {};

  if (sessionRes.rowCount > 0) {
    const sess = sessionRes.rows[0];
    flowId = sess.flow_id;
    nodes = parseJsonArray<BotNode>(sess.nodes_json);
    vars = parseJsonObject(sess.variables_json);
    const waitIdx = nodes.findIndex((n) => n.id === sess.current_node_id);
    if (waitIdx >= 0) {
      const waitNode = nodes[waitIdx];
      if (waitNode.type === 'ai_agent') {
        vars.last_customer_message = text;
        await executeBotNodesFromIndex(conv, flowId!, nodes, waitIdx, vars, text);
        return;
      }
      if (waitNode.variable) {
        vars[waitNode.variable] = text;
      }
      vars.last_customer_message = text;

      // Si el nodo captura datos directamente en la ficha del contacto CRM
      if (waitNode.crm_field && waitNode.crm_field !== 'none') {
        try {
          const contactId = await ensureContactForConversation(conv);
          const allowedCols = new Set([
            'full_name',
            'email',
            'company',
            'phone',
            'tax_id',
            'job_position',
            'address',
            'website',
          ]);
          const fieldLabels: Record<string, string> = {
            full_name: 'Nombre completo',
            email: 'Correo electrónico',
            company: 'Empresa',
            phone: 'Teléfono',
            tax_id: 'DNI / RUC',
            job_position: 'Cargo',
            address: 'Dirección',
            website: 'Sitio Web',
            custom: waitNode.field_name || waitNode.variable || 'Campo personalizado',
          };
          if (allowedCols.has(waitNode.crm_field)) {
            await db.query(
              `UPDATE crm_contacts SET ${waitNode.crm_field} = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2`,
              [text.slice(0, 180), contactId]
            );
            if (waitNode.crm_field === 'full_name') {
              await db.query(`UPDATE omnichannel_conversations SET contact_name = $1 WHERE id = $2`, [
                text.slice(0, 160),
                conv.id,
              ]);
              conv.contact_name = text.slice(0, 160);
              emitRealtimeEvent('conversation.update', { conversationId: conv.id });
            }
          } else if (waitNode.crm_field === 'custom') {
            const key = String(waitNode.field_name || waitNode.variable || 'dato').trim() || 'dato';
            const cRes = await db.query<{ custom_fields_json: any }>(
              `SELECT custom_fields_json FROM crm_contacts WHERE id = $1`,
              [contactId]
            );
            const cf = parseJsonObject(cRes.rows[0]?.custom_fields_json);
            cf[key] = text;
            await db.query(
              `UPDATE crm_contacts SET custom_fields_json = $1::jsonb, updated_at = CURRENT_TIMESTAMP WHERE id = $2`,
              [JSON.stringify(cf), contactId]
            );
          }
          await createSystemChatEvent(
            conv.id,
            'crm_contact_updated',
            `Dato guardado en CRM (${fieldLabels[waitNode.crm_field] || waitNode.crm_field}): ${text}`,
            { field: waitNode.crm_field, value: text, contact_id: contactId },
            'Bot CRM'
          );
          emitRealtimeEvent('conversation.update', { contactId, conversationId: conv.id });
        } catch (err) {
          console.error('[BOT-ENGINE] Error guardando dato CRM del cliente:', (err as Error).message);
        }
      }

      // Ramificación inteligente por botón / opción de lista / menú (soporta múltiples conexiones)
      const jumpTargets = resolveOptionJumpTargets(waitNode, text);
      if (jumpTargets.length > 0) {
        if (jumpTargets[0] === '__end__') {
          await db.query(
            `UPDATE bot_sessions SET state = 'completed', variables_json = $1::jsonb, updated_at = CURRENT_TIMESTAMP
             WHERE conversation_id = $2 AND flow_id = $3`,
            [JSON.stringify(vars), conversationId, flowId]
          );
          return;
        }
        // Ejecutar ramas secundarias conectadas al mismo botón
        for (const extraTarget of jumpTargets.slice(1)) {
          if (extraTarget === '__end__') continue;
          const extraIdx = nodes.findIndex((n) => n.id === extraTarget);
          if (extraIdx >= 0) {
            await executeBotNodesFromIndex(conv, flowId!, nodes, extraIdx, { ...vars }, text);
          }
        }
        const targetIdx = nodes.findIndex((n) => n.id === jumpTargets[0]);
        startIndex = targetIdx >= 0 ? targetIdx : waitIdx + 1;
      } else {
        const nodeTargets = getNodeOutgoingTargets(waitNode);
        if (nodeTargets.length > 0) {
          const targetIdx = nodes.findIndex((n) => n.id === nodeTargets[0]);
          startIndex = targetIdx >= 0 ? targetIdx : waitIdx + 1;
        } else {
          startIndex = waitIdx + 1;
        }
      }
    } else {
      startIndex = 0;
    }
  } else {
    // 4. Buscar flujo activo que coincida por canal y disparador
    const flowsRes = await db.query<BotFlowRecord>(
      `SELECT * FROM bot_flows
       WHERE is_active = true AND (channel = 'all' OR channel = $1)
       ORDER BY id ASC`,
      [conv.channel]
    );
    console.log(`[BOT-ENGINE] Conv #${conversationId} (${conv.channel}) texto="${text}" -> flujos activos: ${flowsRes.rowCount}`);
    if (flowsRes.rowCount === 0) return;

    const lower = normalizeBotMatch(text);
    let matchedFlow: BotFlowRecord | null = null;

    for (const f of flowsRes.rows) {
      if (f.trigger_type === 'always') {
        matchedFlow = f;
        break;
      }
      if (f.trigger_type === 'first_message') {
        const msgCountRes = await db.query<{ count: string }>(
          `SELECT COUNT(*) as count FROM omnichannel_messages WHERE conversation_id = $1 AND sender_type = 'contact'`,
          [conversationId]
        );
        if (Number(msgCountRes.rows[0]?.count || 0) <= 1) {
          matchedFlow = f;
          break;
        }
      }
      if (f.trigger_type === 'keyword') {
        let keywords = parseJsonArray<string>(f.trigger_keywords);
        if (keywords.length === 0 && typeof f.trigger_keywords === 'string') {
          keywords = f.trigger_keywords
            .split(',')
            .map((k) => k.trim())
            .filter(Boolean);
        }
        if (keywords.some((kw) => kw && lower.includes(normalizeBotMatch(String(kw))))) {
          matchedFlow = f;
          break;
        }
      }
    }

    if (!matchedFlow) {
      // Modo Conversacional Directo con IA (si existe un Agente IA activo para este canal)
      const aiHandled = await handleDirectAiConversation(conv, text);
      if (!aiHandled.handled) {
        console.log(`[BOT-ENGINE] Ningún flujo ni agente IA activo coincidió con "${text}"`);
      }
      return;
    }
    console.log(`[BOT-ENGINE] Ejecutando flujo #${matchedFlow.id} ("${matchedFlow.name}")`);
    flowId = matchedFlow.id;
    nodes = parseJsonArray<BotNode>(matchedFlow.nodes_json);
    vars = { last_customer_message: text };
    const entryIndexes = nodes
      .map((n, idx) => (n.is_entry ? idx : -1))
      .filter((idx) => idx >= 0);
    if (entryIndexes.length > 1) {
      for (const extraIdx of entryIndexes.slice(1)) {
        await executeBotNodesFromIndex(conv, flowId, nodes, extraIdx, { ...vars }, text);
      }
      startIndex = entryIndexes[0];
    } else if (entryIndexes.length === 1) {
      startIndex = entryIndexes[0];
    } else {
      startIndex = 0;
    }
  }

  if (!flowId || nodes.length === 0) return;
  await executeBotNodesFromIndex(conv, flowId, nodes, startIndex, vars, text);
}

async function executeBotNodesFromIndex(
  conv: any,
  flowId: number,
  nodes: BotNode[],
  startIndex: number,
  vars: Record<string, any>,
  text: string
): Promise<void> {
  const conversationId = conv.id;

  // 5. Ejecutar nodos con soporte de saltos/ramificación y seguimientos programados
  let finalState: 'active' | 'waiting_input' | 'waiting_followup' | 'paused_by_agent' | 'completed' = 'completed';
  let currentNodeId = '';
  let i = startIndex;
  let stepsExecuted = 0;

  while (i >= 0 && i < nodes.length && stepsExecuted < 40) {
    stepsExecuted++;
    const node = nodes[i];
    currentNodeId = node.id;
    let jumped = false;

    // Retraso anti-spam configurable por nodo (3s, 5s o 7s) antes de enviar respuesta
    const antiSpamSec = Math.max(0, Math.min(15, Number(node.reply_delay_sec || 0)));
    if (antiSpamSec > 0) {
      await new Promise((resolve) => setTimeout(resolve, antiSpamSec * 1000));
    }

    if (node.type === 'bot_says') {
      const msg = interpolateVars(node.text || '', vars, conv.contact_name);
      await dispatchBotOutboundMessage(conv, msg);
    } else if (node.type === 'interactive_buttons') {
      const bodyText = interpolateVars(node.text || 'Selecciona una opción:', vars, conv.contact_name);
      const btns = (node.buttons || []).slice(0, 3);
      const fallbackText =
        `${node.header_text ? `*${node.header_text}*\n` : ''}${bodyText}\n\n` +
        btns.map((b, idx) => `${idx + 1}. ${b.title}`).join('\n') +
        (node.footer_text ? `\n\n_${node.footer_text}_` : '');

      await dispatchBotOutboundMessage(conv, bodyText, {
        system_event_type: 'bot_buttons',
        system_event_meta: {
          header: node.header_text || '',
          footer: node.footer_text || '',
          buttons: btns.map((b, idx) => ({
            id: b.id || `btn_${idx + 1}`,
            title: String(b.title || `Opción ${idx + 1}`).slice(0, 20),
          })),
        },
        octuviaPayload: {
          type: 'interactive',
          interactive: {
            type: 'buttons',
            ...(node.header_text ? { header: String(node.header_text).slice(0, 60) } : {}),
            body: bodyText,
            ...(node.footer_text ? { footer: String(node.footer_text).slice(0, 60) } : {}),
            buttons: btns.map((b, idx) => ({
              id: b.id || `btn_${idx + 1}`,
              title: String(b.title || `Opción ${idx + 1}`).slice(0, 20),
            })),
          },
        },
      });
      finalState = 'waiting_input';
      break;
    } else if (node.type === 'interactive_list') {
      const bodyText = interpolateVars(node.text || 'Elige una opción de la lista:', vars, conv.contact_name);
      const rows = (node.buttons || []).slice(0, 10);

      await dispatchBotOutboundMessage(conv, bodyText, {
        system_event_type: 'bot_buttons',
        system_event_meta: {
          header: node.header_text || '',
          footer: node.footer_text || '',
          buttons: rows.map((r, idx) => ({
            id: r.id || `row_${idx + 1}`,
            title: String(r.title || `Opción ${idx + 1}`).slice(0, 24),
          })),
        },
        octuviaPayload: {
          type: 'interactive',
          interactive: {
            type: 'list',
            ...(node.header_text ? { header: String(node.header_text).slice(0, 60) } : {}),
            body: bodyText,
            ...(node.footer_text ? { footer: String(node.footer_text).slice(0, 60) } : {}),
            list: {
              button_text: String(node.list_button_label || 'Ver opciones').slice(0, 20),
              sections: [
                {
                  title: String(node.label || 'Opciones').slice(0, 24),
                  rows: rows.map((r, idx) => ({
                    id: r.id || `row_${idx + 1}`,
                    title: String(r.title || `Opción ${idx + 1}`).slice(0, 24),
                    ...(r.description ? { description: String(r.description).slice(0, 72) } : {}),
                  })),
                },
              ],
            },
          },
        },
      });
      finalState = 'waiting_input';
      break;
    } else if (node.type === 'cta_url_button') {
      const bodyText = interpolateVars(node.text || 'Abre el siguiente enlace:', vars, conv.contact_name);
      const url = interpolateVars(node.cta_url || '', vars, conv.contact_name);
      const label = String(node.cta_label || 'Abrir enlace').slice(0, 20);
      await dispatchBotOutboundMessage(conv, bodyText, {
        system_event_type: 'bot_cta',
        system_event_meta: {
          header: node.header_text || '',
          footer: node.footer_text || '',
          cta_label: label,
          cta_url: url,
        },
        octuviaPayload: {
          type: 'interactive',
          interactive: {
            type: 'cta_url',
            ...(node.header_text ? { header: String(node.header_text).slice(0, 60) } : {}),
            body: bodyText,
            ...(node.footer_text ? { footer: String(node.footer_text).slice(0, 60) } : {}),
            cta_url: {
              display_text: label,
              url,
            },
          },
        },
      });
    } else if (node.type === 'send_media') {
      const mType = node.media_type || 'image';
      const mUrl = interpolateVars(node.media_url || '', vars, conv.contact_name);
      const caption = interpolateVars(node.text || '', vars, conv.contact_name);
      await dispatchBotOutboundMessage(conv, caption || node.media_filename || `Archivo (${mType})`, {
        media_type: mType,
        media_url: mUrl,
        media_filename: node.media_filename || '',
        octuviaPayload: {
          type: mType,
          [mType]: {
            url: mUrl,
            ...(caption && mType !== 'audio' ? { caption } : {}),
            ...(mType === 'document' && node.media_filename ? { filename: node.media_filename } : {}),
          },
        },
      });
    } else if (node.type === 'octuvia_template') {
      const tplName = node.template_name || 'hello_world';
      const tplLang = node.template_lang || 'es';
      const params = (node.template_params || []).map((p) => interpolateVars(p, vars, conv.contact_name));
      await dispatchBotOutboundMessage(
        conv,
        `[Plantilla Octuvia: ${tplName}]${params.length ? ` (${params.join(', ')})` : ''}`,
        {
          octuviaPayload: {
            type: 'template',
            template: {
              name: tplName,
              language: tplLang,
              ...(params.length ? { body_parameters: params } : {}),
            },
          },
        }
      );
    } else if (node.type === 'octuvia_flow') {
      const bodyText = interpolateVars(node.text || 'Completa este formulario rápido:', vars, conv.contact_name);
      const flowCta = String(node.flow_cta || 'Abrir formulario').slice(0, 20);
      await dispatchBotOutboundMessage(conv, bodyText, {
        system_event_type: 'bot_flow',
        system_event_meta: {
          flow_id: node.flow_id || '',
          flow_cta: flowCta,
          flow_screen: node.flow_screen || '',
        },
        octuviaPayload: {
          type: 'interactive',
          interactive: {
            type: 'flow',
            body: bodyText,
            flow: {
              id: node.flow_id || '',
              cta: flowCta,
              ...(node.flow_screen ? { screen: node.flow_screen } : {}),
            },
          },
        },
      });
      finalState = 'waiting_input';
      break;
    } else if (node.type === 'send_location') {
      const name = node.location_name || 'Nuestra Oficina';
      const addr = node.location_address || '';
      const lat = Number(node.location_lat || 0);
      const lng = Number(node.location_lng || 0);
      await dispatchBotOutboundMessage(
        conv,
        `Ubicación: ${name}${addr ? ` — ${addr}` : ''} (https://maps.google.com/?q=${lat},${lng})`,
        {
          octuviaPayload: {
            type: 'location',
            location: { latitude: lat, longitude: lng, name, address: addr },
          },
        }
      );
    } else if (node.type === 'octuvia_webhook') {
      const url = interpolateVars(node.webhook_url || '', vars, conv.contact_name);
      if (url) {
        try {
          const method = node.webhook_method || 'POST';
          const resp = await fetch(url, {
            method,
            headers: { 'Content-Type': 'application/json' },
            ...(method === 'POST'
              ? {
                  body: JSON.stringify({
                    conversation_id: conv.id,
                    contact_name: conv.contact_name,
                    contact_handle: conv.contact_handle,
                    channel: conv.channel,
                    variables: vars,
                  }),
                }
              : {}),
          });
          vars.last_webhook_status = resp.status;
        } catch {
          vars.last_webhook_status = 0;
        }
      }
    } else if (node.type === 'menu_options') {
      const opts = (node.options || []).map((opt, idx) => `${idx + 1}. ${opt}`).join('\n');
      const fullText = `${interpolateVars(node.text || 'Selecciona una opción:', vars, conv.contact_name)}\n\n${opts}`;
      await dispatchBotOutboundMessage(conv, fullText);
      finalState = 'waiting_input';
      break;
    } else if (node.type === 'customer_says') {
      if (node.text && node.text.trim()) {
        await dispatchBotOutboundMessage(conv, interpolateVars(node.text, vars, conv.contact_name));
      }
      finalState = 'waiting_input';
      break;
    } else if (node.type === 'decision_box') {
      const targetVal = normalizeBotMatch(String(vars[node.variable || 'last_customer_message'] || text));
      const cmp = normalizeBotMatch(String(node.value || ''));
      let passed = false;
      if (node.condition === 'equals') passed = targetVal === cmp;
      else if (node.condition === 'starts_with') passed = targetVal.startsWith(cmp);
      else if (node.condition === 'not_empty') passed = targetVal.length > 0;
      else passed = targetVal.includes(cmp);
      vars[`decision_${node.id}`] = passed;

      const branchTarget = passed ? node.true_node_id : node.false_node_id;
      if (branchTarget === '__end__') {
        finalState = 'completed';
        break;
      }
      if (branchTarget) {
        const targetIdx = nodes.findIndex((n) => n.id === branchTarget);
        if (targetIdx >= 0) {
          i = targetIdx;
          jumped = true;
        }
      }
    } else if (node.type === 'wait_followup') {
      const delayMs = computeFollowupDelayMs(node.delay_amount, node.delay_unit);
      const runAt = new Date(Date.now() + delayMs);
      const cancelOnReply = node.cancel_on_reply !== false;
      const nextTarget = node.next_node_id || (nodes[i + 1]?.id || '');

      await db.query(
        `INSERT INTO bot_scheduled_followups
           (conversation_id, flow_id, node_id, next_node_id, variables_json, followup_text, cancel_on_reply, run_at, status)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, 'pending')`,
        [
          conversationId,
          flowId,
          node.id,
          nextTarget,
          JSON.stringify(vars),
          node.text || '',
          cancelOnReply,
          runAt.toISOString(),
        ]
      );

      await createSystemChatEvent(
        conversationId,
        'bot_followup_scheduled',
        `Seguimiento automático programado en ${formatDelayLabel(node.delay_amount, node.delay_unit)}${cancelOnReply ? ' (se cancela si el cliente responde)' : ''}`,
        { run_at: runAt.toISOString(), node_id: node.id },
        'Bot Seguimiento'
      );

      finalState = 'waiting_followup';
      break;
    } else if (node.type === 'create_ticket') {
      const code = await generateNextTicketCode();
      const contactId = await ensureContactForConversation(conv);
      const subject = interpolateVars(
        node.ticket_subject || `Solicitud de ${conv.contact_name}`,
        vars,
        conv.contact_name
      );
      const desc = String(vars.last_customer_message || text);
      const tIns = await db.query<any>(
        `INSERT INTO crm_tickets
           (ticket_code, subject, description, category, priority, status, source_channel, conversation_id, contact_id, created_by_name, sla_due_at)
         VALUES ($1, $2, $3, $4, $5, 'open', $6, $7, $8, 'Bot CRM', CURRENT_TIMESTAMP + INTERVAL '24 hours')
         RETURNING *`,
        [
          code,
          subject,
          desc,
          node.ticket_category || 'Soporte',
          node.ticket_priority || 'medium',
          conv.channel,
          conv.id,
          contactId,
        ]
      );
      const createdTicket = tIns.rows[0];
      await createSystemChatEvent(
        conv.id,
        'ticket_created',
        `Ticket ${code} creado automáticamente por el Bot`,
        {
          ticket_id: createdTicket.id,
          ticket_code: createdTicket.ticket_code,
          subject: createdTicket.subject,
          description: createdTicket.description,
          category: createdTicket.category,
          priority: createdTicket.priority,
          source_channel: createdTicket.source_channel,
          customer_name: conv.contact_name,
        },
        'Bot CRM'
      );
      emitRealtimeEvent('ticket.updated', { ticket: createdTicket });
    } else if (node.type === 'assign_agent') {
      if (node.text) {
        await dispatchBotOutboundMessage(conv, interpolateVars(node.text, vars, conv.contact_name));
      }
      if (node.assigned_user_id) {
        await db.query(`UPDATE omnichannel_conversations SET assigned_user_id = $1 WHERE id = $2`, [
          node.assigned_user_id,
          conv.id,
        ]);
      }
      if (node.pause_bot !== false) {
        await db.query(`UPDATE omnichannel_conversations SET bot_enabled = false WHERE id = $1`, [conv.id]);
        finalState = 'paused_by_agent';
      }
      await createSystemChatEvent(
        conv.id,
        'bot_handoff',
        'Conversación transferida a un asesor humano (Bot pausado)',
        { assigned_user_id: node.assigned_user_id || null },
        'Bot CRM'
      );
      emitRealtimeEvent('conversation.update', { conversationId: conv.id });
      if (finalState === 'paused_by_agent') break;
    } else if (node.type === 'add_tag' && node.tag_name) {
      const currentTags = parseJsonArray<string>(conv.tags_json);
      if (!currentTags.includes(node.tag_name)) {
        currentTags.push(node.tag_name);
        await db.query(`UPDATE omnichannel_conversations SET tags_json = $1::jsonb WHERE id = $2`, [
          JSON.stringify(currentTags),
          conv.id,
        ]);
        emitRealtimeEvent('conversation.update', { conversationId: conv.id });
      }
    } else if (node.type === 'move_pipeline') {
      const stageRes = await db.query<{ id: number; name: string }>(
        `SELECT id, name FROM crm_pipeline_stages WHERE slug = $1 OR name = $1 ORDER BY sort_order ASC LIMIT 1`,
        [node.stage_slug || 'new']
      );
      const fallbackStage =
        stageRes.rowCount > 0
          ? stageRes.rows[0]
          : (await db.query<{ id: number; name: string }>(`SELECT id, name FROM crm_pipeline_stages ORDER BY sort_order ASC LIMIT 1`)).rows[0];

      if (fallbackStage) {
        const contactId = await ensureContactForConversation(conv);
        const existingDeal = await db.query<{ id: number }>(
          `SELECT id FROM crm_deals WHERE conversation_id = $1 AND status = 'open' LIMIT 1`,
          [conv.id]
        );
        if (existingDeal.rowCount > 0) {
          await db.query(`UPDATE crm_deals SET stage_id = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2`, [
            fallbackStage.id,
            existingDeal.rows[0].id,
          ]);
        } else {
          await db.query(
            `INSERT INTO crm_deals (title, contact_id, conversation_id, stage_id, amount)
             VALUES ($1, $2, $3, $4, $5)`,
            [`Oportunidad • ${conv.contact_name}`, contactId, conv.id, fallbackStage.id, Number(node.deal_amount || 0)]
          );
        }
        await createSystemChatEvent(
          conv.id,
          'deal_updated',
          `Lead movido a etapa "${fallbackStage.name}" en el CRM`,
          { stage: fallbackStage.name },
          'Bot CRM'
        );
        emitRealtimeEvent('deal.updated', { conversationId: conv.id });
      }
    } else if (node.type === 'custom_field' && node.field_name) {
      const contactId = await ensureContactForConversation(conv);
      const cRes = await db.query<{ custom_fields_json: any }>(`SELECT custom_fields_json FROM crm_contacts WHERE id = $1`, [
        contactId,
      ]);
      const cf = parseJsonObject(cRes.rows[0]?.custom_fields_json);
      cf[node.field_name] = vars[node.variable || 'last_customer_message'] || text;
      await db.query(`UPDATE crm_contacts SET custom_fields_json = $1::jsonb, updated_at = CURRENT_TIMESTAMP WHERE id = $2`, [
        JSON.stringify(cf),
        contactId,
      ]);
    } else if (node.type === 'ai_agent') {
      const aiRes = await handleDirectAiConversation(
        conv,
        text,
        node.ai_agent_id || undefined,
        node.ai_instructions,
        node.ai_kb_ids
      );
      if (aiRes.handoffTriggered) {
        finalState = 'paused_by_agent';
        break;
      }
      if (node.ai_keep_conversing !== false) {
        finalState = 'waiting_input';
        currentNodeId = node.id;
        break;
      }
    } else if (node.type === 'end_connection') {
      if (node.text) {
        await dispatchBotOutboundMessage(conv, interpolateVars(node.text, vars, conv.contact_name));
      }
      if (node.trigger_survey) {
        await triggerActiveSurveyForConversation(conv.id);
      }
      finalState = 'completed';
      break;
    }

    // Salto explícito / múltiples conexiones al finalizar el paso
    const graphMode = hasExplicitGraphEdges(nodes);
    const outgoingTargets = getNodeOutgoingTargets(node);
    if (!jumped && outgoingTargets.length > 0) {
      if (outgoingTargets[0] === '__end__') {
        finalState = 'completed';
        break;
      }
      // Ejecutar destinos adicionales conectados en paralelo desde el mismo nodo
      for (const extraTarget of outgoingTargets.slice(1)) {
        if (extraTarget === '__end__') continue;
        const extraIdx = nodes.findIndex((n) => n.id === extraTarget);
        if (extraIdx >= 0) {
          await executeBotNodesFromIndex(conv, flowId, nodes, extraIdx, { ...vars }, text);
        }
      }
      const nextIdx = nodes.findIndex((n) => n.id === outgoingTargets[0]);
      if (nextIdx >= 0) {
        i = nextIdx;
        jumped = true;
      }
    } else if (!jumped && graphMode) {
      // En modo grafo visual con conectores explícitos, si el nodo no tiene conector de salida, la rama termina aquí
      finalState = 'completed';
      break;
    }

    if (!jumped) {
      i++;
    }
  }

  // 6. Guardar/actualizar sesión del bot
  await db.query(
    `INSERT INTO bot_sessions (conversation_id, flow_id, current_node_id, state, variables_json, updated_at)
     VALUES ($1, $2, $3, $4, $5::jsonb, CURRENT_TIMESTAMP)
     ON CONFLICT (conversation_id, flow_id) DO UPDATE SET
       current_node_id = EXCLUDED.current_node_id,
       state = EXCLUDED.state,
       variables_json = EXCLUDED.variables_json,
       updated_at = CURRENT_TIMESTAMP`,
    [conversationId, flowId, currentNodeId, finalState, JSON.stringify(vars)]
  );
}

let followupSchedulerStarted = false;

/**
 * Procesa seguimientos automáticos vencidos en segundo plano (cada 30 segundos).
 */
export async function processDueBotFollowups(): Promise<void> {
  try {
    const dueRes = await db.query<any>(
      `SELECT id FROM bot_scheduled_followups
       WHERE status = 'pending' AND run_at <= CURRENT_TIMESTAMP
       ORDER BY run_at ASC LIMIT 20`
    );
    if (dueRes.rowCount === 0) return;

    for (const row of dueRes.rows) {
      const claimed = await db.query<any>(
        `UPDATE bot_scheduled_followups
         SET status = 'executed', executed_at = CURRENT_TIMESTAMP
         WHERE id = $1 AND status = 'pending'
         RETURNING *`,
        [row.id]
      );
      if (claimed.rowCount === 0) continue;
      const job = claimed.rows[0];

      try {
        const convRes = await db.query<any>(
          `SELECT id, channel, contact_name, contact_handle, avatar_url, bot_enabled, tags_json, octuvia_conversation_id
           FROM omnichannel_conversations WHERE id = $1`,
          [job.conversation_id]
        );
        if (convRes.rowCount === 0 || convRes.rows[0].bot_enabled === false) continue;
        const conv = convRes.rows[0];

        const flowRes = await db.query<BotFlowRecord>(
          `SELECT * FROM bot_flows WHERE id = $1 AND is_active = true`,
          [job.flow_id]
        );
        if (flowRes.rowCount === 0) continue;

        const nodes = parseJsonArray<BotNode>(flowRes.rows[0].nodes_json);
        const vars = parseJsonObject(job.variables_json);

        if (job.followup_text && String(job.followup_text).trim()) {
          await dispatchBotOutboundMessage(
            conv,
            interpolateVars(String(job.followup_text), vars, conv.contact_name)
          );
        }

        if (job.next_node_id && job.next_node_id !== '__end__') {
          const nextIdx = nodes.findIndex((n) => n.id === job.next_node_id);
          if (nextIdx >= 0) {
            await executeBotNodesFromIndex(conv, job.flow_id, nodes, nextIdx, vars, '');
          }
        }
      } catch (err) {
        console.error(`[BOT-FOLLOWUP] Error ejecutando seguimiento #${job.id}:`, (err as Error).message);
      }
    }
  } catch {
    // ignore transient db errors
  }
}

export function startBotFollowupScheduler(): void {
  if (followupSchedulerStarted) return;
  followupSchedulerStarted = true;
  setInterval(() => {
    void processDueBotFollowups();
  }, 30000);
  console.log('[BOT-FOLLOWUP] Programador de seguimientos automáticos activo (cada 30s).');
}

/**
 * Envía automáticamente la encuesta activa configurada al cierre de una conversación/ticket.
 */
export async function triggerActiveSurveyForConversation(conversationId: number, specificSurveyId?: number): Promise<boolean> {
  const convRes = await db.query<any>(
    `SELECT id, channel, contact_name, contact_handle, avatar_url FROM omnichannel_conversations WHERE id = $1`,
    [conversationId]
  );
  if (convRes.rowCount === 0) return false;
  const conv = convRes.rows[0];

  const surveyRes = specificSurveyId
    ? await db.query<any>(`SELECT * FROM crm_surveys WHERE id = $1 LIMIT 1`, [specificSurveyId])
    : await db.query<any>(`SELECT * FROM crm_surveys WHERE is_active = true ORDER BY trigger_on_close DESC, id ASC LIMIT 1`);
  if (surveyRes.rowCount === 0) return false;

  const survey = surveyRes.rows[0];
  const contactId = await ensureContactForConversation(conv);

  await db.query(
    `INSERT INTO crm_survey_responses (survey_id, conversation_id, contact_id, status)
     VALUES ($1, $2, $3, 'sent')`,
    [survey.id, conv.id, contactId]
  );

  await dispatchBotOutboundMessage(
    conv,
    `${survey.question_text}\n\nResponde con un número del 1 al 10 (y un comentario opcional).`
  );
  emitRealtimeEvent('survey.updated', { surveyId: survey.id, conversationId: conv.id });
  return true;
}

export interface SimulatedMessage {
  sender: 'customer' | 'bot' | 'system';
  text: string;
  nodeType?: string;
  header?: string;
  footer?: string;
  buttons?: Array<{ id: string; title: string; description?: string }>;
  listLabel?: string;
  cta?: { label: string; url: string };
  media?: { type: string; url: string; filename?: string };
  location?: { name: string; address?: string; lat?: string; lng?: string };
  template?: { name: string; lang: string };
  flow?: { id: string; cta: string };
}

/**
 * Simulador en seco (sin escribir en DB) para probar flujos desde el Bot Builder UI.
 */
export function simulateBotNodes(
  nodes: BotNode[],
  customerMessages: string[]
): SimulatedMessage[] {
  const transcript: SimulatedMessage[] = [];
  const vars: Record<string, any> = {};
  let msgCursor = 0;

  if (customerMessages.length > 0) {
    transcript.push({ sender: 'customer', text: customerMessages[0] });
    vars.last_customer_message = customerMessages[0];
    msgCursor = 1;
  }

  let i = 0;
  let steps = 0;
  while (i >= 0 && i < nodes.length && steps < 40) {
    steps++;
    const node = nodes[i];
    let jumped = false;

    if (node.type === 'bot_says') {
      transcript.push({
        sender: 'bot',
        text: interpolateVars(node.text || '(Mensaje vacío)', vars, 'Cliente Demo'),
        nodeType: node.type,
      });
    } else if (node.type === 'interactive_buttons') {
      const btns = (node.buttons || []).slice(0, 3);
      transcript.push({
        sender: 'bot',
        text: interpolateVars(node.text || 'Elige una opción:', vars, 'Cliente Demo'),
        header: node.header_text || '',
        footer: node.footer_text || '',
        buttons: btns,
        nodeType: node.type,
      });
      if (msgCursor < customerMessages.length) {
        const reply = customerMessages[msgCursor++];
        transcript.push({ sender: 'customer', text: reply });
        if (node.variable) vars[node.variable] = reply;
        vars.last_customer_message = reply;
        const jumpTarget = resolveOptionJumpTarget(node, reply);
        if (jumpTarget === '__end__') break;
        if (jumpTarget) {
          const idx = nodes.findIndex((n) => n.id === jumpTarget);
          if (idx >= 0) {
            i = idx;
            jumped = true;
          }
        }
      } else {
        transcript.push({ sender: 'system', text: 'Haz clic en un botón arriba o escribe una respuesta...', nodeType: node.type });
        break;
      }
    } else if (node.type === 'interactive_list') {
      const rows = (node.buttons || []).slice(0, 10);
      transcript.push({
        sender: 'bot',
        text: interpolateVars(node.text || 'Selecciona de la lista:', vars, 'Cliente Demo'),
        header: node.header_text || '',
        footer: node.footer_text || '',
        listLabel: node.list_button_label || 'Ver opciones',
        buttons: rows,
        nodeType: node.type,
      });
      if (msgCursor < customerMessages.length) {
        const reply = customerMessages[msgCursor++];
        transcript.push({ sender: 'customer', text: reply });
        if (node.variable) vars[node.variable] = reply;
        vars.last_customer_message = reply;
        const jumpTarget = resolveOptionJumpTarget(node, reply);
        if (jumpTarget === '__end__') break;
        if (jumpTarget) {
          const idx = nodes.findIndex((n) => n.id === jumpTarget);
          if (idx >= 0) {
            i = idx;
            jumped = true;
          }
        }
      } else {
        transcript.push({ sender: 'system', text: 'Haz clic en una opción de la lista o escribe...', nodeType: node.type });
        break;
      }
    } else if (node.type === 'cta_url_button') {
      transcript.push({
        sender: 'bot',
        text: interpolateVars(node.text || 'Abre el siguiente enlace:', vars, 'Cliente Demo'),
        header: node.header_text || '',
        footer: node.footer_text || '',
        cta: { label: node.cta_label || 'Abrir enlace', url: node.cta_url || '#' },
        nodeType: node.type,
      });
    } else if (node.type === 'send_media') {
      transcript.push({
        sender: 'bot',
        text: interpolateVars(node.text || '', vars, 'Cliente Demo'),
        media: {
          type: node.media_type || 'image',
          url: node.media_url || '',
          filename: node.media_filename || 'archivo',
        },
        nodeType: node.type,
      });
    } else if (node.type === 'octuvia_template') {
      transcript.push({
        sender: 'bot',
        text: `Plantilla aprobada con parámetros: ${(node.template_params || []).join(', ') || 'ninguno'}`,
        template: { name: node.template_name || 'sin_nombre', lang: node.template_lang || 'es' },
        nodeType: node.type,
      });
    } else if (node.type === 'octuvia_flow') {
      transcript.push({
        sender: 'bot',
        text: interpolateVars(node.text || 'Completa este formulario:', vars, 'Cliente Demo'),
        flow: { id: node.flow_id || 'FLOW_ID', cta: node.flow_cta || 'Abrir formulario' },
        nodeType: node.type,
      });
    } else if (node.type === 'send_location') {
      transcript.push({
        sender: 'bot',
        text: node.location_address || '',
        location: {
          name: node.location_name || 'Ubicación',
          address: node.location_address || '',
          lat: node.location_lat || '0',
          lng: node.location_lng || '0',
        },
        nodeType: node.type,
      });
    } else if (node.type === 'octuvia_webhook') {
      transcript.push({
        sender: 'system',
        text: `Webhook ${node.webhook_method || 'POST'} -> ${node.webhook_url || '(sin URL)'}`,
        nodeType: node.type,
      });
    } else if (node.type === 'menu_options') {
      const opts = (node.options || []).map((o, idx) => ({ id: `opt_${idx + 1}`, title: `${idx + 1}. ${o}` }));
      transcript.push({
        sender: 'bot',
        text: interpolateVars(node.text || 'Opciones:', vars, 'Cliente Demo'),
        buttons: opts,
        nodeType: node.type,
      });
      if (msgCursor < customerMessages.length) {
        const reply = customerMessages[msgCursor++];
        transcript.push({ sender: 'customer', text: reply });
        if (node.variable) vars[node.variable] = reply;
        vars.last_customer_message = reply;
        const jumpTarget = resolveOptionJumpTarget(node, reply);
        if (jumpTarget === '__end__') break;
        if (jumpTarget) {
          const idx = nodes.findIndex((n) => n.id === jumpTarget);
          if (idx >= 0) {
            i = idx;
            jumped = true;
          }
        }
      } else {
        transcript.push({ sender: 'system', text: 'Esperando selección del cliente...', nodeType: node.type });
        break;
      }
    } else if (node.type === 'customer_says') {
      if (msgCursor < customerMessages.length) {
        const reply = customerMessages[msgCursor++];
        transcript.push({ sender: 'customer', text: reply });
        if (node.variable) vars[node.variable] = reply;
        vars.last_customer_message = reply;
      } else {
        transcript.push({ sender: 'system', text: `Esperando respuesta (${node.variable || 'entrada'})...`, nodeType: node.type });
        break;
      }
    } else if (node.type === 'decision_box') {
      const val = normalizeBotMatch(String(vars[node.variable || 'last_customer_message'] || ''));
      const cmp = normalizeBotMatch(String(node.value || ''));
      let passed = false;
      if (node.condition === 'equals') passed = val === cmp;
      else if (node.condition === 'starts_with') passed = val.startsWith(cmp);
      else if (node.condition === 'not_empty') passed = val.length > 0;
      else passed = val.includes(cmp);
      transcript.push({
        sender: 'system',
        text: `Decisión "${node.label}": ${passed ? 'COINCIDE (Rama SI)' : 'NO COINCIDE (Rama NO)'} ("${node.value || ''}")`,
        nodeType: node.type,
      });
      const branchTarget = passed ? node.true_node_id : node.false_node_id;
      if (branchTarget === '__end__') break;
      if (branchTarget) {
        const idx = nodes.findIndex((n) => n.id === branchTarget);
        if (idx >= 0) {
          i = idx;
          jumped = true;
        }
      }
    } else if (node.type === 'wait_followup') {
      transcript.push({
        sender: 'system',
        text: `Espera automática: ${formatDelayLabel(node.delay_amount, node.delay_unit)}${node.cancel_on_reply !== false ? ' (se cancela si el cliente responde)' : ''}`,
        nodeType: node.type,
      });
      if (node.text) {
        transcript.push({
          sender: 'bot',
          text: interpolateVars(node.text, vars, 'Cliente Demo'),
          nodeType: node.type,
        });
      }
    } else if (node.type === 'create_ticket') {
      transcript.push({
        sender: 'system',
        text: `Acción: Se creará Ticket [${node.ticket_priority || 'medium'}] — ${node.ticket_subject || 'Soporte'}`,
        nodeType: node.type,
      });
    } else if (node.type === 'assign_agent') {
      if (node.text) {
        transcript.push({ sender: 'bot', text: interpolateVars(node.text, vars, 'Cliente Demo'), nodeType: node.type });
      }
      transcript.push({
        sender: 'system',
        text: `Acción: Asignado a asesor humano${node.pause_bot !== false ? ' (Bot pausado)' : ''}`,
        nodeType: node.type,
      });
    } else if (node.type === 'add_tag') {
      transcript.push({
        sender: 'system',
        text: `Acción: Etiqueta aplicada "${node.tag_name || 'Sin nombre'}"`,
        nodeType: node.type,
      });
    } else if (node.type === 'move_pipeline') {
      transcript.push({
        sender: 'system',
        text: `Acción: Lead movido a etapa "${node.stage_slug || 'new'}" en CRM`,
        nodeType: node.type,
      });
    } else if (node.type === 'custom_field') {
      transcript.push({
        sender: 'system',
        text: `Acción: Campo "${node.field_name || 'campo'}" guardado en ficha del contacto`,
        nodeType: node.type,
      });
    } else if (node.type === 'ai_agent') {
      transcript.push({
        sender: 'bot',
        text: `[Agente IA Conversacional activo] Responderá usando la Base de Conocimientos${
          node.ai_instructions ? ` (${node.ai_instructions.slice(0, 90)})` : ''
        }.`,
        nodeType: node.type,
      });
      if (node.ai_keep_conversing !== false) {
        break;
      }
    } else if (node.type === 'end_connection') {
      if (node.text) {
        transcript.push({ sender: 'bot', text: interpolateVars(node.text, vars, 'Cliente Demo'), nodeType: node.type });
      }
      transcript.push({
        sender: 'system',
        text: `Fin del flujo${node.trigger_survey ? ' + Envío automático de Encuesta' : ''}`,
        nodeType: node.type,
      });
      break;
    }

    if (!jumped && node.next_node_id) {
      if (node.next_node_id === '__end__') break;
      const idx = nodes.findIndex((n) => n.id === node.next_node_id);
      if (idx >= 0) {
        i = idx;
        jumped = true;
      }
    }
    if (!jumped) i++;
  }

  return transcript;
}
