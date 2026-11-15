import { Router, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import { db } from './db';
import { requireAuth, signToken, AuthenticatedRequest } from './auth';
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

export const router = Router();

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

// Dynamic PWA Manifest endpoint
router.get('/manifest.webmanifest', async (_req: Request, res: Response) => {
  try {
    const settingsRes = await db.query('SELECT * FROM system_settings WHERE id = 1');
    const s = settingsRes.rows[0] || {};
    const appName = s.commercial_name || 'NexusCRM Cloud';
    const iconUrl = s.pwa_logo_url || '/default-icon.svg';

    const manifest = {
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
      icons: [
        {
          src: iconUrl,
          sizes: '192x192',
          type: iconUrl.startsWith('data:image/png') ? 'image/png' : 'image/svg+xml',
          purpose: 'any maskable',
        },
        {
          src: iconUrl,
          sizes: '512x512',
          type: iconUrl.startsWith('data:image/png') ? 'image/png' : 'image/svg+xml',
          purpose: 'any maskable',
        },
      ],
    };

    res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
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

// Authentication: Login
router.post('/api/auth/login', async (req: Request, res: Response) => {
  try {
    const { email, password } = req.body;
    const allUsers = await db.query('SELECT email, status FROM users');
    console.log('[AUTH DEBUG] Users in DB:', allUsers.rows);
    if (!email || !password) {
      res.status(400).json({ error: 'Ingrese su correo electrónico y contraseña.' });
    
    }

    const userRes = await db.query(
      'SELECT * FROM users WHERE LOWER(email) = LOWER($1)',
      [String(email).trim()]
    );

    if (userRes.rowCount === 0) {
      res.status(401).json({ error: 'Credenciales inválidas. Verifique su correo o contraseña.' });
    
    }

    const user = userRes.rows[0];
    if (user.status !== 'active') {
      res.status(403).json({ error: 'Su cuenta de usuario se encuentra desactivada.' });
    
    }

    const validPassword = await bcrypt.compare(String(password), user.password_hash);
    if (!validPassword) {
      res.status(401).json({ error: 'Credenciales inválidas. Verifique su correo o contraseña.' });
    
    }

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
    const updated = await db.query(
      `UPDATE users
       SET full_name = COALESCE($1, full_name),
           avatar_url = COALESCE($2, avatar_url)
       WHERE id = $3
       RETURNING id, full_name, email, phone, job_title, department, role_id, avatar_url, status, monthly_quota`,
      [full_name || null, avatar_url || null, req.user!.userId]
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
        b.favicon_url ?? null,
        b.pwa_logo_url ?? null,
        b.toast_position_mobile ?? null,
        b.toast_position_tablet ?? null,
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
router.get('/api/connections', requireAuth, async (_req: AuthenticatedRequest, res: Response) => {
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
      ]
    );
    res.json({ connections: updated.rows[0] });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// Verificar y Reconectar Fan Page de Facebook Messenger (Meta Graph API)
router.post('/api/connections/facebook/verify', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { token, page_id, page_name } = req.body;
    const cleanToken = String(token || '').trim();
    const cleanPageId = String(page_id || '').trim();

    if (!cleanToken) {
      res.status(400).json({ error: 'Ingrese el Token de Acceso de Meta o Facebook.' });
    
    }

    const resolved = await resolveFacebookPageToken(cleanToken, cleanPageId);
    if (!resolved.ok) {
      await db.query('UPDATE channel_connections SET fb_connected = false WHERE id = 1');
      res.status(400).json({ error: resolved.error || 'Token de Meta o Facebook inválido.' });
    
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
router.post('/api/connections/facebook/disconnect', requireAuth, async (_req: AuthenticatedRequest, res: Response) => {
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
  try {
    const { username, account_id, token } = req.body;
    const cleanToken = String(token || '').trim();
    const cleanId = String(account_id || '').trim();

    if (!cleanToken || cleanToken === 'IGQVJTokenDirectMessagesSync2026' || cleanToken.includes('Demo')) {
      await db.query('UPDATE channel_connections SET ig_connected = false WHERE id = 1');
      res.status(400).json({
        error: 'Token de Instagram inválido o sin configurar. Ingrese un token real de Instagram Graph API.',
      });
    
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
router.post('/api/connections/instagram/disconnect', requireAuth, async (_req: AuthenticatedRequest, res: Response) => {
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
  try {
    const { handle, client_key, token } = req.body;
    const cleanToken = String(token || '').trim();

    if (!cleanToken || cleanToken === 'act.TikTokBusinessMessagingToken2026' || cleanToken.includes('Demo')) {
      await db.query('UPDATE channel_connections SET tt_connected = false WHERE id = 1');
      res.status(400).json({
        error: 'Token de TikTok Business inválido o sin configurar. Ingrese un Access Token comercial real de TikTok Developers.',
      });
    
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
router.post('/api/connections/tiktok/disconnect', requireAuth, async (_req: AuthenticatedRequest, res: Response) => {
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

// Link Preview estilo WhatsApp / Telegram para enlaces en chats (Open Graph)
const linkPreviewCache = new Map<string, { data: any; ts: number }>();
router.get('/api/link-preview', async (req: Request, res: Response) => {
  const targetUrl = String(req.query.url || '').trim();
  if (!targetUrl || (!targetUrl.startsWith('http://') && !targetUrl.startsWith('https://'))) {
    res.status(400).json({ error: 'URL requerida con protocolo http o https' });
  
  }

  const cached = linkPreviewCache.get(targetUrl);
  if (cached && Date.now() - cached.ts < 60 * 60 * 1000) {
    res.json(cached.data);
  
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
      connections: {
        ...row,
        wa_qr_status: runtime.status,
        wa_qr_session_code: runtime.qrDataUrl || '',
        wa_qr_phone: runtime.phone || row.wa_qr_phone,
        wa_qr_device: runtime.device || row.wa_qr_device,
      },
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
    
    }

    const convRes = await db.query('SELECT * FROM omnichannel_conversations WHERE id = $1', [convId]);
    if (convRes.rowCount === 0) {
      res.status(404).json({ error: 'Conversación no encontrada.' });
    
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

    let deliveryVia = 'meta';
    let waMsgId = '';
    let initialDeliveryStatus = 'sent';

    if (conv.channel === 'whatsapp') {
      deliveryVia = conn.wa_active_mode === 'api' ? 'wa-api' : 'wa-qr';
      if (conn.wa_active_mode !== 'api') {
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

    const now = new Date();
    const timeLabel = now.toTimeString().slice(0, 5);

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
        media_url || '',
        media_filename || '',
        media_mimetype || '',
        initialDeliveryStatus,
        reply_to_id ? Number(reply_to_id) : null,
        reply_to_sender || '',
        reply_to_body || '',
        finalReplyMediaUrl,
        finalReplyMediaType,
        waMsgId,
      ]
    );

    await db.query(
      `UPDATE omnichannel_conversations
       SET last_message_text = $1,
           last_message_time = $2,
           unread_count = 0,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $3`,
      [finalBody, timeLabel, convId]
    );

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

    const now = new Date();
    const timeLabel = now.toTimeString().slice(0, 5);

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
    
    }

    const checkRes = await db.query('SELECT * FROM omnichannel_messages WHERE id = $1', [id]);
    if (checkRes.rowCount === 0) {
      res.status(404).json({ error: 'Mensaje no encontrado.' });
    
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

    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Error al eliminar mensaje' });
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

    const created = await db.query(
      `INSERT INTO quick_replies (shortcut, title, body, media_type, media_url, media_filename, media_mimetype)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *`,
      [
        cleanShortcut,
        String(title).trim(),
        String(body || '').trim(),
        media_type || 'none',
        media_url || '',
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
        media_url || '',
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
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// Simular entrada de mensaje desde WhatsApp, Facebook, Instagram o TikTok (con respuesta de Chatbot si aplica)
router.post('/api/inbox/simulate-incoming', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { channel, customText } = req.body;
    const targetChannel = channel || 'whatsapp';

    const convRes = await db.query(
      'SELECT * FROM omnichannel_conversations WHERE channel = $1 ORDER BY id ASC LIMIT 1',
      [targetChannel]
    );

    if (convRes.rowCount === 0) {
      res.status(404).json({ error: 'No hay conversación para ese canal.' });
    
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
    const now = new Date();
    const timeLabel = now.toTimeString().slice(0, 5);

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
    
    }

    const connRes = await db.query('SELECT * FROM channel_connections WHERE id = 1');
    const conn = connRes.rows[0];

    if (conn.wa_active_mode !== 'api') {
      res.status(400).json({
        error:
          'Los Mensajes Masivos requieren el modo "WhatsApp Cloud API". Actualmente está en modo "Servidor QR (Solo Mensajes)". Cámbielo en Configuración -> Conexiones.',
      });
    
    }

    if (!conn.wa_mass_messaging_enabled) {
      res.status(400).json({
        error: 'La función de Mensajes Masivos está deshabilitada en su configuración de WhatsApp API.',
      });
    
    }

    const waConvs = await db.query(
      `SELECT id FROM omnichannel_conversations WHERE channel = 'whatsapp'`
    );

    const now = new Date();
    const timeLabel = now.toTimeString().slice(0, 5);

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
    
    }

    const exists = await db.query('SELECT id FROM users WHERE LOWER(email) = LOWER($1)', [String(email).trim()]);
    if (exists.rowCount > 0) {
      res.status(400).json({ error: 'Ya existe un usuario registrado con ese correo electrónico.' });
    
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
    
    }

    await db.query('DELETE FROM users WHERE id = $1', [userId]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});
