import { Router, Response } from 'express';
import { db } from './db';
import { requireAuth, AuthenticatedRequest } from './auth';
import { emitRealtimeEvent } from './realtime';
import {
  BotNode,
  createSystemChatEvent,
  generateNextTicketCode,
  parseJsonArray,
  simulateBotNodes,
  triggerActiveSurveyForConversation,
} from './bot-engine';
import {
  extractTextFromUploadedFile,
  ingestKnowledgeDocument,
  reindexKnowledgeBaseEmbeddings,
  retrieveRelevantContext,
} from './knowledge-service';
import {
  generateConversationalAiReply,
  getAiAgentById,
} from './ai-agent-service';
import { getAiProviderConfig } from './ai-provider';

export const crmRouter = Router();

// ============================================================================
// 1. CHATBOT BUILDER API (/api/bots)
// ============================================================================
crmRouter.get('/api/bots', requireAuth, async (_req: AuthenticatedRequest, res: Response) => {
  try {
    const result = await db.query(`SELECT * FROM bot_flows ORDER BY id ASC`);
    res.json({ flows: result.rows });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

crmRouter.post('/api/bots', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const {
      name,
      description = '',
      channel = 'all',
      trigger_type = 'keyword',
      trigger_keywords = [],
      is_active = false,
      nodes_json = [],
    } = req.body || {};

    if (!name || !String(name).trim()) {
      res.status(400).json({ error: 'El nombre del flujo es obligatorio.' });
      return;
    }

    const ins = await db.query(
      `INSERT INTO bot_flows (name, description, channel, trigger_type, trigger_keywords, is_active, nodes_json)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7::jsonb)
       RETURNING *`,
      [
        String(name).trim(),
        String(description),
        String(channel),
        String(trigger_type),
        JSON.stringify(Array.isArray(trigger_keywords) ? trigger_keywords : []),
        Boolean(is_active),
        JSON.stringify(Array.isArray(nodes_json) ? nodes_json : []),
      ]
    );
    emitRealtimeEvent('bot.updated', { flowId: ins.rows[0].id });
    res.status(201).json({ flow: ins.rows[0] });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

crmRouter.put('/api/bots/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    const { name, description, channel, trigger_type, trigger_keywords, is_active, nodes_json } = req.body || {};
    const existing = await db.query(`SELECT * FROM bot_flows WHERE id = $1`, [id]);
    if (existing.rowCount === 0) {
      res.status(404).json({ error: 'Flujo de bot no encontrado.' });
      return;
    }
    const cur = existing.rows[0];
    const upd = await db.query(
      `UPDATE bot_flows
       SET name = $1,
           description = $2,
           channel = $3,
           trigger_type = $4,
           trigger_keywords = $5::jsonb,
           is_active = $6,
           nodes_json = $7::jsonb,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $8
       RETURNING *`,
      [
        name !== undefined ? String(name).trim() : cur.name,
        description !== undefined ? String(description) : cur.description,
        channel !== undefined ? String(channel) : cur.channel,
        trigger_type !== undefined ? String(trigger_type) : cur.trigger_type,
        JSON.stringify(trigger_keywords !== undefined ? trigger_keywords : parseJsonArray(cur.trigger_keywords)),
        is_active !== undefined ? Boolean(is_active) : cur.is_active,
        JSON.stringify(nodes_json !== undefined ? nodes_json : parseJsonArray(cur.nodes_json)),
        id,
      ]
    );
    emitRealtimeEvent('bot.updated', { flowId: id });
    res.json({ flow: upd.rows[0] });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

crmRouter.delete('/api/bots/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    await db.query(`DELETE FROM bot_flows WHERE id = $1`, [id]);
    emitRealtimeEvent('bot.updated', { flowId: id, deleted: true });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

crmRouter.post('/api/bots/:id/simulate', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    const { messages = [], nodes_json } = req.body || {};
    let nodes: BotNode[] = [];
    if (Array.isArray(nodes_json)) {
      nodes = nodes_json;
    } else {
      const flowRes = await db.query(`SELECT nodes_json FROM bot_flows WHERE id = $1`, [id]);
      if (flowRes.rowCount === 0) {
        res.status(404).json({ error: 'Flujo no encontrado.' });
        return;
      }
      nodes = parseJsonArray<BotNode>(flowRes.rows[0].nodes_json);
    }
    const transcript = simulateBotNodes(
      nodes,
      Array.isArray(messages) ? messages.map((m) => String(m)) : ['Hola']
    );
    res.json({ transcript });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// Toggle Bot Activo / Pausado en una conversación del Inbox
crmRouter.put(
  '/api/inbox/conversations/:id/bot-toggle',
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const convId = Number(req.params.id);
      const { bot_enabled } = req.body || {};
      const enabled = Boolean(bot_enabled);
      const userId = req.user?.userId || null;

      const upd = await db.query(
        `UPDATE omnichannel_conversations
         SET bot_enabled = $1, bot_paused_by = $2, updated_at = CURRENT_TIMESTAMP
         WHERE id = $3
         RETURNING *`,
        [enabled, enabled ? null : userId, convId]
      );

      await createSystemChatEvent(
        convId,
        'bot_handoff',
        enabled
          ? 'Bot reactivado en esta conversación'
          : 'Bot pausado — Asesor humano tomó el control de la conversación',
        { bot_enabled: enabled, user_id: userId },
        'Control Bot'
      );

      const updatedConv = upd.rows[0] || null;
      emitRealtimeEvent('conversation.update', {
        conversationId: convId,
        bot_enabled: enabled,
        conversation: updatedConv,
      });
      res.json({ ok: true, bot_enabled: enabled, conversation: updatedConv });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  }
);

// ============================================================================
// 2. CRM PIPELINE KANBAN & CONTACTOS 360° (/api/crm/*)
// ============================================================================
crmRouter.get('/api/crm/overview', requireAuth, async (_req: AuthenticatedRequest, res: Response) => {
  try {
    const [stagesRes, dealsRes, contactsRes, usersRes] = await Promise.all([
      db.query(`SELECT * FROM crm_pipeline_stages ORDER BY sort_order ASC, id ASC`),
      db.query(
        `SELECT d.*, c.full_name as contact_name, c.company as contact_company, c.avatar_url as contact_avatar,
                u.full_name as assigned_name, u.avatar_url as assigned_avatar
         FROM crm_deals d
         LEFT JOIN crm_contacts c ON c.id = d.contact_id
         LEFT JOIN users u ON u.id = d.assigned_user_id
         ORDER BY d.updated_at DESC, d.id DESC`
      ),
      db.query(
        `SELECT * FROM crm_contacts WHERE is_archived = false ORDER BY updated_at DESC, id DESC`
      ),
      db.query(`SELECT id, full_name, email, avatar_url, job_title FROM users WHERE status = 'active' ORDER BY id ASC`),
    ]);

    res.json({
      stages: stagesRes.rows,
      deals: dealsRes.rows,
      contacts: contactsRes.rows,
      users: usersRes.rows,
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

crmRouter.post('/api/crm/deals', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const {
      title,
      contact_id = null,
      conversation_id = null,
      stage_id,
      amount = 0,
      close_date = '',
      assigned_user_id = null,
      notes = '',
    } = req.body || {};

    if (!title || !String(title).trim()) {
      res.status(400).json({ error: 'El título de la oportunidad es obligatorio.' });
      return;
    }

    let resolvedStageId = Number(stage_id);
    if (!resolvedStageId) {
      const firstStage = await db.query<{ id: number }>(
        `SELECT id FROM crm_pipeline_stages ORDER BY sort_order ASC LIMIT 1`
      );
      resolvedStageId = firstStage.rows[0]?.id;
    }

    const ins = await db.query(
      `INSERT INTO crm_deals (title, contact_id, conversation_id, stage_id, amount, close_date, assigned_user_id, notes)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING *`,
      [
        String(title).trim(),
        contact_id ? Number(contact_id) : null,
        conversation_id ? Number(conversation_id) : null,
        resolvedStageId,
        Number(amount || 0),
        String(close_date || ''),
        assigned_user_id ? Number(assigned_user_id) : req.user?.userId || null,
        String(notes || ''),
      ]
    );

    if (conversation_id) {
      await createSystemChatEvent(
        Number(conversation_id),
        'deal_updated',
        `Oportunidad CRM creada: ${String(title).trim()}`,
        { deal_id: ins.rows[0].id, amount: Number(amount || 0) },
        'CRM'
      );
    }

    emitRealtimeEvent('deal.updated', { deal: ins.rows[0] });
    res.status(201).json({ deal: ins.rows[0] });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

crmRouter.put('/api/crm/deals/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    const { title, stage_id, amount, close_date, assigned_user_id, notes, status, contact_id } = req.body || {};
    const existing = await db.query(`SELECT * FROM crm_deals WHERE id = $1`, [id]);
    if (existing.rowCount === 0) {
      res.status(404).json({ error: 'Oportunidad no encontrada.' });
      return;
    }
    const cur = existing.rows[0];
    const upd = await db.query(
      `UPDATE crm_deals
       SET title = $1,
           stage_id = $2,
           amount = $3,
           close_date = $4,
           assigned_user_id = $5,
           notes = $6,
           status = $7,
           contact_id = $8,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $9
       RETURNING *`,
      [
        title !== undefined ? String(title).trim() : cur.title,
        stage_id !== undefined ? Number(stage_id) : cur.stage_id,
        amount !== undefined ? Number(amount) : cur.amount,
        close_date !== undefined ? String(close_date) : cur.close_date,
        assigned_user_id !== undefined ? (assigned_user_id ? Number(assigned_user_id) : null) : cur.assigned_user_id,
        notes !== undefined ? String(notes) : cur.notes,
        status !== undefined ? String(status) : cur.status,
        contact_id !== undefined ? (contact_id ? Number(contact_id) : null) : cur.contact_id,
        id,
      ]
    );
    emitRealtimeEvent('deal.updated', { deal: upd.rows[0] });
    res.json({ deal: upd.rows[0] });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

crmRouter.delete('/api/crm/deals/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    await db.query(`DELETE FROM crm_deals WHERE id = $1`, [id]);
    emitRealtimeEvent('deal.updated', { dealId: id, deleted: true });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

crmRouter.post('/api/crm/contacts', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const {
      full_name,
      company = '',
      contact_type = 'individual',
      phone = '',
      email = '',
      tax_id = '',
      address = '',
      job_position = '',
      website = '',
      language = 'Español',
      country = 'Perú',
      internal_note = '',
      conversation_id = null,
      tags_json = [],
    } = req.body || {};

    if (!full_name || !String(full_name).trim()) {
      res.status(400).json({ error: 'El nombre del contacto es obligatorio.' });
      return;
    }

    const ins = await db.query(
      `INSERT INTO crm_contacts
         (full_name, company, contact_type, phone, email, tax_id, address, job_position, website, language, country, internal_note, conversation_id, tags_json)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb)
       RETURNING *`,
      [
        String(full_name).trim(),
        String(company),
        String(contact_type),
        String(phone),
        String(email),
        String(tax_id),
        String(address),
        String(job_position),
        String(website),
        String(language),
        String(country),
        String(internal_note),
        conversation_id ? Number(conversation_id) : null,
        JSON.stringify(Array.isArray(tags_json) ? tags_json : []),
      ]
    );
    res.status(201).json({ contact: ins.rows[0] });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

crmRouter.put('/api/crm/contacts/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    const existing = await db.query(`SELECT * FROM crm_contacts WHERE id = $1`, [id]);
    if (existing.rowCount === 0) {
      res.status(404).json({ error: 'Contacto no encontrado.' });
      return;
    }
    const cur = existing.rows[0];
    const b = req.body || {};
    const upd = await db.query(
      `UPDATE crm_contacts
       SET full_name = $1, company = $2, contact_type = $3, phone = $4, email = $5,
           tax_id = $6, address = $7, job_position = $8, website = $9, language = $10,
           country = $11, internal_note = $12, is_archived = $13, updated_at = CURRENT_TIMESTAMP
       WHERE id = $14
       RETURNING *`,
      [
        b.full_name !== undefined ? String(b.full_name).trim() : cur.full_name,
        b.company !== undefined ? String(b.company) : cur.company,
        b.contact_type !== undefined ? String(b.contact_type) : cur.contact_type,
        b.phone !== undefined ? String(b.phone) : cur.phone,
        b.email !== undefined ? String(b.email) : cur.email,
        b.tax_id !== undefined ? String(b.tax_id) : cur.tax_id,
        b.address !== undefined ? String(b.address) : cur.address,
        b.job_position !== undefined ? String(b.job_position) : cur.job_position,
        b.website !== undefined ? String(b.website) : cur.website,
        b.language !== undefined ? String(b.language) : cur.language,
        b.country !== undefined ? String(b.country) : cur.country,
        b.internal_note !== undefined ? String(b.internal_note) : cur.internal_note,
        b.is_archived !== undefined ? Boolean(b.is_archived) : cur.is_archived,
        id,
      ]
    );
    res.json({ contact: upd.rows[0] });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

crmRouter.get('/api/crm/contacts/:id/360', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    const cRes = await db.query(`SELECT * FROM crm_contacts WHERE id = $1`, [id]);
    if (cRes.rowCount === 0) {
      res.status(404).json({ error: 'Contacto no encontrado.' });
      return;
    }
    const contact = cRes.rows[0];
    const [dealsRes, ticketsRes, convRes] = await Promise.all([
      db.query(
        `SELECT d.*, s.name as stage_name, s.color as stage_color
         FROM crm_deals d
         LEFT JOIN crm_pipeline_stages s ON s.id = d.stage_id
         WHERE d.contact_id = $1 OR ($2::integer IS NOT NULL AND d.conversation_id = $2)
         ORDER BY d.updated_at DESC`,
        [id, contact.conversation_id || null]
      ),
      db.query(
        `SELECT * FROM crm_tickets
         WHERE contact_id = $1 OR ($2::integer IS NOT NULL AND conversation_id = $2)
         ORDER BY created_at DESC`,
        [id, contact.conversation_id || null]
      ),
      contact.conversation_id
        ? db.query(`SELECT * FROM omnichannel_conversations WHERE id = $1`, [contact.conversation_id])
        : Promise.resolve({ rows: [] }),
    ]);

    res.json({
      contact,
      deals: dealsRes.rows,
      tickets: ticketsRes.rows,
      conversations: convRes.rows,
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

crmRouter.post(
  '/api/crm/conversations/:id/convert-contact',
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const convId = Number(req.params.id);
      const existing = await db.query(`SELECT * FROM crm_contacts WHERE conversation_id = $1 LIMIT 1`, [convId]);
      if (existing.rowCount > 0) {
        res.json({ contact: existing.rows[0], existed: true });
        return;
      }
      const convRes = await db.query<any>(`SELECT * FROM omnichannel_conversations WHERE id = $1`, [convId]);
      if (convRes.rowCount === 0) {
        res.status(404).json({ error: 'Conversación no encontrada.' });
        return;
      }
      const conv = convRes.rows[0];
      const ins = await db.query(
        `INSERT INTO crm_contacts (full_name, phone, avatar_url, conversation_id)
         VALUES ($1, $2, $3, $4) RETURNING *`,
        [conv.contact_name, conv.channel === 'whatsapp' ? conv.contact_handle : '', conv.avatar_url || '', conv.id]
      );
      res.status(201).json({ contact: ins.rows[0], existed: false });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  }
);

// ============================================================================
// 3. HELPDESK / TICKETS (/api/tickets)
// ============================================================================
crmRouter.get('/api/tickets', requireAuth, async (_req: AuthenticatedRequest, res: Response) => {
  try {
    const [ticketsRes, usersRes, convsRes] = await Promise.all([
      db.query(
        `SELECT t.*,
                u.full_name as assigned_name, u.avatar_url as assigned_avatar,
                c.full_name as contact_name, c.email as contact_email, c.company as contact_company,
                oc.contact_name as conv_contact_name, oc.contact_handle as conv_handle
         FROM crm_tickets t
         LEFT JOIN users u ON u.id = t.assigned_user_id
         LEFT JOIN crm_contacts c ON c.id = t.contact_id
         LEFT JOIN omnichannel_conversations oc ON oc.id = t.conversation_id
         ORDER BY t.created_at DESC`
      ),
      db.query(`SELECT id, full_name, avatar_url, job_title FROM users WHERE status = 'active' ORDER BY id ASC`),
      db.query(`SELECT id, contact_name, channel, contact_handle FROM omnichannel_conversations ORDER BY updated_at DESC LIMIT 80`),
    ]);
    res.json({ tickets: ticketsRes.rows, users: usersRes.rows, conversations: convsRes.rows });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

crmRouter.post('/api/tickets', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const {
      subject,
      description = '',
      category = 'Soporte',
      sub_category = '',
      ticket_type = 'Consulta',
      priority = 'medium',
      source_channel = 'whatsapp',
      conversation_id = null,
      contact_id = null,
      assigned_user_id = null,
      sla_hours = 24,
    } = req.body || {};

    if (!subject || !String(subject).trim()) {
      res.status(400).json({ error: 'El asunto del ticket es obligatorio.' });
      return;
    }

    const code = await generateNextTicketCode();
    const creatorName = req.user?.email || 'Agente';

    const ins = await db.query(
      `INSERT INTO crm_tickets
         (ticket_code, subject, description, category, sub_category, ticket_type, priority, status, source_channel, conversation_id, contact_id, assigned_user_id, created_by_name, sla_due_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'open',$8,$9,$10,$11,$12, CURRENT_TIMESTAMP + ($13 || ' hours')::interval)
       RETURNING *`,
      [
        code,
        String(subject).trim(),
        String(description),
        String(category),
        String(sub_category),
        String(ticket_type),
        String(priority),
        String(source_channel),
        conversation_id ? Number(conversation_id) : null,
        contact_id ? Number(contact_id) : null,
        assigned_user_id ? Number(assigned_user_id) : req.user?.userId || null,
        creatorName,
        String(Number(sla_hours) || 24),
      ]
    );
    const ticket = ins.rows[0];

    if (ticket.conversation_id) {
      const convRes = await db.query<{ contact_name: string }>(
        `SELECT contact_name FROM omnichannel_conversations WHERE id = $1`,
        [ticket.conversation_id]
      );
      await createSystemChatEvent(
        ticket.conversation_id,
        'ticket_created',
        `Ticket ${ticket.ticket_code} creado: ${ticket.subject}`,
        {
          ticket_id: ticket.id,
          ticket_code: ticket.ticket_code,
          subject: ticket.subject,
          description: ticket.description,
          category: ticket.category,
          priority: ticket.priority,
          source_channel: ticket.source_channel,
          customer_name: convRes.rows[0]?.contact_name || 'Cliente',
        },
        creatorName
      );
    }

    emitRealtimeEvent('ticket.updated', { ticket });
    res.status(201).json({ ticket });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

crmRouter.put('/api/tickets/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    const existing = await db.query(`SELECT * FROM crm_tickets WHERE id = $1`, [id]);
    if (existing.rowCount === 0) {
      res.status(404).json({ error: 'Ticket no encontrado.' });
      return;
    }
    const cur = existing.rows[0];
    const b = req.body || {};
    const nextStatus = b.status !== undefined ? String(b.status) : cur.status;

    const upd = await db.query(
      `UPDATE crm_tickets
       SET subject = $1, description = $2, category = $3, sub_category = $4,
           ticket_type = $5, priority = $6, status = $7, assigned_user_id = $8,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $9
       RETURNING *`,
      [
        b.subject !== undefined ? String(b.subject).trim() : cur.subject,
        b.description !== undefined ? String(b.description) : cur.description,
        b.category !== undefined ? String(b.category) : cur.category,
        b.sub_category !== undefined ? String(b.sub_category) : cur.sub_category,
        b.ticket_type !== undefined ? String(b.ticket_type) : cur.ticket_type,
        b.priority !== undefined ? String(b.priority) : cur.priority,
        nextStatus,
        b.assigned_user_id !== undefined ? (b.assigned_user_id ? Number(b.assigned_user_id) : null) : cur.assigned_user_id,
        id,
      ]
    );
    const ticket = upd.rows[0];

    if (ticket.conversation_id && nextStatus !== cur.status && (nextStatus === 'resolved' || nextStatus === 'closed')) {
      await createSystemChatEvent(
        ticket.conversation_id,
        'ticket_solved',
        `Ticket ${ticket.ticket_code} marcado como ${nextStatus === 'resolved' ? 'Resuelto' : 'Cerrado'}`,
        { ticket_id: ticket.id, ticket_code: ticket.ticket_code, status: nextStatus },
        req.user?.email || 'Agente'
      );

      // Disparar encuesta automática si hay alguna activa con trigger_on_close = true
      const autoSurvey = await db.query<{ id: number }>(
        `SELECT id FROM crm_surveys WHERE is_active = true AND trigger_on_close = true ORDER BY id ASC LIMIT 1`
      );
      if (autoSurvey.rowCount > 0) {
        await triggerActiveSurveyForConversation(ticket.conversation_id, autoSurvey.rows[0].id);
      }
    }

    emitRealtimeEvent('ticket.updated', { ticket });
    res.json({ ticket });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

crmRouter.delete('/api/tickets/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    await db.query(`DELETE FROM crm_tickets WHERE id = $1`, [id]);
    emitRealtimeEvent('ticket.updated', { ticketId: id, deleted: true });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// ============================================================================
// 4. ENCUESTAS CSAT / NPS / CES (/api/surveys)
// ============================================================================
crmRouter.get('/api/surveys/dashboard', requireAuth, async (_req: AuthenticatedRequest, res: Response) => {
  try {
    const [surveysRes, responsesRes] = await Promise.all([
      db.query(`SELECT * FROM crm_surveys ORDER BY id ASC`),
      db.query(
        `SELECT r.*, s.title as survey_title, s.type as survey_type,
                oc.contact_name, oc.channel
         FROM crm_survey_responses r
         JOIN crm_surveys s ON s.id = r.survey_id
         LEFT JOIN omnichannel_conversations oc ON oc.id = r.conversation_id
         ORDER BY r.created_at DESC LIMIT 200`
      ),
    ]);

    const responses = responsesRes.rows;
    const total = responses.length;
    const answered = responses.filter((r: any) => r.status === 'answered');
    const skipped = responses.filter((r: any) => r.status === 'skipped');
    const pending = responses.filter((r: any) => r.status === 'sent');

    const computeMetric = (type: 'nps' | 'ces' | 'csat') => {
      const subset = answered.filter((r: any) => r.survey_type === type && r.score !== null);
      const count = subset.length;
      if (count === 0) {
        return { count: 0, avg: 0, npsPct: 0, promotersPct: 0, passivePct: 0, detractorsPct: 0 };
      }
      const sum = subset.reduce((acc: number, r: any) => acc + Number(r.score || 0), 0);
      const promoters = subset.filter((r: any) => Number(r.score) >= 9).length;
      const passive = subset.filter((r: any) => Number(r.score) >= 7 && Number(r.score) <= 8).length;
      const detractors = subset.filter((r: any) => Number(r.score) <= 6).length;
      const promotersPct = Math.round((promoters / count) * 100);
      const passivePct = Math.round((passive / count) * 100);
      const detractorsPct = Math.round((detractors / count) * 100);
      return {
        count,
        avg: Number((sum / count).toFixed(1)),
        npsPct: promotersPct - detractorsPct,
        promotersPct,
        passivePct,
        detractorsPct,
      };
    };

    res.json({
      surveys: surveysRes.rows,
      responses,
      summary: {
        total,
        answered: answered.length,
        skipped: skipped.length,
        pending: pending.length,
        nps: computeMetric('nps'),
        ces: computeMetric('ces'),
        csat: computeMetric('csat'),
      },
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

crmRouter.post('/api/surveys', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { title, type = 'csat', question_text, is_active = true, trigger_on_close = false } = req.body || {};
    if (!title || !String(title).trim()) {
      res.status(400).json({ error: 'El título de la encuesta es obligatorio.' });
      return;
    }
    const ins = await db.query(
      `INSERT INTO crm_surveys (title, type, question_text, is_active, trigger_on_close)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [
        String(title).trim(),
        String(type),
        String(question_text || 'Del 1 al 10, ¿cómo calificarías nuestra atención?'),
        Boolean(is_active),
        Boolean(trigger_on_close),
      ]
    );
    emitRealtimeEvent('survey.updated', { surveyId: ins.rows[0].id });
    res.status(201).json({ survey: ins.rows[0] });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

crmRouter.put('/api/surveys/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    const existing = await db.query(`SELECT * FROM crm_surveys WHERE id = $1`, [id]);
    if (existing.rowCount === 0) {
      res.status(404).json({ error: 'Encuesta no encontrada.' });
      return;
    }
    const cur = existing.rows[0];
    const b = req.body || {};
    const upd = await db.query(
      `UPDATE crm_surveys
       SET title = $1, type = $2, question_text = $3, is_active = $4, trigger_on_close = $5, updated_at = CURRENT_TIMESTAMP
       WHERE id = $6 RETURNING *`,
      [
        b.title !== undefined ? String(b.title).trim() : cur.title,
        b.type !== undefined ? String(b.type) : cur.type,
        b.question_text !== undefined ? String(b.question_text) : cur.question_text,
        b.is_active !== undefined ? Boolean(b.is_active) : cur.is_active,
        b.trigger_on_close !== undefined ? Boolean(b.trigger_on_close) : cur.trigger_on_close,
        id,
      ]
    );
    emitRealtimeEvent('survey.updated', { surveyId: id });
    res.json({ survey: upd.rows[0] });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

crmRouter.delete('/api/surveys/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    await db.query(`DELETE FROM crm_surveys WHERE id = $1`, [id]);
    emitRealtimeEvent('survey.updated', { surveyId: id, deleted: true });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

crmRouter.post('/api/surveys/:id/send', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    const { conversation_id } = req.body || {};
    if (!conversation_id) {
      res.status(400).json({ error: 'Debes indicar conversation_id.' });
      return;
    }
    const sent = await triggerActiveSurveyForConversation(Number(conversation_id), id);
    res.json({ ok: sent });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

crmRouter.post('/api/surveys/:id/respond', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    const { score, comment = '', status = 'answered', conversation_id = null } = req.body || {};
    const ins = await db.query(
      `INSERT INTO crm_survey_responses (survey_id, conversation_id, score, comment, status)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [id, conversation_id ? Number(conversation_id) : null, score !== undefined ? Number(score) : null, String(comment), String(status)]
    );
    emitRealtimeEvent('survey.updated', { surveyId: id });
    res.status(201).json({ response: ins.rows[0] });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// ============================================================================
// 5. BASE DE CONOCIMIENTOS (RAG Híbrido) (/api/knowledge)
// ============================================================================
crmRouter.get('/api/knowledge/bases', requireAuth, async (_req: AuthenticatedRequest, res: Response) => {
  try {
    const basesRes = await db.query(
      `SELECT kb.*,
              (SELECT COUNT(*) FROM ai_knowledge_documents d WHERE d.kb_id = kb.id)::int AS doc_count,
              (SELECT COUNT(*) FROM ai_knowledge_chunks c WHERE c.kb_id = kb.id)::int AS chunk_count,
              (SELECT COUNT(*) FROM ai_knowledge_chunks c WHERE c.kb_id = kb.id AND jsonb_array_length(c.embedding_json) > 0)::int AS embedded_count
       FROM ai_knowledge_bases kb
       ORDER BY kb.id ASC`
    );
    const docsRes = await db.query(
      `SELECT id, kb_id, title, source_type, source_url, raw_content, metadata_json, status, chunk_count, char_count, created_at, updated_at
       FROM ai_knowledge_documents
       ORDER BY updated_at DESC, id DESC`
    );
    const aiCfg = await getAiProviderConfig();
    res.json({
      bases: basesRes.rows,
      documents: docsRes.rows,
      aiStatus: {
        enabled: aiCfg.ai_enabled,
        configured: Boolean(aiCfg.ai_api_key),
        provider: aiCfg.ai_provider,
        model: aiCfg.ai_model,
      },
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

crmRouter.post('/api/knowledge/bases', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { name, description = '', is_active = true } = req.body || {};
    if (!String(name || '').trim()) {
      res.status(400).json({ error: 'El nombre de la Base de Conocimientos es obligatorio.' });
      return;
    }
    const ins = await db.query(
      `INSERT INTO ai_knowledge_bases (name, description, is_active) VALUES ($1, $2, $3) RETURNING *`,
      [String(name).trim().slice(0, 160), String(description || ''), Boolean(is_active)]
    );
    res.status(201).json({ base: ins.rows[0] });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

crmRouter.put('/api/knowledge/bases/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    const { name, description, is_active } = req.body || {};
    const upd = await db.query(
      `UPDATE ai_knowledge_bases
       SET name = COALESCE($1, name),
           description = COALESCE($2, description),
           is_active = COALESCE($3, is_active),
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $4 RETURNING *`,
      [
        name !== undefined ? String(name).trim().slice(0, 160) : null,
        description !== undefined ? String(description) : null,
        typeof is_active === 'boolean' ? is_active : null,
        id,
      ]
    );
    if (upd.rowCount === 0) {
      res.status(404).json({ error: 'Base de Conocimientos no encontrada.' });
      return;
    }
    res.json({ base: upd.rows[0] });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

crmRouter.delete('/api/knowledge/bases/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    await db.query('DELETE FROM ai_knowledge_bases WHERE id = $1', [id]);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

crmRouter.post('/api/knowledge/bases/:id/reindex', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    const result = await reindexKnowledgeBaseEmbeddings(id);
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

crmRouter.post('/api/knowledge/documents', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const {
      kb_id,
      title,
      source_type = 'text',
      source_url = '',
      raw_content = '',
      faq_question = '',
      faq_answer = '',
      file_name = '',
      file_mime = '',
      file_data_url = '',
    } = req.body || {};

    const kbId = Number(kb_id);
    if (!kbId) {
      res.status(400).json({ error: 'Debes seleccionar una Base de Conocimientos.' });
      return;
    }

    let finalTitle = String(title || '').trim();
    let finalContent = String(raw_content || '').trim();
    const metadata: Record<string, any> = {};

    if (source_type === 'faq') {
      const q = String(faq_question || title || '').trim();
      const a = String(faq_answer || raw_content || '').trim();
      if (!q || !a) {
        res.status(400).json({ error: 'En una FAQ debes ingresar tanto la pregunta como la respuesta.' });
        return;
      }
      finalTitle = finalTitle || q.slice(0, 180);
      finalContent = `Pregunta: ${q}\nRespuesta: ${a}`;
      metadata.faq_question = q;
      metadata.faq_answer = a;
    } else if (source_type === 'file') {
      if (!file_data_url) {
        res.status(400).json({ error: 'Debes adjuntar un archivo PDF, TXT, MD o CSV.' });
        return;
      }
      const extracted = await extractTextFromUploadedFile(file_name, file_mime, file_data_url);
      finalTitle = finalTitle || String(file_name || 'Documento adjunto').trim();
      finalContent = extracted.text;
      metadata.filename = file_name;
      metadata.mime_type = file_mime;
      if (extracted.pages) metadata.pages = extracted.pages;
    } else if (source_type === 'url' && source_url && !finalContent) {
      const resp = await fetch(String(source_url).trim(), {
        headers: { 'User-Agent': 'NexusCRM-KnowledgeBot/1.0' },
        signal: AbortSignal.timeout(15000),
      });
      if (!resp.ok) {
        res.status(400).json({ error: `No se pudo leer la URL (HTTP ${resp.status}).` });
        return;
      }
      const html = await resp.text();
      finalContent = html
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 40000);
      finalTitle = finalTitle || String(source_url).trim();
    }

    const result = await ingestKnowledgeDocument({
      kbId,
      title: finalTitle,
      sourceType: source_type,
      sourceUrl: source_url,
      rawContent: finalContent,
      metadata,
    });

    res.status(201).json(result);
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

crmRouter.put('/api/knowledge/documents/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    const curRes = await db.query<any>('SELECT * FROM ai_knowledge_documents WHERE id = $1', [id]);
    if (curRes.rowCount === 0) {
      res.status(404).json({ error: 'Documento no encontrado.' });
      return;
    }
    const cur = curRes.rows[0];
    const b = req.body || {};
    const result = await ingestKnowledgeDocument({
      id,
      kbId: b.kb_id ? Number(b.kb_id) : Number(cur.kb_id),
      title: b.title !== undefined ? String(b.title) : String(cur.title),
      sourceType: (b.source_type || cur.source_type || 'text') as any,
      sourceUrl: b.source_url !== undefined ? String(b.source_url) : String(cur.source_url || ''),
      rawContent: b.raw_content !== undefined ? String(b.raw_content) : String(cur.raw_content),
    });
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

crmRouter.delete('/api/knowledge/documents/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    await db.query('DELETE FROM ai_knowledge_documents WHERE id = $1', [id]);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

crmRouter.post('/api/knowledge/search-test', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { query, kb_ids, top_k = 5 } = req.body || {};
    if (!String(query || '').trim()) {
      res.status(400).json({ error: 'Ingresa una consulta de prueba.' });
      return;
    }
    const results = await retrieveRelevantContext(
      String(query),
      Array.isArray(kb_ids) ? kb_ids.map(Number) : undefined,
      Number(top_k || 5)
    );
    res.json({ results });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// ============================================================================
// 6. AGENTES IA CONVERSACIONALES (/api/ai-agents)
// ============================================================================
crmRouter.get('/api/ai-agents', requireAuth, async (_req: AuthenticatedRequest, res: Response) => {
  try {
    const [agentsRes, aiCfg] = await Promise.all([
      db.query('SELECT * FROM ai_bot_agents ORDER BY id ASC'),
      getAiProviderConfig(),
    ]);
    res.json({
      agents: agentsRes.rows,
      aiStatus: {
        enabled: aiCfg.ai_enabled,
        configured: Boolean(aiCfg.ai_api_key),
        provider: aiCfg.ai_provider,
        model: aiCfg.ai_model,
      },
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

crmRouter.post('/api/ai-agents', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const b = req.body || {};
    if (!String(b.name || '').trim()) {
      res.status(400).json({ error: 'El nombre del Agente IA es obligatorio.' });
      return;
    }
    const ins = await db.query(
      `INSERT INTO ai_bot_agents
         (name, description, is_active, channel, system_prompt, tone, kb_ids_json, history_window, fallback_message, handoff_keywords_json, auto_handoff_enabled, auto_ticket_enabled, do_rules_json, dont_rules_json)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10::jsonb, $11, $12, $13::jsonb, $14::jsonb)
       RETURNING *`,
      [
        String(b.name).trim().slice(0, 160),
        String(b.description || ''),
        Boolean(b.is_active),
        String(b.channel || 'all'),
        String(b.system_prompt || ''),
        String(b.tone || 'profesional'),
        JSON.stringify(Array.isArray(b.kb_ids_json) ? b.kb_ids_json.map(Number) : []),
        Math.max(2, Math.min(24, Number(b.history_window || 12))),
        String(
          b.fallback_message ||
            'Gracias por tu consulta. No encontré esa información exacta en mi base de conocimientos, pero puedo conectarte con un asesor.'
        ),
        JSON.stringify(
          Array.isArray(b.handoff_keywords_json)
            ? b.handoff_keywords_json
            : ['asesor', 'humano', 'agente', 'persona', 'reclamo']
        ),
        b.auto_handoff_enabled !== undefined ? Boolean(b.auto_handoff_enabled) : true,
        Boolean(b.auto_ticket_enabled),
        JSON.stringify(Array.isArray(b.do_rules_json) ? b.do_rules_json.map((x: any) => String(x || '').trim()).filter(Boolean) : []),
        JSON.stringify(Array.isArray(b.dont_rules_json) ? b.dont_rules_json.map((x: any) => String(x || '').trim()).filter(Boolean) : []),
      ]
    );
    res.status(201).json({ agent: ins.rows[0] });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

crmRouter.put('/api/ai-agents/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    const b = req.body || {};
    const upd = await db.query(
      `UPDATE ai_bot_agents
       SET name = COALESCE($1, name),
           description = COALESCE($2, description),
           is_active = COALESCE($3, is_active),
           channel = COALESCE($4, channel),
           system_prompt = COALESCE($5, system_prompt),
           tone = COALESCE($6, tone),
           kb_ids_json = COALESCE($7::jsonb, kb_ids_json),
           history_window = COALESCE($8, history_window),
           fallback_message = COALESCE($9, fallback_message),
           handoff_keywords_json = COALESCE($10::jsonb, handoff_keywords_json),
           auto_handoff_enabled = COALESCE($11, auto_handoff_enabled),
           auto_ticket_enabled = COALESCE($12, auto_ticket_enabled),
           do_rules_json = COALESCE($13::jsonb, do_rules_json),
           dont_rules_json = COALESCE($14::jsonb, dont_rules_json),
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $15
       RETURNING *`,
      [
        b.name !== undefined ? String(b.name).trim().slice(0, 160) : null,
        b.description !== undefined ? String(b.description) : null,
        typeof b.is_active === 'boolean' ? b.is_active : null,
        b.channel !== undefined ? String(b.channel) : null,
        b.system_prompt !== undefined ? String(b.system_prompt) : null,
        b.tone !== undefined ? String(b.tone) : null,
        Array.isArray(b.kb_ids_json) ? JSON.stringify(b.kb_ids_json.map(Number)) : null,
        b.history_window !== undefined ? Math.max(2, Math.min(24, Number(b.history_window))) : null,
        b.fallback_message !== undefined ? String(b.fallback_message) : null,
        Array.isArray(b.handoff_keywords_json) ? JSON.stringify(b.handoff_keywords_json) : null,
        typeof b.auto_handoff_enabled === 'boolean' ? b.auto_handoff_enabled : null,
        typeof b.auto_ticket_enabled === 'boolean' ? b.auto_ticket_enabled : null,
        Array.isArray(b.do_rules_json)
          ? JSON.stringify(b.do_rules_json.map((x: any) => String(x || '').trim()).filter(Boolean))
          : null,
        Array.isArray(b.dont_rules_json)
          ? JSON.stringify(b.dont_rules_json.map((x: any) => String(x || '').trim()).filter(Boolean))
          : null,
        id,
      ]
    );
    if (upd.rowCount === 0) {
      res.status(404).json({ error: 'Agente IA no encontrado.' });
      return;
    }
    res.json({ agent: upd.rows[0] });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

crmRouter.delete('/api/ai-agents/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    await db.query('DELETE FROM ai_bot_agents WHERE id = $1', [id]);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

crmRouter.post('/api/ai-agents/:id/simulate', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    const agent = await getAiAgentById(id);
    if (!agent) {
      res.status(404).json({ error: 'Agente IA no encontrado.' });
      return;
    }
    const { message, history = [] } = req.body || {};
    if (!String(message || '').trim()) {
      res.status(400).json({ error: 'Escribe un mensaje para simular la conversación.' });
      return;
    }
    const cleanHistory = Array.isArray(history)
      ? history
          .filter((h: any) => (h?.role === 'user' || h?.role === 'assistant') && typeof h?.content === 'string')
          .map((h: any) => ({ role: h.role as 'user' | 'assistant', content: String(h.content) }))
      : [];

    const reply = await generateConversationalAiReply({
      agent,
      incomingText: String(message),
      contactName: 'Cliente Demo',
      simulatorHistory: cleanHistory,
    });

    res.json(reply);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});
