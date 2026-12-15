import { Router, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import dns from 'dns/promises';
import net from 'net';
import os from 'os';
import { db } from './db';
import { requireAuth, signToken, authenticateToken, AuthenticatedRequest } from './auth';
import { registerSseClient, emitRealtimeEvent, getRealtimeClientCount } from './realtime';
import {
  getWhatsAppQrRuntimeState,
  generateNewWhatsAppQrSession,
  disconnectWhatsAppQrSession,
  sendWhatsAppQrDirectMessage,
  startWhatsAppQrSocket,
  triggerManualWhatsAppFullSync,
  getWhatsAppSyncState,
} from './whatsapp-qr-service';
import {
  resolveFacebookPageToken,
  syncFacebookConversations,
  sendFacebookMessage,
} from './facebook-service';
import {
  syncInstagramConversations,
  sendInstagramMessage,
} from './instagram-service';
import { testAiProviderConnection } from './ai-provider';
import {
  uploadMediaDataUrl,
  getR2Object,
  testR2Connection,
  getStorageUsageSummary,
  deleteStorageFileById,
  cleanupStorageFiles,
  getEffectiveR2Config,
  isR2Configured,
} from './storage-service';
import {
  getMasterAgentConfig,
  getMasterAgentStatus,
  getCurrentAppVersion,
  decodePairingKey,
  collectInstanceTelemetry,
  applyMasterDirectives,
  pushHeartbeatToMaster,
  startMasterPanelAgent,
} from './master-agent';
import {
  checkGitHubUpdates,
  applySafeGitHubUpdate,
  compareSemver as compareGitHubSemver,
} from './github-updater';
import { crmRouter } from './crm-routes';

export const router = Router();

// Bloqueo en backend cuando el plan no está renovado (vencido o suspendido)
router.use(async (req: Request, res: Response, next) => {
  const p = req.path || '';
  const isProtectedModuleApi =
    p.startsWith('/api/inbox/') ||
    p === '/api/settings' ||
    p.startsWith('/api/connections') ||
    p.startsWith('/api/users') ||
    p.startsWith('/api/roles');

  if (!isProtectedModuleApi || p === '/api/inbox/events') {
    next();
    return;
  }

  try {
    const sRes = await db.query(
      'SELECT plan_status, plan_renewal_date FROM system_settings WHERE id = 1'
    );
    const row = sRes.rows[0];
    if (!row) {
      next();
      return;
    }
    const status = String(row.plan_status || 'active').toLowerCase();
    let expired = status === 'suspended';
    if (!expired && row.plan_renewal_date) {
      const parsed = new Date(`${row.plan_renewal_date}T23:59:59`);
      if (!Number.isNaN(parsed.getTime()) && parsed.getTime() < Date.now()) {
        expired = true;
      }
    }
    if (!expired) {
      next();
      return;
    }

    res.status(402).json({
      error:
        'Tu plan no ha sido renovado. Comunícate por WhatsApp (998 289 752) o renueva desde Modo Dios para reactivar el sistema.',
      code: 'PLAN_EXPIRED',
    });
  } catch {
    next();
  }
});
router.use(crmRouter);

async function getRoleWithPermissions(roleId: number) {
  const roleRes = await db.query('SELECT * FROM roles WHERE id = $1', [roleId]);
  if (roleRes.rowCount === 0) return null;

  const permsRes = await db.query(
    `SELECT rp.module_key, mc.name as module_name, mc.category,
            rp.can_view, rp.can_create, rp.can_edit, rp.can_delete
     FROM role_permissions rp
     JOIN modules_catalog mc ON mc.module_key = rp.module_key
     WHERE rp.role_id = $1
     ORDER BY mc.sort_order ASC`,
    [roleId]
  );

  return {
    ...roleRes.rows[0],
    permissions: permsRes.rows,
  };
}

function detectImageMimeType(url: string): string {
  const clean = (url || '').trim();
  const dataMatch = /^data:(image\/[a-zA-Z0-9.+-]+);/i.exec(clean);
  if (dataMatch) return dataMatch[1].toLowerCase();
  const withoutQuery = clean.split('?')[0].split('#')[0].toLowerCase();
  if (withoutQuery.endsWith('.png')) return 'image/png';
  if (withoutQuery.endsWith('.jpg') || withoutQuery.endsWith('.jpeg')) return 'image/jpeg';
  if (withoutQuery.endsWith('.webp')) return 'image/webp';
  if (withoutQuery.endsWith('.gif')) return 'image/gif';
  if (withoutQuery.endsWith('.ico')) return 'image/x-icon';
  if (withoutQuery.endsWith('.svg')) return 'image/svg+xml';
  return 'image/png';
}

function appendCacheVersion(url: string, version: string): string {
  if (!url || url.startsWith('data:')) return url;
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}v=${encodeURIComponent(version)}`;
}

// Dynamic /favicon.ico synced with system_settings
router.get('/favicon.ico', async (_req: Request, res: Response) => {
  try {
    const settingsRes = await db.query('SELECT favicon_url, pwa_logo_url FROM system_settings WHERE id = 1');
    const s = settingsRes.rows[0] || {};
    const target = s.favicon_url || s.pwa_logo_url || '/default-icon.svg';
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    if (typeof target === 'string' && target.startsWith('data:')) {
      const m = /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/i.exec(target);
      if (m) {
        res.setHeader('Content-Type', m[1]);
        return res.send(Buffer.from(m[2], 'base64'));
      }
    }
    return res.redirect(302, target);
  } catch {
    return res.redirect(302, '/default-icon.svg');
  }
});

// Dynamic PWA Manifest endpoint (synced with system favicon & branding)
router.get('/manifest.webmanifest', async (_req: Request, res: Response) => {
  try {
    const settingsRes = await db.query('SELECT * FROM system_settings WHERE id = 1');
    const s = settingsRes.rows[0] || {};
    const appName = s.commercial_name || 'NexusCRM Cloud';
    const rawIconUrl = s.pwa_logo_url || s.favicon_url || '/default-icon.svg';
    const version = s.updated_at ? String(new Date(s.updated_at).getTime()) : '1';
    const iconUrl = appendCacheVersion(rawIconUrl, version);
    const iconMime = detectImageMimeType(rawIconUrl);
    const isSvg = iconMime === 'image/svg+xml';

    const icons = isSvg
      ? [
          { src: iconUrl, sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
          { src: iconUrl, sizes: '512x512', type: 'image/svg+xml', purpose: 'maskable' },
        ]
      : [
          { src: iconUrl, sizes: '192x192', type: iconMime, purpose: 'any' },
          { src: iconUrl, sizes: '512x512', type: iconMime, purpose: 'any' },
          { src: iconUrl, sizes: '512x512', type: iconMime, purpose: 'maskable' },
        ];

    const manifest = {
      id: '/',
      name: `${appName} — Sistema SaaS CRM`,
      short_name: appName.slice(0, 20),
      description: `${s.legal_name || appName} - Plataforma SaaS Omnicanal`,
      start_url: '/',
      scope: '/',
      display: 'standalone',
      orientation: 'any',
      background_color: s.page_bg_dark || '#090d16',
      theme_color: s.btn_bg_light || '#4f46e5',
      categories: ['business', 'productivity', 'communication'],
      icons,
    };

    res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.json(manifest);
  } catch (err) {
    res.status(500).json({ error: 'Error generando manifest PWA' });
  }
});

// Public bootstrap (loads global settings & theme rules for login & app)
router.get('/api/bootstrap', async (_req: Request, res: Response) => {
  try {
    let settingsRes = await db.query('SELECT * FROM system_settings WHERE id = 1');
    if ((settingsRes.rowCount ?? 0) === 0) {
      await db.query(`INSERT INTO system_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING`);
      settingsRes = await db.query('SELECT * FROM system_settings WHERE id = 1');
    }
    res.json({
      settings: settingsRes.rows[0] || null,
      dbEngine: db.getEngineMode(),
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// App Version & Live Update check for Web PWA and Native Android App
const APP_CURRENT_VERSION = '1.2.0';
const APP_BUILD_NUMBER = 120;
const APP_RELEASE_TIMESTAMP = Date.now();

router.get('/api/app-version', async (_req: Request, res: Response) => {
  res.json({
    version: APP_CURRENT_VERSION,
    buildNumber: APP_BUILD_NUMBER,
    releaseTimestamp: APP_RELEASE_TIMESTAMP,
    releaseNotes: 'Bandeja responsive estilo WhatsApp móvil, editor de fotos profesional, reproductor de audios con selector de velocidad y respuestas automáticas.',
    minSupportedVersion: '1.0.0',
    forceUpdate: false,
    apkDownloadUrl: 'https://github.com/nexus-crm-saas/releases/latest',
  });
});

// Rate limiting en memoria para /api/auth/login (máx 15 intentos por IP cada 5 minutos)
const loginAttempts = new Map<string, { count: number; resetAt: number }>();

function checkLoginRateLimit(ip: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  if (!entry || now > entry.resetAt) {
    loginAttempts.set(ip, { count: 1, resetAt: now + 5 * 60 * 1000 });
    return { allowed: true, retryAfterSec: 0 };
  }
  entry.count++;
  if (entry.count > 15) {
    return { allowed: false, retryAfterSec: Math.ceil((entry.resetAt - now) / 1000) };
  }
  return { allowed: true, retryAfterSec: 0 };
}

// Authentication: Login
router.post('/api/auth/login', async (req: Request, res: Response) => {
  try {
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const rl = checkLoginRateLimit(clientIp);
    if (!rl.allowed) {
      res.status(429).json({
        error: `Demasiados intentos de inicio de sesión. Intente nuevamente en ${rl.retryAfterSec} segundos.`,
      });
      return;
    }

    const { email, password } = req.body;
    if (!email || !password) {
      res.status(400).json({ error: 'Ingrese su correo electrónico y contraseña.' });
      return;
    }

    const userRes = await db.query(
      'SELECT * FROM users WHERE LOWER(email) = LOWER($1)',
      [String(email).trim()]
    );

    if (userRes.rowCount === 0) {
      res.status(401).json({ error: 'Credenciales inválidas. Verifique su correo o contraseña.' });
      return;
    }

    const user = userRes.rows[0];
    if (user.status !== 'active') {
      res.status(403).json({ error: 'Su cuenta de usuario se encuentra desactivada.' });
      return;
    }

    const validPassword = await bcrypt.compare(String(password), user.password_hash);
    if (!validPassword) {
      res.status(401).json({ error: 'Credenciales inválidas. Verifique su correo o contraseña.' });
      return;
    }

    loginAttempts.delete(clientIp);

    await db.query('UPDATE users SET last_login = CURRENT_TIMESTAMP WHERE id = $1', [user.id]);

    const role = await getRoleWithPermissions(user.role_id);
    const token = signToken({
      userId: user.id,
      email: user.email,
      roleId: user.role_id,
    });

    res.json({
      token,
      user: {
        id: user.id,
        full_name: user.full_name,
        email: user.email,
        phone: user.phone,
        job_title: user.job_title,
        department: user.department,
        role_id: user.role_id,
        avatar_url: user.avatar_url,
        status: user.status,
        monthly_quota: Number(user.monthly_quota),
        role,
      },
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// Get current session user
router.get('/api/auth/me', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userRes = await db.query('SELECT * FROM users WHERE id = $1', [req.user!.userId]);
    if (userRes.rowCount === 0) {
      res.status(404).json({ error: 'Usuario no encontrado' });
    
    }
    const user = userRes.rows[0];
    const role = await getRoleWithPermissions(user.role_id);
    let settingsRes = await db.query('SELECT * FROM system_settings WHERE id = 1');
    if ((settingsRes.rowCount ?? 0) === 0) {
      await db.query(`INSERT INTO system_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING`);
      settingsRes = await db.query('SELECT * FROM system_settings WHERE id = 1');
    }

    res.json({
      user: {
        id: user.id,
        full_name: user.full_name,
        email: user.email,
        phone: user.phone,
        job_title: user.job_title,
        department: user.department,
        role_id: user.role_id,
        avatar_url: user.avatar_url,
        status: user.status,
        monthly_quota: Number(user.monthly_quota),
        role,
      },
      settings: settingsRes.rows[0] || null,
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// Update current user's avatar or quick profile from sidebar
router.put('/api/auth/profile', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { full_name, avatar_url } = req.body;
    let storedAvatarUrl: string | null = avatar_url || null;
    if (storedAvatarUrl && storedAvatarUrl.startsWith('data:')) {
      const uploaded = await uploadMediaDataUrl({
        dataUrl: storedAvatarUrl,
        filename: `avatar-user-${req.user!.userId}`,
        folder: 'avatars',
      });
      storedAvatarUrl = uploaded.url;
    }
    const updated = await db.query(
      `UPDATE users
       SET full_name = COALESCE($1, full_name),
           avatar_url = COALESCE($2, avatar_url)
       WHERE id = $3
       RETURNING id, full_name, email, phone, job_title, department, role_id, avatar_url, status, monthly_quota`,
      [full_name || null, storedAvatarUrl, req.user!.userId]
    );
    res.json({ user: updated.rows[0] });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// Update System Settings (Tab 1 Global + Tab 2 Personalization)
router.put('/api/settings', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const b = req.body;
    let storedFavicon = b.favicon_url ?? null;
    if (typeof storedFavicon === 'string' && storedFavicon.startsWith('data:')) {
      const uploaded = await uploadMediaDataUrl({
        dataUrl: storedFavicon,
        filename: 'favicon',
        folder: 'branding',
      });
      storedFavicon = uploaded.url;
    }
    let storedPwaLogo = b.pwa_logo_url ?? null;
    if (typeof storedPwaLogo === 'string' && storedPwaLogo.startsWith('data:')) {
      const uploaded = await uploadMediaDataUrl({
        dataUrl: storedPwaLogo,
        filename: 'pwa-logo',
        folder: 'branding',
      });
      storedPwaLogo = uploaded.url;
    }
    const updated = await db.query(
      `UPDATE system_settings SET
        commercial_name = COALESCE($1, commercial_name),
        legal_name = COALESCE($2, legal_name),
        ruc = COALESCE($3, ruc),
        phone = COALESCE($4, phone),
        email = COALESCE($5, email),
        currency = COALESCE($6, currency),
        btn_bg_light = COALESCE($7, btn_bg_light),
        btn_text_light = COALESCE($8, btn_text_light),
        widget_bg_light = COALESCE($9, widget_bg_light),
        widget_border_light = COALESCE($10, widget_border_light),
        widget_accent_light = COALESCE($11, widget_accent_light),
        page_bg_light = COALESCE($12, page_bg_light),
        btn_bg_dark = COALESCE($13, btn_bg_dark),
        btn_text_dark = COALESCE($14, btn_text_dark),
        widget_bg_dark = COALESCE($15, widget_bg_dark),
        widget_border_dark = COALESCE($16, widget_border_dark),
        widget_accent_dark = COALESCE($17, widget_accent_dark),
        page_bg_dark = COALESCE($18, page_bg_dark),
        toast_style = COALESCE($19, toast_style),
        toast_position = COALESCE($20, toast_position),
        toast_position_mobile = COALESCE($30, toast_position_mobile),
        toast_position_tablet = COALESCE($31, toast_position_tablet),
        modal_style = COALESCE($21, modal_style),
        modal_position = COALESCE($22, modal_position),
        font_family = COALESCE($23, font_family),
        font_scale = COALESCE($24, font_scale),
        table_model = COALESCE($25, table_model),
        table_responsive_cards = COALESCE($26, table_responsive_cards),
        table_card_collapse_threshold = COALESCE($27, table_card_collapse_threshold),
        favicon_url = COALESCE($28, favicon_url),
        pwa_logo_url = COALESCE($29, pwa_logo_url),
        chat_theme = COALESCE($32, chat_theme),
        datepicker_style = COALESCE($33, datepicker_style),
        select_style = COALESCE($34, select_style),
        number_input_style = COALESCE($35, number_input_style),
        updated_at = CURRENT_TIMESTAMP
      WHERE id = 1
      RETURNING *`,
      [
        b.commercial_name ?? null,
        b.legal_name ?? null,
        b.ruc ?? null,
        b.phone ?? null,
        b.email ?? null,
        b.currency ?? null,
        b.btn_bg_light ?? null,
        b.btn_text_light ?? null,
        b.widget_bg_light ?? null,
        b.widget_border_light ?? null,
        b.widget_accent_light ?? null,
        b.page_bg_light ?? null,
        b.btn_bg_dark ?? null,
        b.btn_text_dark ?? null,
        b.widget_bg_dark ?? null,
        b.widget_border_dark ?? null,
        b.widget_accent_dark ?? null,
        b.page_bg_dark ?? null,
        b.toast_style ?? null,
        b.toast_position ?? null,
        b.modal_style ?? null,
        b.modal_position ?? null,
        b.font_family ?? null,
        b.font_scale ?? null,
        b.table_model ?? null,
        typeof b.table_responsive_cards === 'boolean' ? b.table_responsive_cards : null,
        b.table_card_collapse_threshold !== undefined ? Number(b.table_card_collapse_threshold) : null,
        storedFavicon,
        storedPwaLogo,
        b.toast_position_mobile ?? null,
        b.toast_position_tablet ?? null,
        b.chat_theme ?? null,
        b.datepicker_style ?? null,
        b.select_style ?? null,
        b.number_input_style ?? null,
      ]
    );

    res.json({ settings: updated.rows[0] });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// ============================================================================
// PESTAÑA 4 DE CONFIGURACIÓN: CONEXIONES OMNICANAL (WhatsApp QR/API, FB, IG, TikTok)
// ============================================================================
router.get('/api/connections', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  if (!(await requireGodMode(req, res))) return;
  try {
    const connRes = await db.query('SELECT * FROM channel_connections WHERE id = 1');
    const row = connRes.rows[0] || {};
    const runtime = getWhatsAppQrRuntimeState();

    if (runtime.status === 'awaiting_scan' && !runtime.qrDataUrl) {
      startWhatsAppQrSocket(false).catch(() => {});
    }

    const mergedConnections = {
      ...row,
      wa_qr_status: runtime.status,
      wa_qr_session_code:
        runtime.qrDataUrl ||
        ( row.wa_qr_session_code?.startsWith('data:image/')
          ? row.wa_qr_session_code
          : '' ),
      wa_qr_phone: runtime.phone || row.wa_qr_phone,
      wa_qr_device: runtime.device || row.wa_qr_device,
    };

    res.json({ connections: mergedConnections });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

router.put('/api/connections', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  if (!(await requireGodMode(req, res))) return;
  try {
    const b = req.body;

    // Si se envía un token de Facebook, intentar resolverlo automáticamente al Page Token oficial
    if (b.fb_access_token && String(b.fb_access_token).trim() !== '') {
      try {
        const resolved = await resolveFacebookPageToken(b.fb_access_token, b.fb_page_id);
        if (resolved.ok) {
          b.fb_access_token = resolved.pageToken;
          b.fb_page_id = resolved.pageId;
          b.fb_page_name = resolved.pageName;
          b.fb_connected = true;
          // Sincronizar en segundo plano sin trabar la respuesta HTTP
          syncFacebookConversations(resolved.pageId, resolved.pageToken).catch((e) => {
            console.warn('[FB-AUTO-SYNC] Aviso al sincronizar en guardado:', e);
          });
        }
      } catch (fbErr) {
        console.warn('[FB-PAGE-RESOLVE] Error resolviendo token de página:', fbErr);
      }
    }

    // Si los tokens de Instagram o TikTok están vacíos, marcarlos como desconectados
    if (b.ig_access_token !== undefined && (!b.ig_access_token || b.ig_access_token.includes('Demo') || b.ig_access_token === 'IGQVJTokenDirectMessagesSync2026')) {
      b.ig_connected = false;
    }
    if (b.tt_access_token !== undefined && (!b.tt_access_token || b.tt_access_token.includes('Demo') || b.tt_access_token === 'act.TikTokBusinessMessagingToken2026')) {
      b.tt_connected = false;
    }

    const updated = await db.query(
      `UPDATE channel_connections SET
        wa_active_mode = COALESCE($1, wa_active_mode),
        wa_qr_status = COALESCE($2, wa_qr_status),
        wa_qr_phone = COALESCE($3, wa_qr_phone),
        wa_qr_device = COALESCE($4, wa_qr_device),
        wa_qr_session_code = COALESCE($5, wa_qr_session_code),
        wa_api_status = COALESCE($6, wa_api_status),
        wa_phone_number_id = COALESCE($7, wa_phone_number_id),
        wa_business_account_id = COALESCE($8, wa_business_account_id),
        wa_access_token = COALESCE($9, wa_access_token),
        wa_verify_token = COALESCE($10, wa_verify_token),
        wa_mass_messaging_enabled = COALESCE($11, wa_mass_messaging_enabled),
        wa_chatbot_enabled = COALESCE($12, wa_chatbot_enabled),
        wa_chatbot_prompt = COALESCE($13, wa_chatbot_prompt),
        fb_connected = COALESCE($14, fb_connected),
        fb_page_name = COALESCE($15, fb_page_name),
        fb_page_id = COALESCE($16, fb_page_id),
        fb_access_token = COALESCE($17, fb_access_token),
        fb_auto_sync = COALESCE($18, fb_auto_sync),
        ig_connected = COALESCE($19, ig_connected),
        ig_username = COALESCE($20, ig_username),
        ig_account_id = COALESCE($21, ig_account_id),
        ig_access_token = COALESCE($22, ig_access_token),
        ig_sync_stories = COALESCE($23, ig_sync_stories),
        tt_connected = COALESCE($24, tt_connected),
        tt_account_handle = COALESCE($25, tt_account_handle),
        tt_client_key = COALESCE($26, tt_client_key),
        tt_access_token = COALESCE($27, tt_access_token),
        tt_sync_leads = COALESCE($28, tt_sync_leads),
        octuvia_api_key = COALESCE($29, octuvia_api_key),
        octuvia_account_id = COALESCE($30, octuvia_account_id),
        octuvia_webhook_secret = COALESCE($31, octuvia_webhook_secret),
        octuvia_platform = COALESCE($32, octuvia_platform),
        r2_account_id = COALESCE($33, r2_account_id),
        r2_access_key_id = COALESCE($34, r2_access_key_id),
        r2_secret_access_key = COALESCE($35, r2_secret_access_key),
        r2_bucket_name = COALESCE($36, r2_bucket_name),
        r2_public_url = COALESCE($37, r2_public_url),
        ai_enabled = COALESCE($38, ai_enabled),
        ai_provider = COALESCE($39, ai_provider),
        ai_api_key = COALESCE($40, ai_api_key),
        ai_base_url = COALESCE($41, ai_base_url),
        ai_model = COALESCE($42, ai_model),
        ai_embedding_model = COALESCE($43, ai_embedding_model),
        ai_temperature = COALESCE($44, ai_temperature),
        ai_max_tokens = COALESCE($45, ai_max_tokens),
        updated_at = CURRENT_TIMESTAMP
      WHERE id = 1
      RETURNING *`,
      [
        b.wa_active_mode ?? null,
        b.wa_qr_status ?? null,
        b.wa_qr_phone ?? null,
        b.wa_qr_device ?? null,
        b.wa_qr_session_code ?? null,
        b.wa_api_status ?? null,
        b.wa_phone_number_id ?? null,
        b.wa_business_account_id ?? null,
        b.wa_access_token ?? null,
        b.wa_verify_token ?? null,
        typeof b.wa_mass_messaging_enabled === 'boolean' ? b.wa_mass_messaging_enabled : null,
        typeof b.wa_chatbot_enabled === 'boolean' ? b.wa_chatbot_enabled : null,
        b.wa_chatbot_prompt ?? null,
        typeof b.fb_connected === 'boolean' ? b.fb_connected : null,
        b.fb_page_name ?? null,
        b.fb_page_id ?? null,
        b.fb_access_token ?? null,
        typeof b.fb_auto_sync === 'boolean' ? b.fb_auto_sync : null,
        typeof b.ig_connected === 'boolean' ? b.ig_connected : null,
        b.ig_username ?? null,
        b.ig_account_id ?? null,
        b.ig_access_token ?? null,
        typeof b.ig_sync_stories === 'boolean' ? b.ig_sync_stories : null,
        typeof b.tt_connected === 'boolean' ? b.tt_connected : null,
        b.tt_account_handle ?? null,
        b.tt_client_key ?? null,
        b.tt_access_token ?? null,
        typeof b.tt_sync_leads === 'boolean' ? b.tt_sync_leads : null,
        b.octuvia_api_key ?? null,
        b.octuvia_account_id ?? null,
        b.octuvia_webhook_secret ?? null,
        b.octuvia_platform ?? null,
        b.r2_account_id ?? null,
        b.r2_access_key_id ?? null,
        b.r2_secret_access_key ?? null,
        b.r2_bucket_name ?? null,
        b.r2_public_url ?? null,
        typeof b.ai_enabled === 'boolean' ? b.ai_enabled : null,
        b.ai_provider ?? null,
        b.ai_api_key ?? null,
        b.ai_base_url ?? null,
        b.ai_model ?? null,
        b.ai_embedding_model ?? null,
        b.ai_temperature !== undefined ? Number(b.ai_temperature) : null,
        b.ai_max_tokens !== undefined ? Number(b.ai_max_tokens) : null,
      ]
    );
    res.json({ connections: updated.rows[0] });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// Probar conexión del Motor de Inteligencia Artificial (Exclusivo Modo Dios)
router.post('/api/connections/ai/test', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  if (!(await requireGodMode(req, res))) return;
  try {
    const b = req.body || {};
    const result = await testAiProviderConnection({
      ai_provider: b.ai_provider,
      ai_api_key: b.ai_api_key,
      ai_base_url: b.ai_base_url,
      ai_model: b.ai_model,
      ai_embedding_model: b.ai_embedding_model,
      ai_temperature: b.ai_temperature !== undefined ? Number(b.ai_temperature) : undefined,
      ai_max_tokens: b.ai_max_tokens !== undefined ? Number(b.ai_max_tokens) : undefined,
    });
    res.status(result.ok ? 200 : 400).json({
      ...result,
      error: result.ok ? undefined : result.message,
    });
  } catch (err: any) {
    res.status(500).json({ ok: false, message: err?.message || 'Error probando conexión IA' });
  }
});

// ============================================================================
// ALMACENAMIENTO CLOUDFLARE R2 (S3-COMPATIBLE) — TEST Y STREAMING PRIVADO
// ============================================================================
router.post('/api/storage/r2/test', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  if (!(await requireGodMode(req, res))) return;
  try {
    const b = req.body || {};
    const result = await testR2Connection({
      accountId: b.r2_account_id,
      accessKeyId: b.r2_access_key_id,
      secretAccessKey: b.r2_secret_access_key,
      bucketName: b.r2_bucket_name,
      publicUrl: b.r2_public_url,
    });
    res.status(result.ok ? 200 : 400).json({
      ...result,
      error: result.ok ? undefined : result.message,
    });
  } catch (err: any) {
    res.status(500).json({ ok: false, message: err.message || 'Error probando conexión R2' });
  }
});

router.get('/api/media/r2/*', async (req: Request, res: Response) => {
  try {
    const key = decodeURIComponent(String((req.params as any)[0] || '').trim());
    if (!key) {
      res.status(400).json({ error: 'Archivo no especificado' });
      return;
    }
    const range = typeof req.headers.range === 'string' ? req.headers.range : undefined;
    const obj = await getR2Object(key, range);
    if (obj.ContentType) res.setHeader('Content-Type', obj.ContentType);
    if (obj.ContentLength !== undefined) res.setHeader('Content-Length', String(obj.ContentLength));
    if (obj.ContentRange) res.setHeader('Content-Range', obj.ContentRange);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    if (range && obj.ContentRange) {
      res.status(206);
    }
    const bodyStream = obj.Body as any;
    if (bodyStream && typeof bodyStream.pipe === 'function') {
      bodyStream.pipe(res);
    } else if (bodyStream && typeof bodyStream.transformToByteArray === 'function') {
      const bytes = await bodyStream.transformToByteArray();
      res.end(Buffer.from(bytes));
    } else {
      res.status(404).end();
    }
  } catch (err: any) {
    const status = err?.$metadata?.httpStatusCode === 404 ? 404 : 500;
    res.status(status).json({ error: err?.message || 'No se pudo obtener el archivo de R2' });
  }
});

// ============================================================================
// INTEGRACIÓN OCTUVIA API (https://api.octuvia.com/v1)
// ============================================================================
router.get('/api/octuvia/accounts', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  if (!(await requireGodMode(req, res))) return;
  try {
    const connRes = await db.query('SELECT octuvia_api_key, wa_access_token FROM channel_connections WHERE id = 1');
    const row = connRes.rows[0] || {};
    const apiKey = String(req.query.api_key || row.octuvia_api_key || row.wa_access_token || '').trim();
    if (!apiKey) return res.status(400).json({ error: 'Ingrese su API Key de Octuvia primero.' });
    const platform = req.query.platform ? `?platform=${encodeURIComponent(String(req.query.platform))}` : '';
    const r = await fetch(`https://api.octuvia.com/v1/accounts${platform}`, {
      headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) return res.status(r.status).json({ error: data?.message || data?.error || `Octuvia HTTP ${r.status}` });
    res.json(data);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Error consultando cuentas en Octuvia' });
  }
});

router.post('/api/octuvia/connect-links', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  if (!(await requireGodMode(req, res))) return;
  try {
    const connRes = await db.query('SELECT octuvia_api_key, wa_access_token FROM channel_connections WHERE id = 1');
    const row = connRes.rows[0] || {};
    const apiKey = String(req.body?.api_key || row.octuvia_api_key || row.wa_access_token || '').trim();
    if (!apiKey) return res.status(400).json({ error: 'Ingrese su API Key de Octuvia primero.' });
    const platform = String(req.body?.platform || 'whatsapp');
    const r = await fetch('https://api.octuvia.com/v1/connect-links', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ platform }),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) return res.status(r.status).json({ error: data?.message || data?.error || `Octuvia HTTP ${r.status}` });
    res.json(data);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Error creando Connect Link en Octuvia' });
  }
});

router.get('/api/octuvia/templates', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const connRes = await db.query('SELECT octuvia_api_key, octuvia_account_id, wa_access_token FROM channel_connections WHERE id = 1');
    const row = connRes.rows[0] || {};
    const apiKey = String(row.octuvia_api_key || row.wa_access_token || '').trim();
    const accountId = String(req.query.account_id || row.octuvia_account_id || '').trim();
    if (!apiKey || !accountId) {
      return res.status(400).json({ error: 'Configure la API Key y el Account ID de Octuvia primero.' });
    }
    const r = await fetch(`https://api.octuvia.com/v1/accounts/${encodeURIComponent(accountId)}/templates`, {
      headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) return res.status(r.status).json({ error: data?.message || data?.error || `Octuvia HTTP ${r.status}` });
    res.json(data);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Error consultando plantillas en Octuvia' });
  }
});

function extractOctuviaString(val: any): string {
  if (val == null) return '';
  if (typeof val === 'string') return val.trim();
  if (typeof val === 'number' || typeof val === 'boolean') return String(val);
  if (typeof val === 'object') {
    const candidates = [
      val.body,
      val.text,
      val.caption,
      val.title,
      val.message,
      val.value,
      val.content,
    ];
    for (const c of candidates) {
      const s = extractOctuviaString(c);
      if (s) return s;
    }
  }
  return '';
}

function formatLocalTimeHHMM(): string {
  try {
    return new Intl.DateTimeFormat('es-PE', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: process.env.TZ || 'America/Lima',
    }).format(new Date());
  } catch {
    return new Date().toTimeString().slice(0, 5);
  }
}

router.post('/api/webhooks/octuvia', async (req: Request, res: Response) => {
  try {
    const body = req.body || {};
    const eventType = String(body.event || body.type || 'unknown');
    const rootData = body.data || body.payload || body;
    const objData = rootData?.object || rootData;
    const msgObj = objData?.message || objData;
    console.log('[OCTUVIA-WEBHOOK]', eventType, JSON.stringify(body).slice(0, 800));

    // Manejar estados de entrega en tiempo real (message.sent / message.delivered / message.read)
    if (eventType === 'message.delivered' || eventType === 'message.read') {
      const nextStatus = eventType === 'message.read' ? 'read' : 'delivered';
      const extIds = [
        String(msgObj?.id || '').trim(),
        String(msgObj?.platform_message_id || '').trim(),
      ].filter(Boolean);
      if (extIds.length > 0) {
        const updStatus = await db.query(
          `UPDATE omnichannel_messages
           SET delivery_status = $1
           WHERE wa_message_id = ANY($2::text[])
           RETURNING id, conversation_id, delivery_status`,
          [nextStatus, extIds]
        );
        for (const row of updStatus.rows) {
          emitRealtimeEvent('message.status', {
            conversationId: row.conversation_id,
            messageId: row.id,
            deliveryStatus: row.delivery_status,
            delivery_status: row.delivery_status,
          });
        }
      }
      res.status(200).json({ received: true, statusUpdated: nextStatus });
      return;
    }

    // Manejar reacciones entrantes reales desde WhatsApp / Octuvia (data.object.object === 'reaction')
    const isOctuviaReaction =
      eventType === 'message.reaction' ||
      String(objData?.object || '').toLowerCase() === 'reaction' ||
      String(msgObj?.type || '').toLowerCase() === 'reaction';
    if (isOctuviaReaction) {
      const reactionObj =
        (msgObj?.content && typeof msgObj.content === 'object' ? msgObj.content.reaction : null) ||
        msgObj?.reaction ||
        objData;
      const targetExtId = String(
        objData?.message_id ||
          reactionObj?.message_id ||
          reactionObj?.target_message_id ||
          msgObj?.reply_to ||
          ''
      ).trim();
      const action = String(objData?.action || reactionObj?.action || 'added').toLowerCase();
      const reactEmoji =
        action === 'removed' ? '' : String(objData?.emoji || reactionObj?.emoji || msgObj?.emoji || '').trim();
      const reactorName = String(
        objData?.contact?.name || objData?.contact?.id || 'Contacto'
      ).trim();

      if (targetExtId) {
        const targetRes = await db.query(
          'SELECT * FROM omnichannel_messages WHERE wa_message_id = $1 LIMIT 1',
          [targetExtId]
        );
        if (targetRes.rowCount > 0) {
          const targetMsg = targetRes.rows[0];
          let current: Array<{ emoji: string; user_id?: number; user_name?: string }> = [];
          try {
            if (Array.isArray(targetMsg.reactions_json)) current = targetMsg.reactions_json;
            else if (typeof targetMsg.reactions_json === 'string')
              current = JSON.parse(targetMsg.reactions_json || '[]');
          } catch {
            current = [];
          }
          current = current.filter((r) => Number(r.user_id || 0) !== 0);
          if (reactEmoji) {
            current.push({ emoji: reactEmoji, user_id: 0, user_name: reactorName });
          }
          const updReact = await db.query(
            `UPDATE omnichannel_messages SET reactions_json = $1::jsonb WHERE id = $2 RETURNING *`,
            [JSON.stringify(current), targetMsg.id]
          );
          if (updReact.rows[0]) {
            emitRealtimeEvent('message.edited', {
              conversationId: updReact.rows[0].conversation_id,
              message: updReact.rows[0],
            });
          }
        } else {
          console.warn('[OCTUVIA-REACTION] No se encontró mensaje con wa_message_id:', targetExtId);
        }
      }
      res.status(200).json({ received: true, reaction: reactEmoji || 'removed', targetExtId });
      return;
    }

    // Ignorar ecos de mensajes salientes enviados por nosotros mismos
    const direction = String(
      msgObj?.direction || objData?.direction || rootData?.direction || ''
    ).toLowerCase();
    if (eventType === 'message.sent' || direction === 'outbound' || msgObj?.from_me === true) {
      res.status(200).json({ received: true, ignored: 'outbound' });
      return;
    }

    // Extraer multimedia entrante (image, video, audio, document, sticker, location) desde content.* o propiedades raíz
    const contentObj = (msgObj?.content && typeof msgObj.content === 'object' ? msgObj.content : msgObj) || {};
    const msgKind = String(msgObj?.type || contentObj?.type || '').toLowerCase();

    let incomingMediaType: 'none' | 'image' | 'video' | 'audio' | 'document' | 'sticker' = 'none';
    let incomingMediaUrl = '';
    let incomingMediaFilename = '';
    let incomingMediaMimetype = '';
    let incomingLocationText = '';

    const mediaCandidates: Array<{ kind: 'image' | 'video' | 'audio' | 'document' | 'sticker'; obj: any }> = [
      { kind: 'image', obj: contentObj.image || msgObj?.image },
      { kind: 'video', obj: contentObj.video || msgObj?.video },
      { kind: 'audio', obj: contentObj.audio || msgObj?.audio },
      { kind: 'document', obj: contentObj.document || msgObj?.document },
      { kind: 'sticker', obj: contentObj.sticker || msgObj?.sticker },
    ];

    for (const cand of mediaCandidates) {
      if (cand.obj && typeof cand.obj === 'object') {
        incomingMediaType = cand.kind;
        incomingMediaUrl = String(cand.obj.url || cand.obj.link || '').trim();
        incomingMediaFilename = String(cand.obj.filename || cand.obj.name || '').trim();
        incomingMediaMimetype = String(cand.obj.mime_type || cand.obj.mimetype || '').trim();
        const mediaId = String(cand.obj.id || cand.obj.media_id || '').trim();

        // Si Octuvia solo envió media_id (med_...) sin url directa, consultamos GET /v1/media/{media_id}
        if (!incomingMediaUrl && mediaId) {
          try {
            const connRes = await db.query('SELECT octuvia_api_key FROM channel_connections WHERE id = 1');
            const octKey = String(connRes.rows[0]?.octuvia_api_key || '').trim();
            if (octKey) {
              const mResp = await fetch(
                `https://api.octuvia.com/v1/media/${encodeURIComponent(mediaId)}`,
                { headers: { Authorization: `Bearer ${octKey}`, Accept: 'application/json' } }
              );
              if (mResp.ok) {
                const mJson = (await mResp.json().catch(() => ({}))) as any;
                incomingMediaUrl = String(mJson?.url || mJson?.data?.url || '').trim();
                incomingMediaFilename =
                  incomingMediaFilename || String(mJson?.filename || mJson?.data?.filename || '').trim();
                incomingMediaMimetype =
                  incomingMediaMimetype || String(mJson?.mime_type || mJson?.data?.mime_type || '').trim();
              }
            }
          } catch (mErr) {
            console.warn('[OCTUVIA-MEDIA-GET] Error obteniendo media_id:', (mErr as Error).message);
          }
        }
        break;
      }
    }

    const locObj = contentObj.location || msgObj?.location;
    if (locObj && typeof locObj === 'object' && (locObj.latitude !== undefined || locObj.lat !== undefined)) {
      const lat = locObj.latitude ?? locObj.lat;
      const lng = locObj.longitude ?? locObj.lng;
      const locName = String(locObj.name || locObj.address || '').trim();
      incomingLocationText = `${locName ? `${locName} ` : ''}https://maps.google.com/?q=${lat},${lng}`;
    }

    // Extraer datos estructurados de WhatsApp Flow (formulario nativo desplegable dentro de WhatsApp)
    let flowReplyData: Record<string, any> | null = null;
    let flowReplySummary = '';
    const rawFlowReply =
      contentObj?.flow_reply ??
      msgObj?.interactive?.nfm_reply?.response_json ??
      msgObj?.interactive?.nfm_reply;
    if (rawFlowReply) {
      let parsed: any = rawFlowReply;
      if (typeof parsed === 'string') {
        try {
          parsed = JSON.parse(parsed);
        } catch {
          parsed = null;
        }
      }
      if (parsed && typeof parsed === 'object') {
        if (typeof parsed.response_json === 'string') {
          try {
            parsed = JSON.parse(parsed.response_json);
          } catch {
            // keep outer
          }
        } else if (parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data)) {
          parsed = parsed.data;
        }
        const entries = Object.entries(parsed).filter(
          ([k, v]) => k !== 'flow_token' && v !== null && v !== undefined && String(v).trim() !== ''
        );
        if (entries.length > 0) {
          flowReplyData = Object.fromEntries(entries);
          flowReplySummary =
            'Formulario WhatsApp recibido:\n' +
            entries.map(([k, v]) => `• ${k}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`).join('\n');
        }
      }
    }

    // Extraer texto limpio (incluyendo interactive_reply y flow_reply oficiales de Octuvia)
    let incomingText =
      incomingLocationText ||
      flowReplySummary ||
      extractOctuviaString(contentObj?.interactive_reply?.title) ||
      extractOctuviaString(contentObj?.interactive_reply?.id) ||
      extractOctuviaString(contentObj?.flow_reply) ||
      extractOctuviaString(msgObj?.interactive?.button_reply?.title) ||
      extractOctuviaString(msgObj?.interactive?.button_reply?.id) ||
      extractOctuviaString(msgObj?.interactive?.list_reply?.title) ||
      extractOctuviaString(msgObj?.interactive?.list_reply?.id) ||
      extractOctuviaString(msgObj?.button?.text) ||
      extractOctuviaString(contentObj?.image?.caption) ||
      extractOctuviaString(contentObj?.video?.caption) ||
      extractOctuviaString(contentObj?.document?.caption) ||
      extractOctuviaString(msgObj?.content) ||
      extractOctuviaString(msgObj?.text) ||
      extractOctuviaString(msgObj?.body) ||
      extractOctuviaString(msgObj?.caption) ||
      extractOctuviaString(objData?.text) ||
      extractOctuviaString(objData?.body);

    if (!incomingText && incomingMediaType !== 'none') {
      incomingText =
        incomingMediaType === 'image'
          ? '[Foto]'
          : incomingMediaType === 'video'
          ? '[Video]'
          : incomingMediaType === 'audio'
          ? '[Nota de voz]'
          : incomingMediaType === 'document'
          ? `[Documento: ${incomingMediaFilename || 'Archivo'}]`
          : incomingMediaType === 'sticker'
          ? '[Sticker]'
          : `[${msgKind || 'Archivo'}]`;
    }

    const senderHandle =
      extractOctuviaString(msgObj?.from) ||
      extractOctuviaString(msgObj?.from_number) ||
      extractOctuviaString(msgObj?.phone) ||
      extractOctuviaString(msgObj?.sender?.phone) ||
      extractOctuviaString(msgObj?.sender?.id) ||
      extractOctuviaString(msgObj?.contact?.phone) ||
      extractOctuviaString(msgObj?.contact?.wa_id) ||
      extractOctuviaString(objData?.from) ||
      extractOctuviaString(objData?.contact?.phone) ||
      extractOctuviaString(objData?.sender_id) ||
      extractOctuviaString(rootData?.from);

    const senderName =
      extractOctuviaString(msgObj?.sender?.name) ||
      extractOctuviaString(msgObj?.contact?.name) ||
      extractOctuviaString(msgObj?.profile_name) ||
      extractOctuviaString(objData?.contact?.name) ||
      extractOctuviaString(objData?.sender_name) ||
      senderHandle ||
      'Cliente Octuvia';

    const rawPlatform = String(
      msgObj?.platform || objData?.platform || rootData?.platform || body?.platform || 'whatsapp'
    ).toLowerCase();
    const channel = ['whatsapp', 'facebook', 'instagram', 'tiktok'].includes(rawPlatform)
      ? rawPlatform
      : 'whatsapp';

    const octuviaConvId = String(
      msgObj?.conversation_id || objData?.conversation_id || rootData?.conversation_id || ''
    ).trim();

    if (senderHandle && (incomingText || incomingMediaType !== 'none')) {
      let convId: number;
      const existing = await db.query<{ id: number }>(
        `SELECT id FROM omnichannel_conversations WHERE channel = $1 AND contact_handle = $2 LIMIT 1`,
        [channel, senderHandle]
      );
      const nowTime = formatLocalTimeHHMM();
      if (existing.rowCount > 0) {
        convId = existing.rows[0].id;
        await db.query(
          `UPDATE omnichannel_conversations
           SET last_message_text = $1,
               last_message_time = $2,
               unread_count = unread_count + 1,
               octuvia_conversation_id = CASE WHEN $4 <> '' THEN $4 ELSE octuvia_conversation_id END,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $3`,
          [incomingText.slice(0, 140), nowTime, convId, octuviaConvId]
        );
      } else {
        const insConv = await db.query<{ id: number }>(
          `INSERT INTO omnichannel_conversations (channel, contact_name, contact_handle, unread_count, last_message_text, last_message_time, octuvia_conversation_id)
           VALUES ($1, $2, $3, 1, $4, $5, $6) RETURNING id`,
          [channel, senderName, senderHandle, incomingText.slice(0, 140), nowTime, octuviaConvId]
        );
        convId = insConv.rows[0].id;
      }

      const convRow = (
        await db.query('SELECT * FROM omnichannel_conversations WHERE id = $1', [convId])
      ).rows[0];

      const incomingWaMsgId = String(msgObj?.id || msgObj?.platform_message_id || '').trim();
      const insMsg = await db.query(
        `INSERT INTO omnichannel_messages
           (conversation_id, sender_type, sender_name, body, delivery_via, time_label, delivery_status, media_type, media_url, media_filename, media_mimetype, wa_message_id)
         VALUES ($1, 'contact', $2, $3, 'wa-api', $4, 'read', $5, $6, $7, $8, $9) RETURNING *`,
        [
          convId,
          senderName,
          incomingText,
          nowTime,
          incomingMediaType,
          incomingMediaUrl,
          incomingMediaFilename,
          incomingMediaMimetype,
          incomingWaMsgId,
        ]
      );
      emitRealtimeEvent('message.new', {
        conversationId: convId,
        message: insMsg.rows[0],
        conversation: convRow,
      });

      // Si el cliente envió un formulario nativo WhatsApp Flow, guardar automáticamente todos sus datos en el CRM
      if (flowReplyData && Object.keys(flowReplyData).length > 0) {
        try {
          const cleanPhone = String(senderHandle || '').replace(/\D+/g, '');
          const existingContact = await db.query<any>(
            `SELECT * FROM crm_contacts
             WHERE ($1 <> '' AND regexp_replace(phone, '\\D', '', 'g') = $1)
                OR LOWER(full_name) = LOWER($2)
             ORDER BY id ASC LIMIT 1`,
            [cleanPhone, senderName]
          );
          let contactId: number;
          let existingCustom: Record<string, any> = {};
          if (existingContact.rowCount > 0) {
            contactId = existingContact.rows[0].id;
            const rawCf = existingContact.rows[0].custom_fields_json;
            if (rawCf && typeof rawCf === 'object') existingCustom = { ...rawCf };
            else if (typeof rawCf === 'string') {
              try {
                existingCustom = JSON.parse(rawCf) || {};
              } catch {
                existingCustom = {};
              }
            }
          } else {
            const insC = await db.query<{ id: number }>(
              `INSERT INTO crm_contacts (full_name, phone, contact_type) VALUES ($1, $2, 'individual') RETURNING id`,
              [senderName, senderHandle]
            );
            contactId = insC.rows[0].id;
          }

          const updates: Record<string, string> = {};
          const savedLabels: string[] = [];
          for (const [rawKey, rawVal] of Object.entries(flowReplyData)) {
            const val = typeof rawVal === 'object' ? JSON.stringify(rawVal) : String(rawVal).trim();
            if (!val) continue;
            const k = rawKey
              .toLowerCase()
              .normalize('NFD')
              .replace(/[\u0300-\u036f]/g, '')
              .replace(/[^a-z0-9_]/g, '');

            if (['name', 'nombre', 'fullname', 'nombrecompleto', 'nombres', 'cliente'].includes(k)) {
              updates.full_name = val.slice(0, 160);
              savedLabels.push('Nombre');
            } else if (['email', 'correo', 'mail', 'correoelectronico', 'e_mail'].includes(k)) {
              updates.email = val.slice(0, 160);
              savedLabels.push('Correo');
            } else if (['company', 'empresa', 'razonsocial', 'negocio', 'compania'].includes(k)) {
              updates.company = val.slice(0, 160);
              savedLabels.push('Empresa');
            } else if (['phone', 'telefono', 'celular', 'movil', 'whatsapp'].includes(k)) {
              updates.phone = val.slice(0, 60);
              savedLabels.push('Teléfono');
            } else if (['dni', 'ruc', 'taxid', 'documento', 'cedula', 'nit'].includes(k)) {
              updates.tax_id = val.slice(0, 40);
              savedLabels.push('DNI/RUC');
            } else if (['job', 'cargo', 'puesto', 'jobposition'].includes(k)) {
              updates.job_position = val.slice(0, 120);
              savedLabels.push('Cargo');
            } else if (['address', 'direccion', 'ciudad', 'distrito', 'ubicacion'].includes(k)) {
              updates.address = val.slice(0, 240);
              savedLabels.push('Dirección');
            } else if (['website', 'web', 'sitioweb', 'url'].includes(k)) {
              updates.website = val.slice(0, 180);
              savedLabels.push('Web');
            } else {
              existingCustom[rawKey] = val;
              savedLabels.push(rawKey);
            }
          }

          const setParts: string[] = ['custom_fields_json = $1::jsonb', 'updated_at = CURRENT_TIMESTAMP'];
          const params: any[] = [JSON.stringify(existingCustom)];
          for (const [col, val] of Object.entries(updates)) {
            params.push(val);
            setParts.push(`${col} = $${params.length}`);
          }
          params.push(contactId);
          await db.query(`UPDATE crm_contacts SET ${setParts.join(', ')} WHERE id = $${params.length}`, params);

          if (updates.full_name) {
            await db.query(`UPDATE omnichannel_conversations SET contact_name = $1 WHERE id = $2`, [
              updates.full_name,
              convId,
            ]);
          }

          const { createSystemChatEvent } = await import('./bot-engine');
          await createSystemChatEvent(
            convId,
            'crm_contact_updated',
            `Datos del formulario WhatsApp guardados en CRM (${savedLabels.join(', ')})`,
            { contact_id: contactId, fields: flowReplyData },
            'Bot CRM'
          );
          emitRealtimeEvent('conversation.update', { conversationId: convId, contactId });
        } catch (flowSaveErr) {
          console.error('[OCTUVIA-WEBHOOK] Error guardando flow_reply en CRM:', (flowSaveErr as Error).message);
        }
      }

      import('./bot-engine')
        .then(({ handleIncomingMessageForBot }) => handleIncomingMessageForBot(convId, incomingText))
        .catch((botErr) => console.error('[BOT-ENGINE] Error procesando mensaje:', botErr));
    }

    emitRealtimeEvent('inbox.refresh', { source: 'octuvia', event: eventType });
    res.status(200).json({ received: true, event: eventType });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Verificar y Reconectar Fan Page de Facebook Messenger (Meta Graph API)
router.post('/api/connections/facebook/verify', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  if (!(await requireGodMode(req, res))) return;
  try {
    const { token, page_id, page_name } = req.body;
    const cleanToken = String(token || '').trim();
    const cleanPageId = String(page_id || '').trim();

    if (!cleanToken) {
      res.status(400).json({ error: 'Ingrese el Token de Acceso de Meta o Facebook.' });
      return;
    }

    const resolved = await resolveFacebookPageToken(cleanToken, cleanPageId);
    if (!resolved.ok) {
      await db.query('UPDATE channel_connections SET fb_connected = false WHERE id = 1');
      res.status(400).json({ error: resolved.error || 'Token de Meta o Facebook inválido.' });
      return;
    }

    const updated = await db.query(
      `UPDATE channel_connections SET
        fb_connected = true,
        fb_page_name = $1,
        fb_page_id = $2,
        fb_access_token = $3
      WHERE id = 1
      RETURNING *`,
      [resolved.pageName || page_name || 'Página de Facebook', resolved.pageId, resolved.pageToken]
    );

    // Sincronizar mensajes inmediatamente
    const syncRes = await syncFacebookConversations(resolved.pageId, resolved.pageToken);

    res.json({
      success: true,
      connections: updated.rows[0],
      pageName: resolved.pageName,
      pageId: resolved.pageId,
      syncedConversations: syncRes.conversationsCount,
      syncedMessages: syncRes.messagesCount,
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// Desconectar Facebook
router.post('/api/connections/facebook/disconnect', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  if (!(await requireGodMode(req, res))) return;
  try {
    const updated = await db.query(
      `UPDATE channel_connections SET fb_connected = false WHERE id = 1 RETURNING *`
    );
    res.json({ success: true, connections: updated.rows[0] });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// Verificar / Conectar Instagram Direct
router.post('/api/connections/instagram/verify', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  if (!(await requireGodMode(req, res))) return;
  try {
    const { username, account_id, token } = req.body;
    const cleanToken = String(token || '').trim();
    const cleanId = String(account_id || '').trim();

    if (!cleanToken || cleanToken === 'IGQVJTokenDirectMessagesSync2026' || cleanToken.includes('Demo')) {
      await db.query('UPDATE channel_connections SET ig_connected = false WHERE id = 1');
      res.status(400).json({
        error: 'Token de Instagram inválido o sin configurar. Ingrese un token real de Instagram Graph API.',
      });
      return;
    }

    const updated = await db.query(
      `UPDATE channel_connections SET
        ig_connected = true,
        ig_username = COALESCE($1, ig_username),
        ig_account_id = COALESCE($2, ig_account_id),
        ig_access_token = $3
      WHERE id = 1
      RETURNING *`,
      [username || null, cleanId || null, cleanToken]
    );

    res.json({ success: true, connections: updated.rows[0] });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// Desconectar Instagram
router.post('/api/connections/instagram/disconnect', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  if (!(await requireGodMode(req, res))) return;
  try {
    const updated = await db.query(
      `UPDATE channel_connections SET ig_connected = false WHERE id = 1 RETURNING *`
    );
    res.json({ success: true, connections: updated.rows[0] });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// Verificar / Conectar TikTok Business
router.post('/api/connections/tiktok/verify', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  if (!(await requireGodMode(req, res))) return;
  try {
    const { handle, client_key, token } = req.body;
    const cleanToken = String(token || '').trim();

    if (!cleanToken || cleanToken === 'act.TikTokBusinessMessagingToken2026' || cleanToken.includes('Demo')) {
      await db.query('UPDATE channel_connections SET tt_connected = false WHERE id = 1');
      res.status(400).json({
        error: 'Token de TikTok Business inválido o sin configurar. Ingrese un Access Token comercial real de TikTok Developers.',
      });
      return;
    }

    const updated = await db.query(
      `UPDATE channel_connections SET
        tt_connected = true,
        tt_account_handle = COALESCE($1, tt_account_handle),
        tt_client_key = COALESCE($2, tt_client_key),
        tt_access_token = $3
      WHERE id = 1
      RETURNING *`,
      [handle || null, client_key || null, cleanToken]
    );

    res.json({ success: true, connections: updated.rows[0] });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// Desconectar TikTok
router.post('/api/connections/tiktok/disconnect', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  if (!(await requireGodMode(req, res))) return;
  try {
    const updated = await db.query(
      `UPDATE channel_connections SET tt_connected = false WHERE id = 1 RETURNING *`
    );
    res.json({ success: true, connections: updated.rows[0] });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// Acciones del Servidor QR Interno de WhatsApp Web (Motor Real Baileys Multi-Device)
router.post('/api/connections/whatsapp-qr/action', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  if (!(await requireGodMode(req, res))) return;
  try {
    const { action, phone } = req.body;

    if (action === 'disconnect') {
      await disconnectWhatsAppQrSession();
      await db.query("DELETE FROM omnichannel_conversations WHERE channel = 'whatsapp'").catch(() => {});
    } else if (action === 'generate_qr') {
      await generateNewWhatsAppQrSession();
      await db.query("DELETE FROM omnichannel_conversations WHERE channel = 'whatsapp'").catch(() => {});
    }

    const runtime = getWhatsAppQrRuntimeState();
    const updated = await db.query(
      `UPDATE channel_connections SET
        wa_active_mode = 'qr',
        wa_qr_status = $1,
        wa_qr_session_code = $2,
        wa_qr_phone = COALESCE($3, wa_qr_phone),
        updated_at = CURRENT_TIMESTAMP
      WHERE id = 1
      RETURNING *`,
      [
        runtime.status,
        runtime.qrDataUrl || 'AWAITING_QR',
        phone || runtime.phone || null,
      ]
    );

    emitRealtimeEvent('wa.status', runtime);
    const row = updated.rows[0] || {};
    res.json({
      connections: {
        ...row,
        wa_qr_status: runtime.status,
        wa_qr_session_code: runtime.qrDataUrl || '',
        wa_qr_phone: runtime.phone || row.wa_qr_phone,
        wa_qr_device: runtime.device || row.wa_qr_device,
      },
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// ============================================================================
// BANDEJA DE MENSAJES OMNICANAL (WhatsApp, Facebook, Instagram, TikTok)
// ============================================================================
// Estado ligero de sincronización de WhatsApp (para el indicador de progreso)
interface NetworkSyncTaskState {
  active: boolean;
  channel: 'whatsapp' | 'instagram' | 'facebook' | 'all';
  title: string;
  detail: string;
  pct: number;
  startedAt: number;
}

let activeNetworkSync: NetworkSyncTaskState | null = null;
let networkSyncTimeout: NodeJS.Timeout | null = null;

function setNetworkSync(
  channel: 'whatsapp' | 'instagram' | 'facebook' | 'all',
  title: string,
  detail: string,
  pct = 35
) {
  if (networkSyncTimeout) clearTimeout(networkSyncTimeout);
  activeNetworkSync = {
    active: true,
    channel,
    title,
    detail,
    pct,
    startedAt: Date.now(),
  };
  networkSyncTimeout = setTimeout(() => {
    activeNetworkSync = null;
  }, 45000);
}

function clearNetworkSync() {
  if (networkSyncTimeout) clearTimeout(networkSyncTimeout);
  activeNetworkSync = null;
}

router.get('/api/inbox/sync-status', requireAuth, (_req: AuthenticatedRequest, res: Response) => {
  const wa = getWhatsAppSyncState();

  if (activeNetworkSync && activeNetworkSync.active) {
    res.json({
      active: true,
      channel: activeNetworkSync.channel,
      title: activeNetworkSync.title,
      detail: activeNetworkSync.detail,
      pct: activeNetworkSync.pct,
      chats: wa.chats || 0,
      totalMessages: wa.totalMessages || 0,
      processedMessages: wa.processedMessages || 0,
      elapsedMs: Date.now() - activeNetworkSync.startedAt,
    });
    return;
  }

  if (wa.active) {
    const total = wa.totalMessages;
    const pct = total > 0 ? Math.min(99, Math.round((wa.processedMessages / total) * 100)) : 20;
    const detail =
      total > 0
        ? `${wa.processedMessages.toLocaleString('es-PE')} de ${total.toLocaleString('es-PE')} mensajes · ${wa.chats.toLocaleString('es-PE')} chats`
        : 'Conectando con WhatsApp y recibiendo mensajes...';
    res.json({
      active: true,
      channel: 'whatsapp',
      title: 'Sincronizando chats de WhatsApp',
      detail,
      pct,
      chats: wa.chats,
      totalMessages: wa.totalMessages,
      processedMessages: wa.processedMessages,
      elapsedMs: wa.elapsedMs,
    });
  
  }

  res.json({
    active: false,
    channel: 'all',
    title: '',
    detail: '',
    pct: 0,
    chats: 0,
    totalMessages: 0,
    processedMessages: 0,
    elapsedMs: 0,
  });




});

// Stream SSE en tiempo real para la Bandeja Omnicanal y Conexiones
router.get('/api/inbox/events', async (req: Request, res: Response) => {
  const headerAuth = req.headers.authorization;
  const tokenFromHeader = headerAuth && headerAuth.startsWith('Bearer ') ? headerAuth.slice(7) : '';
  const tokenFromQuery = typeof req.query.token === 'string' ? req.query.token : '';
  const token = tokenFromHeader || tokenFromQuery;

  if (!token) {
    res.status(401).json({ error: 'Token requerido para eventos en tiempo real.' });
    return;
  }

  const user = await authenticateToken(token);
  if (!user) {
    res.status(401).json({ error: 'Token inválido o expirado.' });
    return;
  }

  registerSseClient(user.userId, req, res);
});

// Sincronización incremental tras reconexión SSE
router.get('/api/inbox/changes', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const sinceMessageId = Number(req.query.since_message_id || 0);
    const activeConvId = req.query.active_conv_id ? Number(req.query.active_conv_id) : null;

    const [convRes, msgRes] = await Promise.all([
      db.query('SELECT * FROM omnichannel_conversations ORDER BY updated_at DESC, id ASC'),
      activeConvId
        ? db.query(
            'SELECT * FROM omnichannel_messages WHERE conversation_id = $1 AND id > $2 ORDER BY id ASC',
            [activeConvId, sinceMessageId]
          )
        : db.query(
            'SELECT * FROM omnichannel_messages WHERE id > $1 ORDER BY id ASC LIMIT 200',
            [sinceMessageId]
          ),
    ]);

    res.json({
      conversations: convRes.rows.map((c) => ({
        ...c,
        estimated_value: Number(c.estimated_value),
        tags_json:
          typeof c.tags_json === 'string'
            ? c.tags_json
            : JSON.stringify(Array.isArray(c.tags_json) ? c.tags_json : []),
      })),
      newMessages: msgRes.rows,
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

function isPrivateOrLoopbackIp(ip: string): boolean {
  const clean = ip.replace(/^::ffff:/, '');
  if (clean === '::1' || clean === '0.0.0.0') return true;
  if (net.isIPv4(clean)) {
    const parts = clean.split('.').map(Number);
    if (parts[0] === 10 || parts[0] === 127 || parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
  }
  if (net.isIPv6(clean)) {
    const lower = clean.toLowerCase();
    if (lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80')) return true;
  }
  return false;
}

async function isSafePublicUrl(rawUrl: string): Promise<boolean> {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) return false;
    if (net.isIP(host)) return !isPrivateOrLoopbackIp(host);
    const resolved = await dns.lookup(host, { all: true });
    if (!resolved || resolved.length === 0) return false;
    return resolved.every((entry) => !isPrivateOrLoopbackIp(entry.address));
  } catch {
    return false;
  }
}

// Link Preview estilo WhatsApp / Telegram para enlaces en chats (Open Graph)
const linkPreviewCache = new Map<string, { data: any; ts: number }>();
router.get('/api/link-preview', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const targetUrl = String(req.query.url || '').trim();
  if (!targetUrl || (!targetUrl.startsWith('http://') && !targetUrl.startsWith('https://'))) {
    res.status(400).json({ error: 'URL requerida con protocolo http o https' });
    return;
  }

  if (!(await isSafePublicUrl(targetUrl))) {
    res.status(400).json({ error: 'URL no permitida.' });
    return;
  }

  const cached = linkPreviewCache.get(targetUrl);
  if (cached && Date.now() - cached.ts < 60 * 60 * 1000) {
    res.json(cached.data);
    return;
  }

  let domain = '';
  try {
    domain = new URL(targetUrl).hostname.replace(/^www\./, '');
  } catch {
    domain = targetUrl;
  }

  const favicon = `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=128`;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);

    const resp = await fetch(targetUrl, {
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36 WhatsApp/2.24.12',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
        'Accept-Language': 'es-PE,es;q=0.9,en-US;q=0.8,en;q=0.7',
      },
    });
    clearTimeout(timer);

    const html = await resp.text();

    const getMeta = (props: string[]): string => {
      for (const prop of props) {
        const regex1 = new RegExp(`<meta[^>]+(?:property|name)=["'](?:og:|twitter:)?${prop}["'][^>]+content=["']([^"']+)["']`, 'i');
        const regex2 = new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["'](?:og:|twitter:)?${prop}["']`, 'i');
        const m1 = html.match(regex1);
        if (m1 && m1[1]) return m1[1].trim();
        const m2 = html.match(regex2);
        if (m2 && m2[1]) return m2[1].trim();
      }
      return '';
    };

    let title = getMeta(['title', 'og:title', 'twitter:title']);
    if (!title) {
      const tMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
      if (tMatch && tMatch[1]) title = tMatch[1].trim();
    }

    let description = getMeta(['description', 'og:description', 'twitter:description']);
    let image = getMeta(['image', 'image:src', 'image:url', 'og:image', 'og:image:url', 'og:image:secure_url', 'twitter:image', 'twitter:image:src', 'thumbnail']);
    let siteName = getMeta(['site_name', 'og:site_name', 'application-name']) || domain;

    if (image && !image.startsWith('http://') && !image.startsWith('https://') && !image.startsWith('data:')) {
      try {
        image = new URL(image, targetUrl).href;
      } catch {
        image = '';
      }
    }

    const unescapeHtmlEntities = (str: string) =>
      str
        .replace(/&amp;/g, '&')
        .replace(/&quot;/g, '"')
        .replace(/&#039;/g, "'")
        .replace(/&apos;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>');

    const result = {
      url: targetUrl,
      title: title ? unescapeHtmlEntities(title) : domain,
      description: description ? unescapeHtmlEntities(description).slice(0, 200) : '',
      image: image || '',
      favicon,
      domain,
      siteName: siteName ? unescapeHtmlEntities(siteName) : domain,
    };

    linkPreviewCache.set(targetUrl, { data: result, ts: Date.now() });
    res.json(result);
  } catch {
    const fallback = {
      url: targetUrl,
      title: domain,
      description: targetUrl,
      image: '',
      favicon,
      domain,
      siteName: domain,
    };
    res.json(fallback);
  }
});

router.get('/api/inbox', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const activeConvId = req.query.active_conv_id
      ? Number(req.query.active_conv_id)
      : (req.query.conversation_id ? Number(req.query.conversation_id) : null);
    const includeAll = req.query.all_messages === 'true';

    let messagesQuery = 'SELECT * FROM omnichannel_messages ORDER BY id ASC';
    let messagesParams: any[] = [];

    if (!includeAll) {
      if (activeConvId) {
        messagesQuery = 'SELECT * FROM omnichannel_messages WHERE conversation_id = $1 ORDER BY id ASC';
        messagesParams = [activeConvId];
      } else {
        messagesQuery = `
          SELECT * FROM omnichannel_messages 
          WHERE conversation_id = (SELECT id FROM omnichannel_conversations ORDER BY updated_at DESC LIMIT 1)
          ORDER BY id ASC
        `;
      }
    }

    const [convRes, msgRes, connRes, qrRes, tagsRes, notesRes, usersRes] = await Promise.all([
      db.query('SELECT * FROM omnichannel_conversations ORDER BY updated_at DESC, id ASC'),
      db.query(messagesQuery, messagesParams),
      db.query('SELECT * FROM channel_connections WHERE id = 1'),
      db.query('SELECT * FROM quick_replies ORDER BY shortcut ASC'),
      db.query('SELECT * FROM crm_tags ORDER BY id ASC'),
      db.query('SELECT * FROM conversation_notes ORDER BY created_at DESC'),
      db.query(
        'SELECT id, full_name, email, job_title, avatar_url, tags_json FROM users WHERE status = $1 ORDER BY id ASC',
        ['active']
      ),
    ]);

    const row = connRes.rows[0] || {};
    const runtime = getWhatsAppQrRuntimeState();
    const requesterIsSuperAdmin = req.user ? await isSuperAdminUser(req.user.userId) : false;

    const connectionsPayload = requesterIsSuperAdmin
      ? {
          ...row,
          wa_qr_status: runtime.status,
          wa_qr_session_code: runtime.qrDataUrl || '',
          wa_qr_phone: runtime.phone || row.wa_qr_phone,
          wa_qr_device: runtime.device || row.wa_qr_device,
        }
      : {
          wa_active_mode: row.wa_active_mode || 'qr',
          wa_qr_status: runtime.status,
          wa_qr_phone: runtime.phone || row.wa_qr_phone || '',
          wa_qr_device: runtime.device || row.wa_qr_device || '',
          wa_qr_session_code: '',
          wa_api_status: row.wa_api_status || 'disconnected',
          wa_mass_messaging_enabled: Boolean(row.wa_mass_messaging_enabled),
          wa_chatbot_enabled: Boolean(row.wa_chatbot_enabled),
          fb_connected: Boolean(row.fb_connected),
          fb_page_name: row.fb_page_name || '',
          ig_connected: Boolean(row.ig_connected),
          ig_username: row.ig_username || '',
          tt_connected: Boolean(row.tt_connected),
          tt_account_handle: row.tt_account_handle || '',
          octuvia_platform: row.octuvia_platform || 'whatsapp',
          ai_enabled: Boolean(row.ai_enabled),
          ai_provider: row.ai_provider || 'gemini',
          ai_model: row.ai_model || '',
        };

    res.json({
      conversations: convRes.rows.map((c) => ({
        ...c,
        estimated_value: Number(c.estimated_value),
        tags_json:
          typeof c.tags_json === 'string'
            ? c.tags_json
            : JSON.stringify(Array.isArray(c.tags_json) ? c.tags_json : []),
      })),
      messages: msgRes.rows,
      connections: connectionsPayload,
      quickReplies: qrRes.rows,
      tags: tagsRes.rows,
      notes: notesRes.rows,
      users: usersRes.rows.map((u) => ({
        ...u,
        tags_json:
          typeof u.tags_json === 'string'
            ? u.tags_json
            : JSON.stringify(Array.isArray(u.tags_json) ? u.tags_json : []),
      })),
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// Sincronizar manualmente chats de WhatsApp Business o WhatsApp Normal
router.post('/api/inbox/sync-whatsapp', requireAuth, async (_req: AuthenticatedRequest, res: Response) => {
  try {
    const result = await triggerManualWhatsAppFullSync();
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// Sincronizar mensajes reales de Facebook Messenger desde Meta Graph API
router.post('/api/inbox/sync-facebook', requireAuth, async (_req: AuthenticatedRequest, res: Response) => {
  try {
    const connRes = await db.query('SELECT fb_connected, fb_page_id, fb_access_token FROM channel_connections WHERE id = 1');
    const conn = connRes.rows[0];
    if (!conn || !conn.fb_connected || !conn.fb_access_token) {
      res.status(400).json({ error: 'Facebook Messenger no está conectado. Conéctelo en Configuración -> Conexiones.' });
      return;
    }

    setNetworkSync('facebook', 'Sincronizando Facebook Messenger', 'Descargando conversaciones y mensajes de la Fan Page...', 45);

    try {
      const syncRes = await syncFacebookConversations(conn.fb_page_id, conn.fb_access_token);
      if (!syncRes.success) {
        res.status(400).json({ error: syncRes.error || 'Error al sincronizar Facebook.' });
        return;
      }

      const countRes = await db.query("SELECT COUNT(*) as count FROM omnichannel_conversations WHERE channel = 'facebook'");
      res.json({
        synced: true,
        totalConversations: Number(countRes.rows[0]?.count ?? 0),
        syncedConversations: syncRes.conversationsCount,
        syncedMessages: syncRes.messagesCount,
      });
    } finally {
      clearNetworkSync();
    }
  } catch (err) {
    clearNetworkSync();
    res.status(500).json({ error: (err as Error).message });
  }
});

// Sincronizar mensajes reales de Instagram Direct desde Meta Graph API
router.post('/api/inbox/sync-instagram', requireAuth, async (_req: AuthenticatedRequest, res: Response) => {
  try {
    const connRes = await db.query(
      'SELECT ig_connected, ig_account_id, ig_username, ig_access_token, fb_page_id, fb_access_token FROM channel_connections WHERE id = 1'
    );
    const conn = connRes.rows[0];
    if (!conn || !conn.ig_connected || !conn.ig_access_token) {
      res.status(400).json({ error: 'Instagram no está conectado. Conéctelo en Configuración -> Conexiones.' });
      return;
    }

    setNetworkSync(
      'instagram',
      `Sincronizando ${conn.ig_username || 'Instagram Direct'}`,
      'Consultando mensajes y conversaciones de Meta Graph API...',
      40
    );

    try {
      const syncRes = await syncInstagramConversations(
        conn.ig_account_id,
        conn.ig_access_token,
        conn.fb_page_id,
        conn.fb_access_token
      );

      const countRes = await db.query(
        "SELECT COUNT(*) as count FROM omnichannel_conversations WHERE channel = 'instagram'"
      );

      res.json({
        synced: syncRes.success,
        totalConversations: Number(countRes.rows[0]?.count ?? 0),
        syncedConversations: syncRes.conversationsCount,
        syncedMessages: syncRes.messagesCount,
        message:
          syncRes.conversationsCount > 0
            ? `Se sincronizaron ${syncRes.conversationsCount} conversaciones y ${syncRes.messagesCount} mensajes de Instagram.`
            : 'Instagram sincronizado correctamente. Si tienes DMs que no aparecen, asegúrate de activar "Permitir acceso a los mensajes" en la app de Instagram.',
        error: syncRes.error,
      });
    } finally {
      clearNetworkSync();
    }
  } catch (err) {
    clearNetworkSync();
    res.status(500).json({ error: (err as Error).message });
  }
});

// Sincronizar todas las redes conectadas a la vez (WhatsApp, Instagram, Facebook)
router.post('/api/inbox/sync-all', requireAuth, async (_req: AuthenticatedRequest, res: Response) => {
  try {
    setNetworkSync(
      'all',
      'Sincronizando todas las redes',
      'Descargando mensajes de WhatsApp, Instagram y Facebook...',
      30
    );

    const connRes = await db.query('SELECT * FROM channel_connections WHERE id = 1');
    const conn = connRes.rows[0] || {};

    const tasks: Promise<any>[] = [];

    // WhatsApp
    if (conn.wa_qr_status === 'connected') {
      tasks.push(
        triggerManualWhatsAppFullSync().catch((e) => ({
          channel: 'whatsapp',
          error: (e as Error).message,
        }))
      );
    }

    // Instagram
    if (conn.ig_connected && conn.ig_access_token) {
      tasks.push(
        syncInstagramConversations(
          conn.ig_account_id,
          conn.ig_access_token,
          conn.fb_page_id,
          conn.fb_access_token
        ).catch((e) => ({
          channel: 'instagram',
          error: (e as Error).message,
        }))
      );
    }

    // Facebook
    if (conn.fb_connected && conn.fb_access_token) {
      tasks.push(
        syncFacebookConversations(conn.fb_page_id, conn.fb_access_token).catch((e) => ({
          channel: 'facebook',
          error: (e as Error).message,
        }))
      );
    }

    const results = await Promise.allSettled(tasks);
    clearNetworkSync();

    const counts = await db.query(
      `SELECT channel, COUNT(*) as count FROM omnichannel_conversations GROUP BY channel`
    );

    res.json({
      synced: true,
      channelsCount: counts.rows,
      tasksRan: tasks.length,
      results,
    });
  } catch (err) {
    clearNetworkSync();
    res.status(500).json({ error: (err as Error).message });
  }
});

// Crear o iniciar una nueva conversación con un contacto (Añadir Contacto / Iniciar Chat)
router.post('/api/inbox/conversations', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { contact_name, contact_handle, channel = 'whatsapp' } = req.body;
    if (!contact_name || !contact_handle) {
      res.status(400).json({ error: 'Nombre y número o contacto son obligatorios.' });
    
    }
    const cleanName = String(contact_name).trim();
    const cleanHandle = String(contact_handle).trim();

    // Comprobar si ya existe el chat con ese handle
    const existing = await db.query(
      'SELECT id FROM omnichannel_conversations WHERE contact_handle = $1 LIMIT 1',
      [cleanHandle]
    );
    if (existing.rowCount && existing.rowCount > 0) {
      res.json({ id: existing.rows[0].id, alreadyExists: true });
    
    }

    const colors = ['#2563eb', '#059669', '#d97706', '#7c3aed', '#db2777', '#0891b2', '#0d9488'];
    const randomColor = colors[Math.floor(Math.random() * colors.length)];
    const ins = await db.query(
      `INSERT INTO omnichannel_conversations
       (channel, contact_name, contact_handle, avatar_color, unread_count, estimated_value, tag, tags_json, last_message_text, last_message_time)
       VALUES ($1, $2, $3, $4, 0, 0, 'Nuevo', '[]', 'Conversación iniciada', 'Ahora')
       RETURNING id`,
      [channel, cleanName, cleanHandle, randomColor]
    );

    res.json({ id: ins.rows[0].id, success: true });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// Enviar mensaje (Texto o Respuesta Rápida con Audio, Video, Documento, Foto) desde la Bandeja Omnicanal
router.post('/api/inbox/conversations/:id/messages', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const convId = Number(req.params.id);
    const {
      body,
      media_type = 'none',
      media_url = '',
      media_filename = '',
      media_mimetype = '',
      media_original_size = 0,
      reply_to_id = null,
      reply_to_sender = '',
      reply_to_body = '',
      reply_to_media_url = '',
      reply_to_media_type = 'none',
      delivery_status = 'read',
    } = req.body;

    const cleanBody = String(body || '').trim();
    const hasMedia = media_type && media_type !== 'none' && Boolean(media_url);

    if (!cleanBody && !hasMedia) {
      res.status(400).json({ error: 'El mensaje o archivo adjunto no puede estar vacío.' });
      return;
    }

    const convRes = await db.query('SELECT * FROM omnichannel_conversations WHERE id = $1', [convId]);
    if (convRes.rowCount === 0) {
      res.status(404).json({ error: 'Conversación no encontrada.' });
      return;
    }

    const conv = convRes.rows[0];
    const connRes = await db.query('SELECT * FROM channel_connections WHERE id = 1');
    const conn = connRes.rows[0];
    const userRes = await db.query('SELECT full_name FROM users WHERE id = $1', [req.user!.userId]);
    const agentName = userRes.rows[0]?.full_name || 'Agente';

    const mediaFallbackLabel =
      media_type === 'image'
        ? '[Foto]'
        : media_type === 'sticker'
        ? ''
        : media_type === 'video'
        ? '[Video]'
        : media_type === 'audio'
        ? ''
        : media_type === 'document'
        ? `[Documento: ${media_filename || 'Archivo'}]`
        : '';
    const finalBody = cleanBody || mediaFallbackLabel;

    // Subir/comprimir archivo a Cloudflare R2 (o /uploads local) ANTES de enviar por Octuvia API
    // para contar con una URL pública real para imágenes, videos, audios y documentos.
    let storedMediaUrl = media_url || '';
    let storedMediaFilename = media_filename || '';
    let storedMediaMimetype = media_mimetype || '';
    if (hasMedia && storedMediaUrl.startsWith('data:')) {
      const uploaded = await uploadMediaDataUrl({
        dataUrl: storedMediaUrl,
        filename: storedMediaFilename || `${media_type || 'file'}`,
        mimeType: storedMediaMimetype,
        folder: 'messages',
        originalSizeBytes: Number(media_original_size || 0) || undefined,
      });
      storedMediaUrl = uploaded.url;
      storedMediaFilename = storedMediaFilename || uploaded.filename;
      storedMediaMimetype = storedMediaMimetype || uploaded.mimeType;
    }

    const publicBaseUrl = String(
      process.env.CRM_PUBLIC_URL || `${req.protocol}://${req.get('host')}`
    ).replace(/\/+$/, '');
    const absoluteMediaUrl =
      storedMediaUrl && storedMediaUrl.startsWith('/')
        ? `${publicBaseUrl}${storedMediaUrl}`
        : storedMediaUrl;

    let deliveryVia = 'meta';
    let waMsgId = '';
    let initialDeliveryStatus = 'sent';

    if (conv.channel === 'whatsapp') {
      deliveryVia = conn.wa_active_mode === 'api' ? 'wa-api' : 'wa-qr';
      if (conn.wa_active_mode === 'api' && conn.octuvia_api_key && conn.octuvia_account_id) {
        try {
          const locMatch = cleanBody.match(/maps\.google\.com\/\?q=(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/i);
          let octResp: globalThis.Response | null = null;

          // Si tenemos archivo binario (dataUrl base64), enviarlo directo a Octuvia vía multipart/form-data
          // (Octuvia convierte WebM/Opus a M4A automáticamente y soporta image/video/audio/document sin depender de URL externa)
          if (hasMedia && typeof media_url === 'string' && media_url.startsWith('data:')) {
            const m = media_url.match(/^data:([^;]+);base64,(.+)$/s);
            if (m) {
              const rawMime = (m[1] || storedMediaMimetype || 'application/octet-stream').split(';')[0].trim();
              const buf = Buffer.from(m[2], 'base64');
              const octType =
                media_type === 'sticker'
                  ? 'image'
                  : (['image', 'video', 'audio', 'document'].includes(media_type) ? media_type : 'document');
              const fname =
                storedMediaFilename ||
                (octType === 'image'
                  ? 'imagen.jpg'
                  : octType === 'video'
                  ? 'video.mp4'
                  : octType === 'audio'
                  ? 'audio.webm'
                  : 'documento.pdf');

              const form = new FormData();
              form.append('account_id', conn.octuvia_account_id);
              form.append('to', conv.contact_handle);
              form.append('type', octType);
              if (cleanBody && octType !== 'audio') {
                form.append('caption', cleanBody);
              }
              if (octType === 'document') {
                form.append('filename', fname);
              }
              form.append('file', new Blob([buf], { type: rawMime }), fname);

              octResp = await fetch('https://api.octuvia.com/v1/messages', {
                method: 'POST',
                headers: {
                  Authorization: `Bearer ${conn.octuvia_api_key}`,
                  Accept: 'application/json',
                },
                body: form,
              });
            }
          }

          // Si no fue multipart (ej. URL remota ya subida, ubicación o texto), enviar JSON oficial Octuvia ({ url })
          if (!octResp) {
            let octPayload: Record<string, any> = {
              account_id: conn.octuvia_account_id,
              to: conv.contact_handle,
            };

            if (hasMedia && absoluteMediaUrl && /^https?:\/\//i.test(absoluteMediaUrl)) {
              if (media_type === 'image' || media_type === 'sticker') {
                octPayload = {
                  ...octPayload,
                  type: 'image',
                  image: { url: absoluteMediaUrl, ...(cleanBody ? { caption: cleanBody } : {}) },
                };
              } else if (media_type === 'video') {
                octPayload = {
                  ...octPayload,
                  type: 'video',
                  video: { url: absoluteMediaUrl, ...(cleanBody ? { caption: cleanBody } : {}) },
                };
              } else if (media_type === 'audio') {
                octPayload = {
                  ...octPayload,
                  type: 'audio',
                  audio: { url: absoluteMediaUrl },
                };
              } else if (media_type === 'document') {
                octPayload = {
                  ...octPayload,
                  type: 'document',
                  document: {
                    url: absoluteMediaUrl,
                    filename: storedMediaFilename || 'documento.pdf',
                    ...(cleanBody ? { caption: cleanBody } : {}),
                  },
                };
              }
            } else if (locMatch) {
              octPayload = {
                ...octPayload,
                type: 'location',
                location: {
                  latitude: Number(locMatch[1]),
                  longitude: Number(locMatch[2]),
                  name: 'Ubicación compartida',
                },
              };
            } else if (finalBody.trim()) {
              octPayload = {
                ...octPayload,
                type: 'text',
                text: { body: finalBody.trim() },
              };
            } else {
              octPayload = {};
            }

            if (octPayload.type) {
              octResp = await fetch('https://api.octuvia.com/v1/messages', {
                method: 'POST',
                headers: {
                  Authorization: `Bearer ${conn.octuvia_api_key}`,
                  'Content-Type': 'application/json',
                  Accept: 'application/json',
                },
                body: JSON.stringify(octPayload),
              });
            }
          }

          if (octResp) {
            if (octResp.ok) {
              // Empezar en 'sent' (1 check) para que los webhooks reales message.delivered / message.read actualicen los checks
              initialDeliveryStatus = 'sent';
              const octJson = (await octResp.json().catch(() => ({}))) as any;
              waMsgId = String(
                octJson?.id || octJson?.data?.id || octJson?.platform_message_id || ''
              );
            } else {
              const errTxt = await octResp.text().catch(() => '');
              console.warn('[OCTUVIA-SEND] Error Octuvia:', octResp.status, errTxt.slice(0, 350));
            }
          }
        } catch (octErr) {
          console.warn('[OCTUVIA-SEND] Error enviando por Octuvia API:', (octErr as Error).message);
        }
      } else if (conn.wa_active_mode !== 'api') {
        const qrRes = await sendWhatsAppQrDirectMessage(conv.contact_handle, cleanBody, {
          mediaType: media_type,
          mediaUrl: media_url,
          mediaFilename: media_filename,
          mediaMimetype: media_mimetype,
        });
        if (qrRes && qrRes.waMessageId) {
          waMsgId = qrRes.waMessageId;
        }
      }
    } else if (conv.channel === 'facebook') {
      deliveryVia = 'meta';
      initialDeliveryStatus = 'sent';
      if (conn.fb_connected && conn.fb_access_token) {
        const fbRes = await sendFacebookMessage(conn.fb_access_token, conv.contact_handle, cleanBody);
        if (fbRes.success) {
          initialDeliveryStatus = 'delivered';
        } else {
          console.warn('[FB-SEND] Aviso enviando a Facebook Messenger:', fbRes.error);
        }
      }
    } else if (conv.channel === 'instagram') {
      deliveryVia = 'meta';
      initialDeliveryStatus = 'sent';
      const igToken = conn.ig_access_token || conn.fb_access_token;
      if (conn.ig_connected && igToken) {
        const igRes = await sendInstagramMessage(igToken, conv.contact_handle, cleanBody);
        if (igRes.success) {
          initialDeliveryStatus = 'delivered';
        } else {
          console.warn('[IG-SEND] Aviso enviando a Instagram Direct:', igRes.error);
        }
      }
    } else if (conv.channel === 'tiktok') {
      deliveryVia = 'tiktok';
      initialDeliveryStatus = 'read';
    } else {
      initialDeliveryStatus = 'read';
    }

    const timeLabel = formatLocalTimeHHMM();

    // Eliminar mensaje placeholder si existía
    await db.query(
      `DELETE FROM omnichannel_messages
       WHERE conversation_id = $1
         AND (body LIKE 'Chat activo de WhatsApp%' OR body LIKE 'Conversación de WhatsApp con%')`,
      [convId]
    );

    let finalReplyMediaUrl = reply_to_media_url || '';
    let finalReplyMediaType = reply_to_media_type || 'none';
    if (reply_to_id && (!finalReplyMediaUrl || finalReplyMediaType === 'none')) {
      const origMsg = await db.query(
        'SELECT media_url, media_type FROM omnichannel_messages WHERE id = $1 LIMIT 1',
        [Number(reply_to_id)]
      );
      if ((origMsg.rowCount ?? 0) > 0) {
        finalReplyMediaUrl = origMsg.rows[0].media_url || finalReplyMediaUrl;
        finalReplyMediaType = origMsg.rows[0].media_type || finalReplyMediaType;
      }
    }

    const insertedMsg = await db.query(
      `INSERT INTO omnichannel_messages
       (conversation_id, sender_type, sender_name, body, delivery_via, time_label, media_type, media_url, media_filename, media_mimetype, delivery_status, reply_to_id, reply_to_sender, reply_to_body, reply_to_media_url, reply_to_media_type, wa_message_id)
       VALUES ($1, 'agent', $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
       RETURNING *`,
      [
        convId,
        agentName,
        finalBody,
        deliveryVia,
        timeLabel,
        media_type || 'none',
        storedMediaUrl,
        storedMediaFilename,
        storedMediaMimetype,
        initialDeliveryStatus,
        reply_to_id ? Number(reply_to_id) : null,
        reply_to_sender || '',
        reply_to_body || '',
        finalReplyMediaUrl,
        finalReplyMediaType,
        waMsgId,
      ]
    );

    const updatedConvRes = await db.query(
      `UPDATE omnichannel_conversations
       SET last_message_text = $1,
           last_message_time = $2,
           unread_count = 0,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $3
       RETURNING *`,
      [finalBody, timeLabel, convId]
    );

    const updatedConv = updatedConvRes.rows[0];
    emitRealtimeEvent('message.new', {
      conversationId: convId,
      message: insertedMsg.rows[0],
      conversation: updatedConv
        ? {
            ...updatedConv,
            estimated_value: Number(updatedConv.estimated_value),
            tags_json:
              typeof updatedConv.tags_json === 'string'
                ? updatedConv.tags_json
                : JSON.stringify(Array.isArray(updatedConv.tags_json) ? updatedConv.tags_json : []),
          }
        : null,
    });

    res.status(201).json({ message: insertedMsg.rows[0] });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// Cargar mensajes de una conversación específica de forma instantánea (0ms latency switch)
router.get('/api/inbox/conversations/:id/messages', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const convId = Number(req.params.id);
    const msgRes = await db.query(
      'SELECT * FROM omnichannel_messages WHERE conversation_id = $1 ORDER BY id ASC',
      [convId]
    );
    res.json(msgRes.rows);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Error al obtener mensajes de la conversación' });
  }
});

// Reenviar mensaje (Texto, Fotos, Videos, Audios, Docs) a una o varias conversaciones
router.post('/api/inbox/messages/:id/forward', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const origMsgId = Number(req.params.id);
    const { target_conversation_ids } = req.body;
    if (!Array.isArray(target_conversation_ids) || target_conversation_ids.length === 0) {
      res.status(400).json({ error: 'Debe seleccionar al menos un chat de destino.' });
    
    }

    const origMsgRes = await db.query('SELECT * FROM omnichannel_messages WHERE id = $1', [origMsgId]);
    if (origMsgRes.rowCount === 0) {
      res.status(404).json({ error: 'Mensaje original no encontrado.' });
    
    }
    const origMsg = origMsgRes.rows[0];

    const connRes = await db.query('SELECT * FROM channel_connections WHERE id = 1');
    const conn = connRes.rows[0];
    const userRes = await db.query('SELECT full_name FROM users WHERE id = $1', [req.user!.userId]);
    const agentName = userRes.rows[0]?.full_name || 'Agente';

    const timeLabel = formatLocalTimeHHMM();

    let forwardedCount = 0;
    const insertedMessages = [];

    for (const targetId of target_conversation_ids) {
      const convRes = await db.query('SELECT * FROM omnichannel_conversations WHERE id = $1', [Number(targetId)]);
      if (convRes.rowCount === 0) continue;
      const conv = convRes.rows[0];

      let deliveryVia = 'meta';
      let waMsgId = '';
      let initialDeliveryStatus = 'sent';

      if (conv.channel === 'whatsapp') {
        deliveryVia = conn.wa_active_mode === 'api' ? 'wa-api' : 'wa-qr';
        if (conn.wa_active_mode !== 'api') {
          try {
            const qrRes = await sendWhatsAppQrDirectMessage(
              conv.contact_handle,
              origMsg.body,
              {
                mediaType: origMsg.media_type,
                mediaUrl: origMsg.media_url,
                mediaFilename: origMsg.media_filename,
                mediaMimetype: origMsg.media_mimetype,
              },
              { isForwarded: true }
            );
            if (qrRes && qrRes.waMessageId) {
              waMsgId = qrRes.waMessageId;
            }
          } catch (sendErr) {
            console.error('[FORWARD-WA-ERR]', sendErr);
          }
        }
      } else {
        initialDeliveryStatus = 'read';
      }

      const inserted = await db.query(
        `INSERT INTO omnichannel_messages
         (conversation_id, sender_type, sender_name, body, delivery_via, time_label, media_type, media_url, media_filename, media_mimetype, delivery_status, is_forwarded, wa_message_id)
         VALUES ($1, 'agent', $2, $3, $4, $5, $6, $7, $8, $9, $10, true, $11)
         RETURNING *`,
        [
          conv.id,
          agentName,
          origMsg.body,
          deliveryVia,
          timeLabel,
          origMsg.media_type || 'none',
          origMsg.media_url || '',
          origMsg.media_filename || '',
          origMsg.media_mimetype || '',
          initialDeliveryStatus,
          waMsgId,
        ]
      );
      insertedMessages.push(inserted.rows[0]);

      const snippet = origMsg.body || (origMsg.media_type === 'image' ? '[Foto]' : `[${origMsg.media_type}]`);
      await db.query(
        `UPDATE omnichannel_conversations
         SET last_message_text = $1,
             last_message_time = $2,
             unread_count = 0,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $3`,
        [snippet, timeLabel, conv.id]
      );

      forwardedCount++;
    }

    res.json({ success: true, count: forwardedCount, messages: insertedMessages });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Error reenviando mensaje' });
  }
});

// Editar mensaje de chat
router.put('/api/inbox/messages/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    const { body } = req.body;
    const cleanBody = String(body || '').trim();
    if (!cleanBody) {
      res.status(400).json({ error: 'El contenido del mensaje no puede estar vacío.' });
      return;
    }

    const checkRes = await db.query('SELECT * FROM omnichannel_messages WHERE id = $1', [id]);
    if (checkRes.rowCount === 0) {
      res.status(404).json({ error: 'Mensaje no encontrado.' });
      return;
    }
    const orig = checkRes.rows[0];

    const updated = await db.query(
      `UPDATE omnichannel_messages
       SET body = $1,
           is_edited = true
       WHERE id = $2
       RETURNING *`,
      [cleanBody, id]
    );

    // Actualizar último mensaje de la conversación si es necesario
    await db.query(
      `UPDATE omnichannel_conversations
       SET last_message_text = $1,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $2`,
      [cleanBody, orig.conversation_id]
    );

    emitRealtimeEvent('message.edited', {
      conversationId: orig.conversation_id,
      message: updated.rows[0],
    });
    res.json({ success: true, message: updated.rows[0] });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Error al editar mensaje' });
  }
});

// Eliminar mensaje de chat
router.delete('/api/inbox/messages/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    const { permanent = false } = (req.body as any) || {};

    const checkRes = await db.query('SELECT * FROM omnichannel_messages WHERE id = $1', [id]);
    if (checkRes.rowCount === 0) {
      res.status(404).json({ error: 'Mensaje no encontrado.' });
      return;
    }
    const orig = checkRes.rows[0];

    if (permanent) {
      await db.query('DELETE FROM omnichannel_messages WHERE id = $1', [id]);
    } else {
      await db.query(
        `UPDATE omnichannel_messages
         SET is_deleted = true,
             body = '🚫 Este mensaje fue eliminado',
             media_type = 'none',
             media_url = '',
             media_filename = '',
             media_mimetype = ''
         WHERE id = $1`,
        [id]
      );
    }

    // Actualizar último mensaje de la conversación
    const lastMsgRes = await db.query(
      'SELECT body, time_label FROM omnichannel_messages WHERE conversation_id = $1 ORDER BY id DESC LIMIT 1',
      [orig.conversation_id]
    );
    if (lastMsgRes.rowCount && lastMsgRes.rowCount > 0) {
      const last = lastMsgRes.rows[0];
      await db.query(
        `UPDATE omnichannel_conversations
         SET last_message_text = $1,
             last_message_time = $2,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $3`,
        [last.body, last.time_label, orig.conversation_id]
      );
    }

    emitRealtimeEvent('message.deleted', {
      conversationId: orig.conversation_id,
      messageId: id,
      permanent: Boolean(permanent),
      lastMessageText: lastMsgRes.rows[0]?.body,
      lastMessageTime: lastMsgRes.rows[0]?.time_label,
    });
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Error al eliminar mensaje' });
  }
});

// Actualizar perfil del contacto (nombre, teléfono/handle y foto/avatar)
const handleUpdateConversationProfile = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return res.status(400).json({ error: 'ID inválido' });
    const { contact_name, contact_handle, avatar_url } = req.body || {};
    const cleanName = typeof contact_name === 'string' ? contact_name.trim() : '';
    if (!cleanName) return res.status(400).json({ error: 'El nombre del contacto es obligatorio' });

    const existingRes = await db.query('SELECT * FROM omnichannel_conversations WHERE id = $1', [id]);
    if (existingRes.rowCount === 0) return res.status(404).json({ error: 'Conversación no encontrada' });
    const prev = existingRes.rows[0];

    const nextHandle =
      typeof contact_handle === 'string' && contact_handle.trim()
        ? contact_handle.trim()
        : prev.contact_handle;
    let nextAvatar =
      typeof avatar_url === 'string' ? avatar_url.trim() : prev.avatar_url || '';
    if (nextAvatar && nextAvatar.startsWith('data:')) {
      const uploaded = await uploadMediaDataUrl({
        dataUrl: nextAvatar,
        filename: `contact-${id}`,
        folder: 'avatars',
      });
      nextAvatar = uploaded.url;
    }

    const updRes = await db.query(
      `UPDATE omnichannel_conversations
       SET contact_name = $1,
           contact_handle = $2,
           avatar_url = $3,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $4
       RETURNING *`,
      [cleanName, nextHandle, nextAvatar, id]
    );
    const updated = updRes.rows[0];
    emitRealtimeEvent('conversation.update', { conversation: updated });
    res.json({ conversation: updated });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Error al actualizar contacto' });
  }
};
router.put('/api/inbox/conversations/:id/profile', requireAuth, handleUpdateConversationProfile);
router.post('/api/inbox/conversations/:id/profile', requireAuth, handleUpdateConversationProfile);

// Reaccionar a un mensaje (toggle por usuario y emoji)
router.post('/api/inbox/messages/:id/react', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return res.status(400).json({ error: 'ID inválido' });
    const emoji = String(req.body?.emoji || '').trim();
    if (!emoji) return res.status(400).json({ error: 'Reacción requerida' });

    const msgRes = await db.query('SELECT * FROM omnichannel_messages WHERE id = $1', [id]);
    if (msgRes.rowCount === 0) return res.status(404).json({ error: 'Mensaje no encontrado' });
    const msg = msgRes.rows[0];

    let current: Array<{ emoji: string; user_id?: number; user_name?: string }> = [];
    try {
      if (Array.isArray(msg.reactions_json)) current = msg.reactions_json;
      else if (typeof msg.reactions_json === 'string') current = JSON.parse(msg.reactions_json || '[]');
    } catch {
      current = [];
    }

    const userId = req.user?.userId || 0;
    const userName = req.user?.email || 'Agente';
    const existingIdx = current.findIndex(
      (r) => r.emoji === emoji && Number(r.user_id || 0) === Number(userId)
    );
    const removing = existingIdx >= 0;
    if (removing) {
      current.splice(existingIdx, 1);
    } else {
      // Mantener una reacción activa por agente (como WhatsApp)
      current = current.filter((r) => Number(r.user_id || 0) !== Number(userId));
      current.push({ emoji, user_id: userId, user_name: userName });
    }

    // Enviar o quitar reacción real en WhatsApp vía Octuvia API si el mensaje tiene wa_message_id (msg_...)
    const extMsgId = String(msg.wa_message_id || '').trim();
    if (extMsgId) {
      try {
        const connRes = await db.query(
          'SELECT wa_active_mode, octuvia_api_key FROM channel_connections WHERE id = 1'
        );
        const connRow = connRes.rows[0];
        if (connRow?.wa_active_mode === 'api' && connRow?.octuvia_api_key) {
          const reactUrl = `https://api.octuvia.com/v1/messages/${encodeURIComponent(extMsgId)}/reactions`;
          const octReactResp = await fetch(reactUrl, {
            method: removing ? 'DELETE' : 'POST',
            headers: {
              Authorization: `Bearer ${connRow.octuvia_api_key}`,
              'Content-Type': 'application/json',
              Accept: 'application/json',
            },
            ...(removing ? {} : { body: JSON.stringify({ emoji }) }),
          });
          if (!octReactResp.ok) {
            const errTxt = await octReactResp.text().catch(() => '');
            console.warn('[OCTUVIA-REACT] Respuesta:', octReactResp.status, errTxt.slice(0, 200));
          }
        }
      } catch (rErr) {
        console.warn('[OCTUVIA-REACT] Error enviando reacción:', (rErr as Error).message);
      }
    }

    const updRes = await db.query(
      `UPDATE omnichannel_messages SET reactions_json = $1::jsonb WHERE id = $2 RETURNING *`,
      [JSON.stringify(current), id]
    );
    const updated = updRes.rows[0];
    emitRealtimeEvent('message.edited', {
      conversationId: updated.conversation_id,
      message: updated,
    });
    res.json({ message: updated });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Error al reaccionar' });
  }
});

// Fijar / desfijar un mensaje en el chat
router.post('/api/inbox/messages/:id/pin', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return res.status(400).json({ error: 'ID inválido' });

    const msgRes = await db.query('SELECT * FROM omnichannel_messages WHERE id = $1', [id]);
    if (msgRes.rowCount === 0) return res.status(404).json({ error: 'Mensaje no encontrado' });
    const nextPinned = !Boolean(msgRes.rows[0].is_pinned);

    const updRes = await db.query(
      `UPDATE omnichannel_messages SET is_pinned = $1 WHERE id = $2 RETURNING *`,
      [nextPinned, id]
    );
    const updated = updRes.rows[0];
    emitRealtimeEvent('message.edited', {
      conversationId: updated.conversation_id,
      message: updated,
    });
    res.json({ message: updated });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Error al fijar mensaje' });
  }
});

// ============================================================================
// RESPUESTAS AUTOMÁTICAS / RÁPIDAS CON SLASH ("/") Y MULTIMEDIA (AUDIO, VIDEO, DOC, FOTO)
// ============================================================================
router.post('/api/inbox/quick-replies', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const {
      shortcut,
      title,
      body,
      media_type = 'none',
      media_url = '',
      media_filename = '',
      media_mimetype = '',
    } = req.body;

    const cleanShortcut = String(shortcut || '')
      .trim()
      .replace(/^\/+/, '')
      .toLowerCase()
      .replace(/\s+/g, '_');

    if (!cleanShortcut || !title) {
      res.status(400).json({ error: 'El comando (/atajo) y el título son obligatorios.' });
    
    }

    let storedQrMediaUrl = media_url || '';
    if (storedQrMediaUrl && storedQrMediaUrl.startsWith('data:')) {
      const uploaded = await uploadMediaDataUrl({
        dataUrl: storedQrMediaUrl,
        filename: media_filename || cleanShortcut,
        mimeType: media_mimetype,
        folder: 'quick-replies',
      });
      storedQrMediaUrl = uploaded.url;
    }

    const created = await db.query(
      `INSERT INTO quick_replies (shortcut, title, body, media_type, media_url, media_filename, media_mimetype)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *`,
      [
        cleanShortcut,
        String(title).trim(),
        String(body || '').trim(),
        media_type || 'none',
        storedQrMediaUrl,
        media_filename || '',
        media_mimetype || '',
      ]
    );

    res.status(201).json({ quickReply: created.rows[0] });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

router.put('/api/inbox/quick-replies/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    const {
      shortcut,
      title,
      body,
      media_type = 'none',
      media_url = '',
      media_filename = '',
      media_mimetype = '',
    } = req.body;

    const cleanShortcut = String(shortcut || '')
      .trim()
      .replace(/^\/+/, '')
      .toLowerCase()
      .replace(/\s+/g, '_');

    let storedQrMediaUrl = media_url || '';
    if (storedQrMediaUrl && storedQrMediaUrl.startsWith('data:')) {
      const uploaded = await uploadMediaDataUrl({
        dataUrl: storedQrMediaUrl,
        filename: media_filename || cleanShortcut,
        mimeType: media_mimetype,
        folder: 'quick-replies',
      });
      storedQrMediaUrl = uploaded.url;
    }

    const updated = await db.query(
      `UPDATE quick_replies
       SET shortcut = $1,
           title = $2,
           body = $3,
           media_type = $4,
           media_url = $5,
           media_filename = $6,
           media_mimetype = $7
       WHERE id = $8
       RETURNING *`,
      [
        cleanShortcut,
        String(title || '').trim(),
        String(body || '').trim(),
        media_type || 'none',
        storedQrMediaUrl,
        media_filename || '',
        media_mimetype || '',
        id,
      ]
    );

    res.json({ quickReply: updated.rows[0] });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

router.delete('/api/inbox/quick-replies/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    await db.query('DELETE FROM quick_replies WHERE id = $1', [id]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// ============================================================================
// GESTIÓN DE ETIQUETAS MODERNAS (PARA CHATS/CLIENTES Y USUARIOS)
// ============================================================================
router.post('/api/inbox/tags', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { name, color = '#10b981', scope = 'both' } = req.body;
    if (!name || !String(name).trim()) {
      res.status(400).json({ error: 'El nombre de la etiqueta es obligatorio.' });
    
    }
    const created = await db.query(
      `INSERT INTO crm_tags (name, color, scope) VALUES ($1, $2, $3) RETURNING *`,
      [String(name).trim(), color, scope]
    );
    res.status(201).json({ tag: created.rows[0] });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

router.put('/api/inbox/tags/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    const { name, color, scope } = req.body;
    const updated = await db.query(
      `UPDATE crm_tags
       SET name = COALESCE($1, name),
           color = COALESCE($2, color),
           scope = COALESCE($3, scope)
       WHERE id = $4
       RETURNING *`,
      [name ? String(name).trim() : null, color || null, scope || null, id]
    );
    res.json({ tag: updated.rows[0] });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

router.delete('/api/inbox/tags/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    await db.query('DELETE FROM crm_tags WHERE id = $1', [id]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// Asignar etiquetas modernas y/o ejecutivo responsable a un Chat / Cliente
router.put('/api/inbox/conversations/:id/tags', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const convId = Number(req.params.id);
    const { tags, tagIds, assigned_user_id } = req.body;
    const rawList = Array.isArray(tags) ? tags : Array.isArray(tagIds) ? tagIds : null;
    const updated = await db.query(
      `UPDATE omnichannel_conversations
       SET tags_json = COALESCE($1, tags_json),
           tag = COALESCE($2, tag),
           assigned_user_id = CASE WHEN $3::boolean THEN $4 ELSE assigned_user_id END
       WHERE id = $5
       RETURNING *`,
      [
        rawList ? JSON.stringify(rawList) : null,
        rawList && rawList.length > 0 ? String(rawList[0]) : null,
        assigned_user_id !== undefined,
        assigned_user_id ?? null,
        convId,
      ]
    );
    res.json({ conversation: updated.rows[0] });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// Archivar / desarchivar conversación
router.post('/api/inbox/conversations/:id/archive', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const convId = Number(req.params.id);
    if (!Number.isFinite(convId)) return res.status(400).json({ error: 'ID inválido' });
    const cur = await db.query('SELECT is_archived FROM omnichannel_conversations WHERE id = $1', [convId]);
    if (cur.rowCount === 0) return res.status(404).json({ error: 'Conversación no encontrada' });
    const nextArchived = !Boolean(cur.rows[0].is_archived);
    const upd = await db.query(
      'UPDATE omnichannel_conversations SET is_archived = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2 RETURNING *',
      [nextArchived, convId]
    );
    emitRealtimeEvent('conversation.update', { conversation: upd.rows[0] });
    res.json({ conversation: upd.rows[0] });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Error al archivar chat' });
  }
});

// Cerrar / reabrir conversación
router.post('/api/inbox/conversations/:id/close', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const convId = Number(req.params.id);
    if (!Number.isFinite(convId)) return res.status(400).json({ error: 'ID inválido' });
    const cur = await db.query('SELECT is_closed FROM omnichannel_conversations WHERE id = $1', [convId]);
    if (cur.rowCount === 0) return res.status(404).json({ error: 'Conversación no encontrada' });
    const nextClosed = !Boolean(cur.rows[0].is_closed);
    const upd = await db.query(
      'UPDATE omnichannel_conversations SET is_closed = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2 RETURNING *',
      [nextClosed, convId]
    );
    emitRealtimeEvent('conversation.update', { conversation: upd.rows[0] });
    res.json({ conversation: upd.rows[0] });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Error al cerrar chat' });
  }
});

// Eliminar conversación completa
router.delete('/api/inbox/conversations/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const convId = Number(req.params.id);
    if (!Number.isFinite(convId)) return res.status(400).json({ error: 'ID inválido' });
    await db.query('DELETE FROM omnichannel_conversations WHERE id = $1', [convId]);
    emitRealtimeEvent('inbox.refresh', { deletedConversationId: convId });
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Error al eliminar chat' });
  }
});

// Asignar etiquetas modernas a un Usuario / Agente
router.put('/api/users/:id/tags', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = Number(req.params.id);
    const { tags, tagIds } = req.body;
    const rawList = Array.isArray(tags) ? tags : Array.isArray(tagIds) ? tagIds : [];
    const updated = await db.query(
      `UPDATE users SET tags_json = $1 WHERE id = $2 RETURNING id, full_name, tags_json`,
      [JSON.stringify(rawList), userId]
    );
    res.json({ user: updated.rows[0] });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// ============================================================================
// NOTAS INTERNAS APARTE POR CHAT / CLIENTE
// ============================================================================
router.post('/api/inbox/conversations/:id/notes', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const convId = Number(req.params.id);
    const { content, color = '#f59e0b' } = req.body;
    if (!content || !String(content).trim()) {
      res.status(400).json({ error: 'El contenido de la nota es obligatorio.' });
    
    }
    const userRes = await db.query('SELECT full_name FROM users WHERE id = $1', [req.user!.userId]);
    const authorName = userRes.rows[0]?.full_name || 'Agente';

    const created = await db.query(
      `INSERT INTO conversation_notes (conversation_id, author_name, content, color)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [convId, authorName, String(content).trim(), color]
    );
    res.status(201).json({ note: created.rows[0] });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

router.put('/api/inbox/notes/:noteId', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const noteId = Number(req.params.noteId);
    const { content, color } = req.body;
    const updated = await db.query(
      `UPDATE conversation_notes
       SET content = COALESCE($1, content),
           color = COALESCE($2, color),
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $3
       RETURNING *`,
      [content ? String(content).trim() : null, color || null, noteId]
    );
    res.json({ note: updated.rows[0] });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

router.delete('/api/inbox/notes/:noteId', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const noteId = Number(req.params.noteId);
    await db.query('DELETE FROM conversation_notes WHERE id = $1', [noteId]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// Marcar conversación como leída
router.post('/api/inbox/conversations/:id/read', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const convId = Number(req.params.id);
    await db.query('UPDATE omnichannel_conversations SET unread_count = 0 WHERE id = $1', [convId]);
    emitRealtimeEvent('conversation.update', { conversationId: convId, unreadCount: 0 });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// Simular entrada de mensaje desde WhatsApp, Facebook, Instagram o TikTok (con respuesta de Chatbot si aplica)
router.post('/api/inbox/simulate-incoming', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_SIMULATE_INCOMING !== 'true') {
    res.status(403).json({ error: 'Endpoint deshabilitado en producción.' });
    return;
  }
  try {
    const { channel, customText } = req.body;
    const targetChannel = channel || 'whatsapp';

    const convRes = await db.query(
      'SELECT * FROM omnichannel_conversations WHERE channel = $1 ORDER BY id ASC LIMIT 1',
      [targetChannel]
    );

    if (convRes.rowCount === 0) {
      res.status(404).json({ error: 'No hay conversación para ese canal.' });
      return;
    }

    const conv = convRes.rows[0];
    const connRes = await db.query('SELECT * FROM channel_connections WHERE id = 1');
    const conn = connRes.rows[0];

    const sampleMessages: Record<string, string> = {
      whatsapp: 'Hola, acabo de escanear su catálogo en WhatsApp, ¿tienen disponibilidad inmediata?',
      facebook: 'Hola desde Facebook Messenger, ¿nos pueden brindar una demostración hoy?',
      instagram: 'Hola, vimos su Reel en Instagram y queremos cotizar el servicio corporativo.',
      tiktok: 'Hola, venimos del perfil de TikTok, ¿cómo activamos nuestra cuenta?',
    };

    const incomingBody = customText || sampleMessages[targetChannel] || sampleMessages.whatsapp;
    const timeLabel = formatLocalTimeHHMM();

    const deliveryVia =
      targetChannel === 'whatsapp'
        ? conn.wa_active_mode === 'api'
          ? 'wa-api'
          : 'wa-qr'
        : targetChannel === 'tiktok'
        ? 'tiktok'
        : 'meta';

    await db.query(
      `INSERT INTO omnichannel_messages (conversation_id, sender_type, sender_name, body, delivery_via, time_label)
       VALUES ($1, 'contact', $2, $3, $4, $5)`,
      [conv.id, conv.contact_name.split('•')[0].trim(), incomingBody, deliveryVia, timeLabel]
    );

    let lastText = incomingBody;
    let chatbotReplied = false;

    // Si es WhatsApp en modo API y el Chatbot está activo, responder automáticamente
    if (targetChannel === 'whatsapp' && conn.wa_active_mode === 'api' && conn.wa_chatbot_enabled) {
      const botReply = conn.wa_chatbot_prompt || 'Respuesta automática de Chatbot WhatsApp API: Hemos recibido su mensaje.';
      await db.query(
        `INSERT INTO omnichannel_messages (conversation_id, sender_type, sender_name, body, delivery_via, time_label)
         VALUES ($1, 'chatbot', 'Chatbot IA (WhatsApp API)', $2, 'wa-chatbot', $3)`,
        [conv.id, botReply, timeLabel]
      );
      lastText = `[Chatbot] ${botReply}`;
      chatbotReplied = true;
    }

    await db.query(
      `UPDATE omnichannel_conversations
       SET last_message_text = $1,
           last_message_time = $2,
           unread_count = unread_count + 1,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $3`,
      [lastText, timeLabel, conv.id]
    );

    emitRealtimeEvent('inbox.refresh', { reason: 'simulate_incoming', conversationId: conv.id });
    res.json({
      conversationId: conv.id,
      channel: targetChannel,
      chatbotReplied,
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// Envío de Campaña Masiva (Broadcast) por WhatsApp Cloud API
router.post('/api/inbox/whatsapp-broadcast', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { messageText } = req.body;
    if (!messageText || !String(messageText).trim()) {
      res.status(400).json({ error: 'Escriba el contenido del mensaje masivo.' });
      return;
    }

    const connRes = await db.query('SELECT * FROM channel_connections WHERE id = 1');
    const conn = connRes.rows[0];

    if (conn.wa_active_mode !== 'api') {
      res.status(400).json({
        error:
          'Los Mensajes Masivos requieren el modo "WhatsApp Cloud API". Actualmente está en modo "Servidor QR (Solo Mensajes)". Cámbielo en Configuración -> Conexiones.',
      });
      return;
    }

    if (!conn.wa_mass_messaging_enabled) {
      res.status(400).json({
        error: 'La función de Mensajes Masivos está deshabilitada en su configuración de WhatsApp API.',
      });
      return;
    }

    const waConvs = await db.query(
      `SELECT id FROM omnichannel_conversations WHERE channel = 'whatsapp'`
    );

    const timeLabel = formatLocalTimeHHMM();

    for (const row of waConvs.rows) {
      await db.query(
        `INSERT INTO omnichannel_messages (conversation_id, sender_type, sender_name, body, delivery_via, time_label)
         VALUES ($1, 'broadcast', 'Campaña Masiva (WhatsApp API)', $2, 'wa-broadcast', $3)`,
        [row.id, String(messageText).trim(), timeLabel]
      );
      await db.query(
        `UPDATE omnichannel_conversations
         SET last_message_text = $1,
             last_message_time = $2,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $3`,
        [`[Masivo] ${String(messageText).trim()}`, timeLabel, row.id]
      );
    }

    emitRealtimeEvent('inbox.refresh', { reason: 'wa_broadcast' });
    res.json({ sentCount: waConvs.rowCount });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// ============================================================================
// ROLES, MICRO-PERMISOS Y USUARIOS (PESTAÑA 3 DE CONFIGURACIÓN)
// ============================================================================
router.get('/api/rbac', requireAuth, async (_req: AuthenticatedRequest, res: Response) => {
  try {
    const modulesRes = await db.query('SELECT * FROM modules_catalog ORDER BY sort_order ASC');
    const rolesRes = await db.query('SELECT * FROM roles ORDER BY id ASC');
    const permsRes = await db.query(
      `SELECT rp.*, mc.name as module_name, mc.category
       FROM role_permissions rp
       JOIN modules_catalog mc ON mc.module_key = rp.module_key
       ORDER BY mc.sort_order ASC`
    );
    const usersRes = await db.query(
      `SELECT u.id, u.full_name, u.email, u.phone, u.job_title, u.department,
              u.role_id, u.avatar_url, u.status, u.monthly_quota, u.tags_json, u.last_login, u.created_at,
              r.name as role_name, r.badge_color as role_color
       FROM users u
       JOIN roles r ON r.id = u.role_id
       ORDER BY u.id ASC`
    );

    const rolesWithPerms = rolesRes.rows.map((r) => ({
      ...r,
      user_count: usersRes.rows.filter((u) => u.role_id === r.id).length,
      permissions: modulesRes.rows.map((m) => {
        const found = permsRes.rows.find((p) => p.role_id === r.id && p.module_key === m.module_key);
        return {
          module_key: m.module_key,
          module_name: m.name,
          category: m.category,
          can_view: found ? Boolean(found.can_view) : false,
          can_create: found ? Boolean(found.can_create) : false,
          can_edit: found ? Boolean(found.can_edit) : false,
          can_delete: found ? Boolean(found.can_delete) : false,
        };
      }),
    }));

    res.json({
      modules: modulesRes.rows,
      roles: rolesWithPerms,
      users: usersRes.rows.map((u) => ({
        ...u,
        monthly_quota: Number(u.monthly_quota),
      })),
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// Create Role with Micro-Permissions
router.post('/api/roles', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { name, description, badge_color, permissions } = req.body;
    if (!name || !String(name).trim()) {
      res.status(400).json({ error: 'El nombre del rol es obligatorio.' });
    
    }

    const slug = String(name)
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '') + '-' + Date.now().toString().slice(-4);

    const roleInsert = await db.query<{ id: number }>(
      `INSERT INTO roles (name, slug, description, badge_color, is_system)
       VALUES ($1, $2, $3, $4, FALSE) RETURNING *`,
      [String(name).trim(), slug, description || '', badge_color || '#4f46e5']
    );

    const roleId = roleInsert.rows[0].id;
    const modulesRes = await db.query('SELECT module_key FROM modules_catalog');

    for (const m of modulesRes.rows) {
      const perm = Array.isArray(permissions)
        ? permissions.find((p: any) => p.module_key === m.module_key)
        : null;
      await db.query(
        `INSERT INTO role_permissions (role_id, module_key, can_view, can_create, can_edit, can_delete)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          roleId,
          m.module_key,
          Boolean(perm?.can_view),
          Boolean(perm?.can_create),
          Boolean(perm?.can_edit),
          Boolean(perm?.can_delete),
        ]
      );
    }

    const createdRole = await getRoleWithPermissions(roleId);
    res.status(201).json({ role: createdRole });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// Update Role and Micro-Permissions
router.put('/api/roles/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const roleId = Number(req.params.id);
    const { name, description, badge_color, permissions } = req.body;

    const existing = await db.query('SELECT * FROM roles WHERE id = $1', [roleId]);
    if (existing.rowCount === 0) {
      res.status(404).json({ error: 'Rol no encontrado.' });
    
    }

    await db.query(
      `UPDATE roles
       SET name = COALESCE($1, name),
           description = COALESCE($2, description),
           badge_color = COALESCE($3, badge_color)
       WHERE id = $4`,
      [name || null, description ?? null, badge_color || null, roleId]
    );

    if (Array.isArray(permissions)) {
      for (const perm of permissions) {
        await db.query(
          `INSERT INTO role_permissions (role_id, module_key, can_view, can_create, can_edit, can_delete)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (role_id, module_key)
           DO UPDATE SET
             can_view = EXCLUDED.can_view,
             can_create = EXCLUDED.can_create,
             can_edit = EXCLUDED.can_edit,
             can_delete = EXCLUDED.can_delete`,
          [
            roleId,
            perm.module_key,
            Boolean(perm.can_view),
            Boolean(perm.can_create),
            Boolean(perm.can_edit),
            Boolean(perm.can_delete),
          ]
        );
      }
    }

    const updatedRole = await getRoleWithPermissions(roleId);
    res.json({ role: updatedRole });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// Delete Role
router.delete('/api/roles/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const roleId = Number(req.params.id);
    const roleRes = await db.query('SELECT * FROM roles WHERE id = $1', [roleId]);
    if (roleRes.rowCount === 0) {
      res.status(404).json({ error: 'Rol no encontrado.' });
    
    }
    if (roleRes.rows[0].is_system) {
      res.status(400).json({ error: 'El rol principal del sistema no puede eliminarse.' });
    
    }

    const assignedUsers = await db.query('SELECT COUNT(*) as count FROM users WHERE role_id = $1', [roleId]);
    if (Number(assignedUsers.rows[0]?.count ?? 0) > 0) {
      res.status(400).json({
        error: 'No se puede eliminar un rol que tiene usuarios asignados. Reasigne los usuarios primero.',
      });
    
    }

    await db.query('DELETE FROM roles WHERE id = $1', [roleId]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// Create User
router.post('/api/users', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const {
      full_name,
      email,
      password,
      phone,
      job_title,
      department,
      role_id,
      status,
      monthly_quota,
      avatar_url,
      tags_json,
    } = req.body;

    if (!full_name || !email || !role_id) {
      res.status(400).json({ error: 'Nombre completo, correo y rol son obligatorios.' });
      return;
    }

    const targetIsSuperAdminRole = await isSuperAdminRole(Number(role_id));
    if (targetIsSuperAdminRole && !(await isSuperAdminUser(req.user!.userId))) {
      res.status(403).json({
        error: 'Solo un Super Administrador (Modo Dios) puede crear usuarios con rol Super Administrador.',
      });
      return;
    }

    const exists = await db.query('SELECT id FROM users WHERE LOWER(email) = LOWER($1)', [String(email).trim()]);
    if (exists.rowCount > 0) {
      res.status(400).json({ error: 'Ya existe un usuario registrado con ese correo electrónico.' });
      return;
    }

    const rawPassword = password && String(password).trim() ? String(password).trim() : 'Nexus2026!';
    const passwordHash = await bcrypt.hash(rawPassword, 10);

    const initials = String(full_name)
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() || 'U')
      .join('');
    const defaultAvatar =
      avatar_url ||
      `data:image/svg+xml;utf8,` +
        encodeURIComponent(
          `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" rx="60" fill="#6366f1"/><text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" fill="#fff" font-family="sans-serif" font-size="44" font-weight="700">${initials}</text></svg>`
        );

    const insertRes = await db.query(
      `INSERT INTO users (full_name, email, password_hash, phone, job_title, department, role_id, avatar_url, status, monthly_quota, tags_json)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING id`,
      [
        String(full_name).trim(),
        String(email).trim().toLowerCase(),
        passwordHash,
        phone || '',
        job_title || 'Ejecutivo SaaS',
        department || 'Comercial',
        Number(role_id),
        defaultAvatar,
        status || 'active',
        Number(monthly_quota ?? 15000),
        typeof tags_json === 'string' ? tags_json : '[]',
      ]
    );

    res.status(201).json({ id: insertRes.rows[0].id });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// Update User
router.put('/api/users/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = Number(req.params.id);
    const {
      full_name,
      email,
      password,
      phone,
      job_title,
      department,
      role_id,
      status,
      monthly_quota,
      avatar_url,
      tags_json,
    } = req.body;

    const actorIsSuperAdmin = await isSuperAdminUser(req.user!.userId);
    const existingTargetRes = await db.query<{ role_id: number }>('SELECT role_id FROM users WHERE id = $1', [userId]);
    if (existingTargetRes.rowCount === 0) {
      res.status(404).json({ error: 'Usuario no encontrado.' });
      return;
    }
    const targetCurrentlySuperAdmin = await isSuperAdminRole(Number(existingTargetRes.rows[0].role_id));
    if (targetCurrentlySuperAdmin && !actorIsSuperAdmin) {
      res.status(403).json({
        error: 'Solo un Super Administrador (Modo Dios) puede modificar una cuenta Super Administrador.',
      });
      return;
    }
    if (role_id && (await isSuperAdminRole(Number(role_id))) && !actorIsSuperAdmin) {
      res.status(403).json({
        error: 'Solo un Super Administrador (Modo Dios) puede asignar el rol Super Administrador.',
      });
      return;
    }

    if (password && String(password).trim().length > 0) {
      const hash = await bcrypt.hash(String(password).trim(), 10);
      await db.query('UPDATE users SET password_hash = $1 WHERE id = $2', [hash, userId]);
    }

    await db.query(
      `UPDATE users SET
        full_name = COALESCE($1, full_name),
        email = COALESCE($2, email),
        phone = COALESCE($3, phone),
        job_title = COALESCE($4, job_title),
        department = COALESCE($5, department),
        role_id = COALESCE($6, role_id),
        status = COALESCE($7, status),
        monthly_quota = COALESCE($8, monthly_quota),
        avatar_url = COALESCE($9, avatar_url),
        tags_json = COALESCE($10, tags_json)
       WHERE id = $11`,
      [
        full_name || null,
        email ? String(email).trim().toLowerCase() : null,
        phone ?? null,
        job_title ?? null,
        department ?? null,
        role_id ? Number(role_id) : null,
        status || null,
        monthly_quota !== undefined ? Number(monthly_quota) : null,
        avatar_url || null,
        typeof tags_json === 'string' ? tags_json : null,
        userId,
      ]
    );

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// Delete User
router.delete('/api/users/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = Number(req.params.id);
    if (userId === req.user!.userId) {
      res.status(400).json({ error: 'No puede eliminar su propio usuario en sesión activa.' });
      return;
    }

    const targetRes = await db.query<{ role_id: number }>('SELECT role_id FROM users WHERE id = $1', [userId]);
    if (targetRes.rowCount > 0 && (await isSuperAdminRole(Number(targetRes.rows[0].role_id)))) {
      if (!(await isSuperAdminUser(req.user!.userId))) {
        res.status(403).json({
          error: 'Solo un Super Administrador (Modo Dios) puede eliminar una cuenta Super Administrador.',
        });
        return;
      }
    }

    await db.query('DELETE FROM users WHERE id = $1', [userId]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// ============================================================================
// RESUMEN DE PLAN Y ALMACENAMIENTO DE LA CUENTA (Offcanvas Empresa + Conexiones)
// ============================================================================
router.get('/api/storage/summary', requireAuth, async (_req: AuthenticatedRequest, res: Response) => {
  try {
    const summary = await getStorageUsageSummary();
    res.json({ storage: summary });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// ============================================================================
// MÓDULO MODO DIOS (Super Administrador: Diagnóstico, Planes, Cuotas, Limpieza, Backups, Impersonar)
// ============================================================================
async function isSuperAdminRole(roleId: number): Promise<boolean> {
  if (Number(roleId) === 1) return true;
  const res = await db.query<{ id: number; name: string; slug: string; is_system: boolean }>(
    'SELECT id, name, slug, is_system FROM roles WHERE id = $1',
    [roleId]
  );
  if (res.rowCount === 0) return false;
  const row = res.rows[0];
  return (
    row.is_system === true ||
    String(row.slug || '').toLowerCase() === 'super-admin' ||
    String(row.name || '').toLowerCase().includes('super admin')
  );
}

async function isSuperAdminUser(userId: number): Promise<boolean> {
  const res = await db.query(
    `SELECT u.role_id, r.name as role_name, r.slug as role_slug, r.is_system
     FROM users u
     JOIN roles r ON r.id = u.role_id
     WHERE u.id = $1`,
    [userId]
  );
  if (res.rowCount === 0) return false;
  const row = res.rows[0];
  return (
    Number(row.role_id) === 1 ||
    row.is_system === true ||
    String(row.role_slug || '').toLowerCase() === 'super-admin' ||
    String(row.role_name || '').toLowerCase().includes('super admin')
  );
}

async function requireGodMode(req: AuthenticatedRequest, res: Response): Promise<boolean> {
  if (!req.user) {
    res.status(401).json({ error: 'Sesión requerida.' });
    return false;
  }
  const ok = await isSuperAdminUser(req.user.userId);
  if (!ok) {
    res.status(403).json({ error: 'Acceso restringido exclusivamente a Modo Dios (Super Administrador).' });
    return false;
  }
  return true;
}

router.get('/api/god-mode/overview', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  if (!(await requireGodMode(req, res))) return;
  try {
    const [
      storage,
      r2Cfg,
      usersRes,
      convCountRes,
      msgCountRes,
      qrCountRes,
      notesCountRes,
      filesRes,
      settingsRes,
    ] = await Promise.all([
      getStorageUsageSummary(),
      getEffectiveR2Config(),
      db.query(
        `SELECT u.id, u.full_name, u.email, u.status, u.avatar_url, u.last_login,
                r.name as role_name, r.badge_color as role_color
         FROM users u
         JOIN roles r ON r.id = u.role_id
         ORDER BY u.id ASC`
      ),
      db.query('SELECT COUNT(*)::int AS total FROM omnichannel_conversations'),
      db.query('SELECT COUNT(*)::int AS total FROM omnichannel_messages'),
      db.query('SELECT COUNT(*)::int AS total FROM quick_replies'),
      db.query('SELECT COUNT(*)::int AS total FROM conversation_notes'),
      db.query(
        `SELECT id, storage_provider, object_key, public_url, filename, mime_type, folder,
                size_bytes, original_size_bytes, created_at
         FROM storage_files
         ORDER BY created_at DESC
         LIMIT 150`
      ),
      db.query('SELECT * FROM system_settings WHERE id = 1'),
    ]);

    const waRuntime = getWhatsAppQrRuntimeState();
    const mem = process.memoryUsage();

    res.json({
      diagnostics: {
        dbEngine: db.getEngineMode(),
        nodeVersion: process.version,
        platform: `${os.platform()} ${os.arch()}`,
        uptimeSec: Math.round(process.uptime()),
        rssMb: Math.round((mem.rss / 1024 / 1024) * 10) / 10,
        heapUsedMb: Math.round((mem.heapUsed / 1024 / 1024) * 10) / 10,
        totalMemMb: Math.round(os.totalmem() / 1024 / 1024),
        freeMemMb: Math.round(os.freemem() / 1024 / 1024),
        sseClients: getRealtimeClientCount(),
        whatsappStatus: waRuntime.status,
        whatsappPhone: waRuntime.phone || '',
        r2Configured: isR2Configured(r2Cfg),
        r2Bucket: r2Cfg.bucketName || '',
        counts: {
          users: usersRes.rowCount || 0,
          conversations: convCountRes.rows[0]?.total || 0,
          messages: msgCountRes.rows[0]?.total || 0,
          quickReplies: qrCountRes.rows[0]?.total || 0,
          notes: notesCountRes.rows[0]?.total || 0,
        },
      },
      storage,
      settings: settingsRes.rows[0] || {},
      users: usersRes.rows,
      files: filesRes.rows,
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

router.put('/api/god-mode/plan', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  if (!(await requireGodMode(req, res))) return;
  try {
    const b = req.body || {};
    const updated = await db.query(
      `UPDATE system_settings SET
        plan_name = COALESCE($1, plan_name),
        plan_price_usd = COALESCE($2, plan_price_usd),
        plan_status = COALESCE($3, plan_status),
        plan_start_date = COALESCE($4, plan_start_date),
        plan_renewal_date = COALESCE($5, plan_renewal_date),
        storage_quota_gb = COALESCE($6, storage_quota_gb),
        storage_extra_price_usd = COALESCE($7, storage_extra_price_usd),
        storage_upgrade_url = COALESCE($8, storage_upgrade_url),
        updated_at = CURRENT_TIMESTAMP
       WHERE id = 1
       RETURNING *`,
      [
        b.plan_name !== undefined ? String(b.plan_name).trim() : null,
        b.plan_price_usd !== undefined ? Number(b.plan_price_usd) : null,
        b.plan_status !== undefined ? String(b.plan_status).trim() : null,
        b.plan_start_date !== undefined ? String(b.plan_start_date).trim() : null,
        b.plan_renewal_date !== undefined ? String(b.plan_renewal_date).trim() : null,
        b.storage_quota_gb !== undefined ? Math.max(0.5, Number(b.storage_quota_gb)) : null,
        b.storage_extra_price_usd !== undefined ? Math.max(0, Number(b.storage_extra_price_usd)) : null,
        b.storage_upgrade_url !== undefined ? String(b.storage_upgrade_url).trim() : null,
      ]
    );
    const storage = await getStorageUsageSummary();
    emitRealtimeEvent('storage.updated', { storage });
    res.json({ settings: updated.rows[0], storage });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

router.delete('/api/god-mode/storage/files/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  if (!(await requireGodMode(req, res))) return;
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      res.status(400).json({ error: 'ID de archivo inválido' });
      return;
    }
    const result = await deleteStorageFileById(id);
    const storage = await getStorageUsageSummary();
    res.json({ ...result, storage });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

router.post('/api/god-mode/storage/cleanup', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  if (!(await requireGodMode(req, res))) return;
  try {
    const { olderThanDays, folder, all } = req.body || {};
    const result = await cleanupStorageFiles({
      olderThanDays: olderThanDays ? Number(olderThanDays) : undefined,
      folder: folder ? String(folder) : undefined,
      all: Boolean(all),
    });
    const storage = await getStorageUsageSummary();
    res.json({ ...result, storage });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

router.get('/api/god-mode/backup/download', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  if (!(await requireGodMode(req, res))) return;
  try {
    const [
      settingsRes,
      rolesRes,
      permsRes,
      usersRes,
      connRes,
      tagsRes,
      qrRes,
      convsRes,
      msgsRes,
      notesRes,
      filesRes,
    ] = await Promise.all([
      db.query('SELECT * FROM system_settings'),
      db.query('SELECT * FROM roles'),
      db.query('SELECT * FROM role_permissions'),
      db.query(
        'SELECT id, full_name, email, phone, job_title, department, role_id, avatar_url, status, monthly_quota, tags_json, last_login, created_at FROM users'
      ),
      db.query('SELECT * FROM channel_connections'),
      db.query('SELECT * FROM crm_tags'),
      db.query('SELECT * FROM quick_replies'),
      db.query('SELECT * FROM omnichannel_conversations'),
      db.query('SELECT * FROM omnichannel_messages'),
      db.query('SELECT * FROM conversation_notes'),
      db.query('SELECT * FROM storage_files'),
    ]);

    const companySlug = String(settingsRes.rows[0]?.commercial_name || 'crm')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const filename = `backup-${companySlug || 'crm'}-${stamp}.json`;

    const payload = {
      exportedAt: new Date().toISOString(),
      version: '1.0',
      dbEngine: db.getEngineMode(),
      tables: {
        system_settings: settingsRes.rows,
        roles: rolesRes.rows,
        role_permissions: permsRes.rows,
        users: usersRes.rows,
        channel_connections: connRes.rows,
        crm_tags: tagsRes.rows,
        quick_replies: qrRes.rows,
        omnichannel_conversations: convsRes.rows,
        omnichannel_messages: msgsRes.rows,
        conversation_notes: notesRes.rows,
        storage_files: filesRes.rows,
      },
    };

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(JSON.stringify(payload, null, 2));
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

router.post('/api/god-mode/impersonate', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  if (!(await requireGodMode(req, res))) return;
  try {
    const targetUserId = Number(req.body?.userId);
    if (!Number.isFinite(targetUserId)) {
      res.status(400).json({ error: 'Usuario inválido.' });
      return;
    }
    const userRes = await db.query(
      `SELECT id, full_name, email, phone, job_title, department, role_id, avatar_url, status, monthly_quota
       FROM users WHERE id = $1`,
      [targetUserId]
    );
    if (userRes.rowCount === 0) {
      res.status(404).json({ error: 'Usuario no encontrado.' });
      return;
    }
    const target = userRes.rows[0];
    const role = await getRoleWithPermissions(target.role_id);
    const token = signToken({
      userId: target.id,
      email: target.email,
      roleId: target.role_id,
    });
    res.json({ token, user: target, role });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// ============================================================================
// PUENTE EN TIEMPO REAL CON EL PANEL MAESTRO (app.midominio.com)
// ============================================================================
function verifyMasterBridgeKey(req: Request, res: Response): boolean {
  const cfg = getMasterAgentConfig();
  const provided = String(req.headers['x-instance-key'] || '').trim();
  if (!cfg.instanceKey || !provided || provided !== cfg.instanceKey) {
    res.status(401).json({ error: 'Llave de instancia (x-instance-key) inválida o no configurada.' });
    return false;
  }
  return true;
}

router.get('/api/master-bridge/telemetry', async (req: Request, res: Response) => {
  if (!verifyMasterBridgeKey(req, res)) return;
  try {
    const telemetry = await collectInstanceTelemetry();
    res.json(telemetry);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

router.post('/api/master-bridge/sync', async (req: Request, res: Response) => {
  if (!verifyMasterBridgeKey(req, res)) return;
  try {
    await applyMasterDirectives(req.body || {});
    const telemetry = await collectInstanceTelemetry();
    pushHeartbeatToMaster().catch(() => {});
    res.json({ ok: true, telemetry });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

router.get('/api/master-bridge/files', async (req: Request, res: Response) => {
  if (!verifyMasterBridgeKey(req, res)) return;
  try {
    const filesRes = await db.query(
      `SELECT id, storage_provider, object_key, public_url, filename, mime_type, folder,
              size_bytes, original_size_bytes, created_at
       FROM storage_files
       ORDER BY created_at DESC
       LIMIT 200`
    );
    const storage = await getStorageUsageSummary();
    res.json({ files: filesRes.rows, storage });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

router.delete('/api/master-bridge/files/:id', async (req: Request, res: Response) => {
  if (!verifyMasterBridgeKey(req, res)) return;
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      res.status(400).json({ error: 'ID inválido' });
      return;
    }
    const result = await deleteStorageFileById(id);
    const storage = await getStorageUsageSummary();
    pushHeartbeatToMaster().catch(() => {});
    res.json({ ...result, storage });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

router.post('/api/master-bridge/cleanup', async (req: Request, res: Response) => {
  if (!verifyMasterBridgeKey(req, res)) return;
  try {
    const { olderThanDays, folder, all } = req.body || {};
    const result = await cleanupStorageFiles({
      olderThanDays: olderThanDays ? Number(olderThanDays) : undefined,
      folder: folder ? String(folder) : undefined,
      all: Boolean(all),
    });
    const storage = await getStorageUsageSummary();
    pushHeartbeatToMaster().catch(() => {});
    res.json({ ...result, storage });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

router.get('/api/master-bridge/backup', async (req: Request, res: Response) => {
  if (!verifyMasterBridgeKey(req, res)) return;
  try {
    const [
      settingsRes,
      rolesRes,
      permsRes,
      usersRes,
      connRes,
      tagsRes,
      qrRes,
      convsRes,
      msgsRes,
      notesRes,
      filesRes,
    ] = await Promise.all([
      db.query('SELECT * FROM system_settings'),
      db.query('SELECT * FROM roles'),
      db.query('SELECT * FROM role_permissions'),
      db.query(
        'SELECT id, full_name, email, phone, job_title, department, role_id, avatar_url, status, monthly_quota, tags_json, last_login, created_at FROM users'
      ),
      db.query('SELECT * FROM channel_connections'),
      db.query('SELECT * FROM crm_tags'),
      db.query('SELECT * FROM quick_replies'),
      db.query('SELECT * FROM omnichannel_conversations'),
      db.query('SELECT * FROM omnichannel_messages'),
      db.query('SELECT * FROM conversation_notes'),
      db.query('SELECT * FROM storage_files'),
    ]);

    const companySlug = String(settingsRes.rows[0]?.commercial_name || 'crm')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const filename = `backup-${companySlug || 'crm'}-${stamp}.json`;

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(
      JSON.stringify(
        {
          exportedAt: new Date().toISOString(),
          version: '1.0',
          dbEngine: db.getEngineMode(),
          tables: {
            system_settings: settingsRes.rows,
            roles: rolesRes.rows,
            role_permissions: permsRes.rows,
            users: usersRes.rows,
            channel_connections: connRes.rows,
            crm_tags: tagsRes.rows,
            quick_replies: qrRes.rows,
            omnichannel_conversations: convsRes.rows,
            omnichannel_messages: msgsRes.rows,
            conversation_notes: notesRes.rows,
            storage_files: filesRes.rows,
          },
        },
        null,
        2
      )
    );
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

router.post('/api/master-bridge/sso-token', async (req: Request, res: Response) => {
  if (!verifyMasterBridgeKey(req, res)) return;
  try {
    const userRes = await db.query(
      `SELECT id, email, role_id, full_name FROM users ORDER BY role_id ASC, id ASC LIMIT 1`
    );
    if (userRes.rowCount === 0) {
      res.status(404).json({ error: 'No hay usuarios registrados en esta instancia.' });
      return;
    }
    const u = userRes.rows[0];
    const token = signToken({ userId: u.id, email: u.email, roleId: u.role_id });
    res.json({ token, user: u });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// ============================================================================
// PESTAÑA 6 DE CONFIGURACIÓN: ACTUALIZACIÓN DEL SISTEMA Y VINCULACIÓN POR LLAVE API
// ============================================================================
function compareSemver(a: string, b: string): number {
  const pa = a.replace(/^v/i, '').split('.').map((n) => Number(n) || 0);
  const pb = b.replace(/^v/i, '').split('.').map((n) => Number(n) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

async function buildUpdateStatusPayload(forceGitHub = true) {
  const currentVersion = getCurrentAppVersion();
  const sRes = await db.query(
    'SELECT latest_available_version, latest_release_notes FROM system_settings WHERE id = 1'
  );
  const row = sRes.rows[0] || {};
  const gh = forceGitHub ? await checkGitHubUpdates() : null;

  let latestVersion = String(row.latest_available_version || currentVersion).trim() || currentVersion;
  let releaseNotes = String(row.latest_release_notes || '');

  if (gh && !gh.repoEmpty) {
    if (compareGitHubSemver(gh.latestVersion, latestVersion) > 0) {
      latestVersion = gh.latestVersion;
    }
    if (gh.releaseNotes) {
      releaseNotes = gh.releaseNotes;
    }
  }

  const hasUpdate =
    compareSemver(latestVersion, currentVersion) > 0 || Boolean(gh?.hasUpdate);
  const cfg = getMasterAgentConfig();
  const agent = getMasterAgentStatus();
  return {
    currentVersion,
    latestVersion,
    hasUpdate,
    releaseNotes,
    github: gh,
    paired: Boolean(cfg.masterUrl && cfg.instanceKey),
    masterUrl: cfg.masterUrl,
    agent,
  };
}

router.get('/api/system/update-status', requireAuth, async (_req: AuthenticatedRequest, res: Response) => {
  try {
    res.json(await buildUpdateStatusPayload(true));
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

router.post('/api/system/check-updates', requireAuth, async (_req: AuthenticatedRequest, res: Response) => {
  try {
    await pushHeartbeatToMaster();
    res.json(await buildUpdateStatusPayload(true));
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

router.post('/api/system/apply-update', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  if (!(await requireGodMode(req, res))) return;
  try {
    const result = await applySafeGitHubUpdate();
    res.json(result);
    if (req.body?.autoRestart) {
      setTimeout(() => {
        console.log('[UPDATER] Reiniciando proceso para cargar la nueva versión compilada...');
        process.exit(0);
      }, 1500);
    }
  } catch (err) {
    res.status(500).json({ ok: false, error: (err as Error).message });
  }
});

router.post('/api/system/master-pair', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { pairingKey, masterUrl, instanceKey } = req.body || {};
    let resolvedUrl = String(masterUrl || '').trim().replace(/\/+$/, '');
    let resolvedKey = String(instanceKey || '').trim();

    if (pairingKey) {
      const decoded = decodePairingKey(String(pairingKey));
      if (!decoded) {
        res.status(400).json({
          error: 'Llave de vinculación inválida. Copia la llave completa (NCRM-...) desde tu Panel Maestro.',
        });
        return;
      }
      resolvedUrl = decoded.masterUrl;
      resolvedKey = decoded.instanceKey;
    }

    if (!resolvedUrl || !resolvedKey) {
      res.status(400).json({ error: 'Ingresa una Llave de Vinculación (NCRM-...) o la URL + Instance Key.' });
      return;
    }

    await db.query(
      `UPDATE channel_connections
       SET master_panel_url = $1, master_instance_key = $2, updated_at = CURRENT_TIMESTAMP
       WHERE id = 1`,
      [resolvedUrl, resolvedKey]
    );

    await startMasterPanelAgent();
    const payload = await buildUpdateStatusPayload();
    res.json({
      ok: payload.agent.connected,
      message: payload.agent.connected
        ? `CRM vinculado en tiempo real con ${resolvedUrl}`
        : `Llave guardada, pero no se pudo contactar ${resolvedUrl} (${payload.agent.lastError || 'verifica que el Panel Maestro esté activo'}).`,
      ...payload,
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

router.post('/api/system/master-unpair', requireAuth, async (_req: AuthenticatedRequest, res: Response) => {
  try {
    await db.query(
      `UPDATE channel_connections
       SET master_panel_url = '', master_instance_key = '', updated_at = CURRENT_TIMESTAMP
       WHERE id = 1`
    );
    await startMasterPanelAgent();
    res.json({ ok: true, ...(await buildUpdateStatusPayload()) });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});
