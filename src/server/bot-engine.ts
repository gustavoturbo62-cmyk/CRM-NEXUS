import { db } from './db';
import { emitRealtimeEvent } from './realtime';
import { sendWhatsAppQrDirectMessage } from './whatsapp-qr-service';
import { sendFacebookMessage } from './facebook-service';
import { sendInstagramMessage } from './instagram-service';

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
  | 'create_ticket'
  | 'assign_agent'
  | 'add_tag'
  | 'move_pipeline'
  | 'custom_field'
  | 'end_connection';

export interface BotButtonOption {
  id: string;
  title: string;
  description?: string;
}

export interface BotNode {
  id: string;
  type: BotNodeType;
  label: string;
  text?: string;
  header_text?: string;
  footer_text?: string;
  variable?: string;
  placeholder?: string;
  options?: string[];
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

/**
 * Punto de entrada principal: se llama cuando llega un mensaje real de un contacto.
 */
export async function handleIncomingMessageForBot(
  conversationId: number,
  incomingText: string
): Promise<void> {
  const text = String(incomingText || '').trim();
  if (!text) return;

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
      if (waitNode.variable) {
        vars[waitNode.variable] = text;
      }
      vars.last_customer_message = text;
      startIndex = waitIdx + 1;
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

    const normalize = (s: string) =>
      String(s || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim();
    const lower = normalize(text);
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
        if (keywords.some((kw) => kw && lower.includes(normalize(String(kw))))) {
          matchedFlow = f;
          break;
        }
      }
    }

    if (!matchedFlow) {
      console.log(`[BOT-ENGINE] Ningún flujo activo coincidió con "${text}"`);
      return;
    }
    console.log(`[BOT-ENGINE] Ejecutando flujo #${matchedFlow.id} ("${matchedFlow.name}")`);
    flowId = matchedFlow.id;
    nodes = parseJsonArray<BotNode>(matchedFlow.nodes_json);
    vars = { last_customer_message: text };
    startIndex = 0;
  }

  if (!flowId || nodes.length === 0) return;

  // 5. Ejecutar nodos en secuencia
  let finalState: 'active' | 'waiting_input' | 'paused_by_agent' | 'completed' = 'completed';
  let currentNodeId = '';

  for (let i = startIndex; i < nodes.length; i++) {
    const node = nodes[i];
    currentNodeId = node.id;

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
      finalState = 'waiting_input';
      break;
    } else if (node.type === 'decision_box') {
      const targetVal = String(vars[node.variable || 'last_customer_message'] || text).toLowerCase();
      const cmp = String(node.value || '').toLowerCase();
      let passed = false;
      if (node.condition === 'equals') passed = targetVal === cmp;
      else if (node.condition === 'starts_with') passed = targetVal.startsWith(cmp);
      else if (node.condition === 'not_empty') passed = targetVal.length > 0;
      else passed = targetVal.includes(cmp);
      vars[`decision_${node.id}`] = passed;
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

  for (const node of nodes) {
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
      const val = String(vars[node.variable || 'last_customer_message'] || '').toLowerCase();
      const cmp = String(node.value || '').toLowerCase();
      const passed = node.condition === 'equals' ? val === cmp : val.includes(cmp);
      transcript.push({
        sender: 'system',
        text: `Decisión "${node.label}": ${passed ? 'COINCIDE' : 'NO COINCIDE'} ("${node.value || ''}")`,
        nodeType: node.type,
      });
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
  }

  return transcript;
}
