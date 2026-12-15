import express, { Request, Response, NextFunction } from 'express';
import compression from 'compression';
import cors from 'cors';
import crypto from 'crypto';
import path from 'path';
import dotenv from 'dotenv';
import jwt from 'jsonwebtoken';
import { masterDb, initMasterSchema } from './db';

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT || 4000);
const JWT_SECRET = process.env.MASTER_JWT_SECRET || 'nexus_master_control_plane_secret_2026';
const ADMIN_EMAIL = (process.env.MASTER_ADMIN_EMAIL || 'admin@midominio.com').trim().toLowerCase();
const ADMIN_PASSWORD = process.env.MASTER_ADMIN_PASSWORD || 'Admin123!';

app.disable('x-powered-by');
app.use(cors());
app.use(
  compression({
    filter: (req, res) => {
      if (req.path === '/api/master/events') return false;
      return compression.filter(req, res);
    },
  })
);
app.use(express.json({ limit: '10mb' }));

// ============================================================================
// TIEMPO REAL (SSE) PARA EL NAVEGADOR EN app.midominio.com
// ============================================================================
const sseClients = new Set<Response>();

function broadcastMasterEvent(event: string, data: any): void {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(payload);
    } catch {
      sseClients.delete(res);
    }
  }
}

function requireMasterAuth(req: Request, res: Response, next: NextFunction): void {
  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ')
    ? auth.slice(7).trim()
    : typeof req.query.token === 'string'
    ? req.query.token.trim()
    : '';

  if (!token) {
    res.status(401).json({ error: 'Token requerido.' });
    return;
  }
  try {
    jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ error: 'Sesión inválida o expirada.' });
  }
}

function buildInstanceDirectives(inst: any, settings: any) {
  const directives: Record<string, any> = {
    plan: {
      plan_name: inst.plan_name,
      plan_price_usd: Number(inst.plan_price_usd || 0),
      plan_status: inst.plan_status,
      plan_start_date: inst.plan_start_date || '',
      plan_renewal_date: inst.plan_renewal_date || '',
      storage_quota_gb: Number(inst.storage_quota_gb || 3),
      storage_extra_price_usd: Number(inst.storage_extra_price_usd ?? settings?.extra_storage_price_usd ?? 2),
    },
  };

  if (
    settings?.r2_account_id &&
    settings?.r2_access_key_id &&
    settings?.r2_secret_access_key &&
    settings?.r2_bucket_name
  ) {
    directives.r2 = {
      r2_account_id: settings.r2_account_id,
      r2_access_key_id: settings.r2_access_key_id,
      r2_secret_access_key: settings.r2_secret_access_key,
      r2_bucket_name: settings.r2_bucket_name,
      r2_public_url: settings.r2_public_url || '',
      r2_prefix: inst.r2_prefix || `tenants/${inst.slug}`,
    };
  }

  if (inst.pending_cleanup_json) {
    directives.cleanup = inst.pending_cleanup_json;
  }

  if (settings?.latest_version) {
    directives.release = {
      latest_version: settings.latest_version,
      release_notes: settings.release_notes || '',
    };
  }

  return directives;
}

function enrichInstanceRow(row: any) {
  const lastSeenMs = row.last_seen_at ? new Date(row.last_seen_at).getTime() : 0;
  const isOnline = lastSeenMs > 0 && Date.now() - lastSeenMs < 45000;
  const quotaGb = Number(row.storage_quota_gb || 3);
  const quotaBytes = Math.round(quotaGb * 1024 * 1024 * 1024);
  const usedBytes = Number(row.used_bytes || 0);
  const percentUsed =
    quotaBytes > 0 ? Math.min(100, Math.round((usedBytes / quotaBytes) * 1000) / 10) : 0;

  let isExpired = String(row.plan_status || '').toLowerCase() === 'suspended';
  if (!isExpired && row.plan_renewal_date) {
    const parsed = new Date(`${row.plan_renewal_date}T23:59:59`);
    if (!Number.isNaN(parsed.getTime()) && parsed.getTime() < Date.now()) {
      isExpired = true;
    }
  }

  return {
    ...row,
    plan_price_usd: Number(row.plan_price_usd || 0),
    storage_quota_gb: quotaGb,
    storage_extra_price_usd: Number(row.storage_extra_price_usd || 2),
    used_bytes: usedBytes,
    saved_bytes: Number(row.saved_bytes || 0),
    file_count: Number(row.file_count || 0),
    percent_used: percentUsed,
    is_online: isOnline,
    is_expired: isExpired,
  };
}

async function getOverviewPayload() {
  const [sRes, iRes] = await Promise.all([
    masterDb.query('SELECT * FROM master_settings WHERE id = 1'),
    masterDb.query('SELECT * FROM crm_instances ORDER BY id ASC'),
  ]);
  const settings = sRes.rows[0] || {};
  const instances = iRes.rows.map(enrichInstanceRow);

  const globalPoolGb = Number(settings.global_pool_gb || 10);
  const totalAllocatedGb = instances.reduce((acc, i) => acc + Number(i.storage_quota_gb || 0), 0);
  const totalUsedBytes = instances.reduce((acc, i) => acc + Number(i.used_bytes || 0), 0);
  const totalSavedBytes = instances.reduce((acc, i) => acc + Number(i.saved_bytes || 0), 0);
  const onlineCount = instances.filter((i) => i.is_online).length;
  const expiredCount = instances.filter((i) => i.is_expired).length;

  return {
    settings: {
      ...settings,
      global_pool_gb: globalPoolGb,
      default_quota_gb: Number(settings.default_quota_gb || 3),
      extra_storage_price_usd: Number(settings.extra_storage_price_usd || 2),
      r2_configured: Boolean(
        settings.r2_account_id &&
          settings.r2_access_key_id &&
          settings.r2_secret_access_key &&
          settings.r2_bucket_name
      ),
    },
    pool: {
      globalPoolGb,
      totalAllocatedGb: Math.round(totalAllocatedGb * 100) / 100,
      availableToAllocateGb: Math.max(0, Math.round((globalPoolGb - totalAllocatedGb) * 100) / 100),
      totalUsedBytes,
      totalSavedBytes,
      usedPercentOfPool:
        globalPoolGb > 0
          ? Math.min(100, Math.round((totalUsedBytes / (globalPoolGb * 1024 ** 3)) * 1000) / 10)
          : 0,
      allocatedPercentOfPool:
        globalPoolGb > 0
          ? Math.min(100, Math.round((totalAllocatedGb / globalPoolGb) * 1000) / 10)
          : 0,
      totalInstances: instances.length,
      onlineCount,
      expiredCount,
    },
    instances,
  };
}

// ============================================================================
// HEALTH & AUTH
// ============================================================================
app.get('/health', async (_req, res) => {
  try {
    await masterDb.query('SELECT 1');
    res.json({ status: 'ok', db: masterDb.getMode(), uptimeSec: Math.round(process.uptime()) });
  } catch (err) {
    res.status(503).json({ status: 'error', error: (err as Error).message });
  }
});

app.post('/api/master/login', (req: Request, res: Response) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  if (email !== ADMIN_EMAIL || password !== ADMIN_PASSWORD) {
    res.status(401).json({ error: 'Credenciales inválidas del Panel Maestro.' });
    return;
  }
  const token = jwt.sign({ email, role: 'master_admin' }, JWT_SECRET, { expiresIn: '7d' });
  res.json({ token, admin: { email } });
});

app.get('/api/master/events', requireMasterAuth, (req: Request, res: Response) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
  res.write(`event: connected\ndata: {"ok":true}\n\n`);
  sseClients.add(res);
  req.on('close', () => {
    sseClients.delete(res);
  });
});

// ============================================================================
// ENDPOINT DE TELEMETRÍA EN TIEMPO REAL PARA AGENTES CRM
// ============================================================================
app.post('/api/agent/heartbeat', async (req: Request, res: Response) => {
  try {
    const key = String(req.headers['x-instance-key'] || '').trim();
    if (!key) {
      res.status(401).json({ error: 'Falta x-instance-key' });
      return;
    }
    const instRes = await masterDb.query('SELECT * FROM crm_instances WHERE instance_key = $1', [key]);
    if (instRes.rowCount === 0) {
      res.status(404).json({ error: 'Instancia no registrada en el Panel Maestro.' });
      return;
    }

    const inst = instRes.rows[0];
    const body = req.body || {};
    const usedBytes = Number(body?.storage?.usedBytes ?? inst.used_bytes ?? 0);
    const savedBytes = Number(body?.storage?.savedBytes ?? inst.saved_bytes ?? 0);
    const fileCount = Number(body?.storage?.fileCount ?? inst.file_count ?? 0);
    const nextSubdomain = body.publicUrl && !inst.subdomain_url ? String(body.publicUrl) : inst.subdomain_url;

    await masterDb.query(
      `UPDATE crm_instances SET
        used_bytes = $1,
        saved_bytes = $2,
        file_count = $3,
        subdomain_url = $4,
        telemetry_json = $5::jsonb,
        last_seen_at = CURRENT_TIMESTAMP,
        pending_cleanup_json = NULL,
        updated_at = CURRENT_TIMESTAMP
       WHERE id = $6`,
      [usedBytes, savedBytes, fileCount, nextSubdomain, JSON.stringify(body), inst.id]
    );

    const settingsRes = await masterDb.query('SELECT * FROM master_settings WHERE id = 1');
    const settings = settingsRes.rows[0] || {};
    const directives = buildInstanceDirectives(inst, settings);

    // Notificar en vivo al dashboard del Panel Maestro
    getOverviewPayload()
      .then((ov) => broadcastMasterEvent('overview.updated', ov))
      .catch(() => {});

    res.json({ ok: true, directives });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// ============================================================================
// API PROTEGIDA DEL PANEL MAESTRO (Pool Global + CRUD Instancias + Modo Dios Remoto)
// ============================================================================
app.get('/api/master/overview', requireMasterAuth, async (_req, res) => {
  try {
    const overview = await getOverviewPayload();
    res.json(overview);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

app.put('/api/master/settings', requireMasterAuth, async (req, res) => {
  try {
    const b = req.body || {};
    await masterDb.query(
      `UPDATE master_settings SET
        panel_title = COALESCE($1, panel_title),
        panel_domain = COALESCE($2, panel_domain),
        global_pool_gb = COALESCE($3, global_pool_gb),
        default_quota_gb = COALESCE($4, default_quota_gb),
        extra_storage_price_usd = COALESCE($5, extra_storage_price_usd),
        support_whatsapp = COALESCE($6, support_whatsapp),
        r2_account_id = COALESCE($7, r2_account_id),
        r2_access_key_id = COALESCE($8, r2_access_key_id),
        r2_secret_access_key = COALESCE($9, r2_secret_access_key),
        r2_bucket_name = COALESCE($10, r2_bucket_name),
        r2_public_url = COALESCE($11, r2_public_url),
        latest_version = COALESCE($12, latest_version),
        release_notes = COALESCE($13, release_notes),
        updated_at = CURRENT_TIMESTAMP
       WHERE id = 1`,
      [
        b.panel_title ?? null,
        b.panel_domain ?? null,
        b.global_pool_gb !== undefined ? Math.max(1, Number(b.global_pool_gb)) : null,
        b.default_quota_gb !== undefined ? Math.max(0.5, Number(b.default_quota_gb)) : null,
        b.extra_storage_price_usd !== undefined ? Math.max(0, Number(b.extra_storage_price_usd)) : null,
        b.support_whatsapp ?? null,
        b.r2_account_id ?? null,
        b.r2_access_key_id ?? null,
        b.r2_secret_access_key ?? null,
        b.r2_bucket_name ?? null,
        b.r2_public_url ?? null,
        b.latest_version ?? null,
        b.release_notes ?? null,
      ]
    );
    const overview = await getOverviewPayload();
    broadcastMasterEvent('overview.updated', overview);
    res.json(overview);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

app.post('/api/master/instances', requireMasterAuth, async (req, res) => {
  try {
    const b = req.body || {};
    const name = String(b.name || '').trim();
    if (!name) {
      res.status(400).json({ error: 'El nombre del cliente / CRM es obligatorio.' });
      return;
    }
    const baseSlug =
      String(b.slug || name)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 40) || `cliente-${Date.now()}`;
    const slug = `${baseSlug}-${crypto.randomBytes(2).toString('hex')}`;
    const instanceKey = `crm_inst_${crypto.randomBytes(18).toString('hex')}`;
    const r2Prefix = `tenants/${slug}`;
    const today = new Date().toISOString().slice(0, 10);
    const nextMonth = new Date(Date.now() + 30 * 86400 * 1000).toISOString().slice(0, 10);

    const created = await masterDb.query(
      `INSERT INTO crm_instances
       (name, slug, subdomain_url, instance_key, r2_prefix, plan_name, plan_price_usd, plan_status, plan_start_date, plan_renewal_date, storage_quota_gb, storage_extra_price_usd)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       RETURNING *`,
      [
        name,
        slug,
        String(b.subdomain_url || '').trim().replace(/\/+$/, ''),
        instanceKey,
        r2Prefix,
        String(b.plan_name || 'Plan Emprendedor').trim(),
        Number(b.plan_price_usd ?? 19),
        String(b.plan_status || 'active'),
        String(b.plan_start_date || today),
        String(b.plan_renewal_date || nextMonth),
        Math.max(0.5, Number(b.storage_quota_gb ?? 3)),
        Math.max(0, Number(b.storage_extra_price_usd ?? 2)),
      ]
    );

    const overview = await getOverviewPayload();
    broadcastMasterEvent('overview.updated', overview);
    res.status(201).json({ instance: enrichInstanceRow(created.rows[0]), overview });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

app.put('/api/master/instances/:id', requireMasterAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const b = req.body || {};
    const updated = await masterDb.query(
      `UPDATE crm_instances SET
        name = COALESCE($1, name),
        subdomain_url = COALESCE($2, subdomain_url),
        plan_name = COALESCE($3, plan_name),
        plan_price_usd = COALESCE($4, plan_price_usd),
        plan_status = COALESCE($5, plan_status),
        plan_start_date = COALESCE($6, plan_start_date),
        plan_renewal_date = COALESCE($7, plan_renewal_date),
        storage_quota_gb = COALESCE($8, storage_quota_gb),
        storage_extra_price_usd = COALESCE($9, storage_extra_price_usd),
        updated_at = CURRENT_TIMESTAMP
       WHERE id = $10
       RETURNING *`,
      [
        b.name !== undefined ? String(b.name).trim() : null,
        b.subdomain_url !== undefined ? String(b.subdomain_url).trim().replace(/\/+$/, '') : null,
        b.plan_name !== undefined ? String(b.plan_name).trim() : null,
        b.plan_price_usd !== undefined ? Number(b.plan_price_usd) : null,
        b.plan_status !== undefined ? String(b.plan_status).trim() : null,
        b.plan_start_date !== undefined ? String(b.plan_start_date).trim() : null,
        b.plan_renewal_date !== undefined ? String(b.plan_renewal_date).trim() : null,
        b.storage_quota_gb !== undefined ? Math.max(0.5, Number(b.storage_quota_gb)) : null,
        b.storage_extra_price_usd !== undefined ? Math.max(0, Number(b.storage_extra_price_usd)) : null,
        id,
      ]
    );

    if (updated.rowCount === 0) {
      res.status(404).json({ error: 'Instancia no encontrada.' });
      return;
    }

    const inst = updated.rows[0];
    const settingsRes = await masterDb.query('SELECT * FROM master_settings WHERE id = 1');
    const settings = settingsRes.rows[0] || {};
    let pushedLive = false;

    // Empujar en tiempo real directamente al CRM del cliente si tiene subdomain_url accesible
    if (inst.subdomain_url) {
      try {
        const pushResp = await fetch(`${inst.subdomain_url}/api/master-bridge/sync`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-instance-key': inst.instance_key,
          },
          body: JSON.stringify(buildInstanceDirectives(inst, settings)),
        });
        pushedLive = pushResp.ok;
      } catch {
        pushedLive = false;
      }
    }

    const overview = await getOverviewPayload();
    broadcastMasterEvent('overview.updated', overview);
    res.json({ instance: enrichInstanceRow(inst), pushedLive, overview });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

app.delete('/api/master/instances/:id', requireMasterAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    await masterDb.query('DELETE FROM crm_instances WHERE id = $1', [id]);
    const overview = await getOverviewPayload();
    broadcastMasterEvent('overview.updated', overview);
    res.json({ ok: true, overview });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// Proxy Modo Dios Remoto: Listar archivos de una instancia cliente
app.get('/api/master/instances/:id/files', requireMasterAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const r = await masterDb.query('SELECT * FROM crm_instances WHERE id = $1', [id]);
    const inst = r.rows[0];
    if (!inst || !inst.subdomain_url) {
      res.status(400).json({ error: 'La instancia no tiene URL pública configurada.' });
      return;
    }
    const resp = await fetch(`${inst.subdomain_url}/api/master-bridge/files`, {
      headers: { 'x-instance-key': inst.instance_key },
    });
    const data = await resp.json().catch(() => ({}));
    res.status(resp.status).json(data);
  } catch (err) {
    res.status(502).json({ error: `No se pudo contactar la instancia: ${(err as Error).message}` });
  }
});

// Proxy Modo Dios Remoto: Eliminar archivo individual
app.delete('/api/master/instances/:id/files/:fileId', requireMasterAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const fileId = Number(req.params.fileId);
    const r = await masterDb.query('SELECT * FROM crm_instances WHERE id = $1', [id]);
    const inst = r.rows[0];
    if (!inst || !inst.subdomain_url) {
      res.status(400).json({ error: 'Instancia sin URL pública.' });
      return;
    }
    const resp = await fetch(`${inst.subdomain_url}/api/master-bridge/files/${fileId}`, {
      method: 'DELETE',
      headers: { 'x-instance-key': inst.instance_key },
    });
    const data = await resp.json().catch(() => ({}));
    res.status(resp.status).json(data);
  } catch (err) {
    res.status(502).json({ error: (err as Error).message });
  }
});

// Proxy Modo Dios Remoto: Limpieza masiva (inmediata o encolada para el siguiente heartbeat)
app.post('/api/master/instances/:id/cleanup', requireMasterAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const r = await masterDb.query('SELECT * FROM crm_instances WHERE id = $1', [id]);
    const inst = r.rows[0];
    if (!inst) {
      res.status(404).json({ error: 'Instancia no encontrada.' });
      return;
    }
    if (inst.subdomain_url) {
      try {
        const resp = await fetch(`${inst.subdomain_url}/api/master-bridge/cleanup`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-instance-key': inst.instance_key,
          },
          body: JSON.stringify(req.body || {}),
        });
        if (resp.ok) {
          const data = await resp.json();
          res.json({ executedLive: true, ...data });
          return;
        }
      } catch {
        // Fallback to queued cleanup on next heartbeat
      }
    }
    await masterDb.query(
      'UPDATE crm_instances SET pending_cleanup_json = $1::jsonb WHERE id = $2',
      [JSON.stringify(req.body || {}), id]
    );
    res.json({
      executedLive: false,
      queued: true,
      message: 'Limpieza encolada: se ejecutará automáticamente en el próximo latido de la instancia.',
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// Proxy Modo Dios Remoto: Descargar Backup completo (.json) de una instancia
app.get('/api/master/instances/:id/backup', requireMasterAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const r = await masterDb.query('SELECT * FROM crm_instances WHERE id = $1', [id]);
    const inst = r.rows[0];
    if (!inst || !inst.subdomain_url) {
      res.status(400).json({ error: 'La instancia no tiene URL pública configurada.' });
      return;
    }
    const resp = await fetch(`${inst.subdomain_url}/api/master-bridge/backup`, {
      headers: { 'x-instance-key': inst.instance_key },
    });
    if (!resp.ok) {
      res.status(resp.status).json({ error: `La instancia respondió HTTP ${resp.status}` });
      return;
    }
    const disp =
      resp.headers.get('content-disposition') ||
      `attachment; filename="backup-${inst.slug}.json"`;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', disp);
    const text = await resp.text();
    res.send(text);
  } catch (err) {
    res.status(502).json({ error: `Error descargando backup: ${(err as Error).message}` });
  }
});

// Proxy Modo Dios Remoto: Entrar en 1 clic (SSO) al CRM del cliente
app.post('/api/master/instances/:id/sso', requireMasterAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const r = await masterDb.query('SELECT * FROM crm_instances WHERE id = $1', [id]);
    const inst = r.rows[0];
    if (!inst || !inst.subdomain_url) {
      res.status(400).json({ error: 'Configura primero la URL del subdominio de esta instancia.' });
      return;
    }
    const resp = await fetch(`${inst.subdomain_url}/api/master-bridge/sso-token`, {
      method: 'POST',
      headers: { 'x-instance-key': inst.instance_key },
    });
    const data = (await resp.json().catch(() => ({}))) as any;
    if (!resp.ok || !data.token) {
      res.status(resp.status || 502).json({ error: data.error || 'No se pudo generar acceso SSO.' });
      return;
    }
    res.json({
      ssoUrl: `${inst.subdomain_url}/?sso=${encodeURIComponent(data.token)}`,
      user: data.user,
    });
  } catch (err) {
    res.status(502).json({ error: `No se pudo conectar a la instancia: ${(err as Error).message}` });
  }
});

// Servir frontend estático del Panel Maestro
const publicDir = path.join(__dirname, '..', 'public');
app.use(express.static(publicDir));
app.get('*', (_req, res) => {
  res.sendFile(path.join(publicDir, 'index.html'));
});

async function boot() {
  await initMasterSchema();
  app.listen(PORT, () => {
    console.log(`[MASTER-PANEL] Panel Maestro listo en http://localhost:${PORT}`);
  });
}

boot().catch((err) => {
  console.error('[MASTER-PANEL] Error al iniciar:', err);
  process.exit(1);
});
