import os from 'os';
import fs from 'fs';
import path from 'path';
import { db } from './db';
import { getWhatsAppQrRuntimeState } from './whatsapp-qr-service';
import { getRealtimeClientCount, emitRealtimeEvent } from './realtime';
import {
  getStorageUsageSummary,
  getEffectiveR2Config,
  isR2Configured,
  cleanupStorageFiles,
} from './storage-service';

export function getCurrentAppVersion(): string {
  try {
    const pkgPath = path.join(process.cwd(), 'package.json');
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
    return String(pkg.version || '1.0.0');
  } catch {
    return '1.0.0';
  }
}

let heartbeatTimer: NodeJS.Timeout | null = null;
let cachedDbMasterUrl = '';
let cachedDbInstanceKey = '';

let lastSyncStatus: {
  connected: boolean;
  masterUrl: string;
  lastHeartbeatAt: string | null;
  lastError: string | null;
} = {
  connected: false,
  masterUrl: String(process.env.MASTER_PANEL_URL || '').trim().replace(/\/+$/, ''),
  lastHeartbeatAt: null,
  lastError: null,
};

export async function refreshMasterConfigFromDb(): Promise<void> {
  try {
    const res = await db.query(
      'SELECT master_panel_url, master_instance_key FROM channel_connections WHERE id = 1'
    );
    if (res.rows[0]) {
      cachedDbMasterUrl = String(res.rows[0].master_panel_url || '').trim().replace(/\/+$/, '');
      cachedDbInstanceKey = String(res.rows[0].master_instance_key || '').trim();
    }
  } catch {
    // Ignore early boot
  }
}

export function getMasterAgentConfig() {
  const envUrl = String(process.env.MASTER_PANEL_URL || '').trim().replace(/\/+$/, '');
  const envKey = String(process.env.MASTER_INSTANCE_KEY || '').trim();
  return {
    masterUrl: cachedDbMasterUrl || envUrl,
    instanceKey: cachedDbInstanceKey || envKey,
    publicUrl: String(process.env.CRM_PUBLIC_URL || '').trim().replace(/\/+$/, ''),
    hideLocalGodMode: String(process.env.HIDE_LOCAL_GOD_MODE || '').toLowerCase() === 'true',
  };
}

export function decodePairingKey(rawInput: string): { masterUrl: string; instanceKey: string } | null {
  const clean = String(rawInput || '').trim();
  if (!clean) return null;
  if (clean.startsWith('NCRM-')) {
    try {
      const b64 = clean.slice(5);
      const decoded = JSON.parse(Buffer.from(b64, 'base64url').toString('utf-8'));
      if (decoded?.u && decoded?.k) {
        return {
          masterUrl: String(decoded.u).trim().replace(/\/+$/, ''),
          instanceKey: String(decoded.k).trim(),
        };
      }
    } catch {
      return null;
    }
  }
  return null;
}

export function getMasterAgentStatus() {
  return { ...lastSyncStatus };
}

export async function collectInstanceTelemetry() {
  const [storage, r2Cfg, settingsRes, usersRes, convRes, msgRes, qrRes, notesRes] =
    await Promise.all([
      getStorageUsageSummary(),
      getEffectiveR2Config(),
      db.query('SELECT * FROM system_settings WHERE id = 1'),
      db.query('SELECT COUNT(*)::int AS total FROM users'),
      db.query('SELECT COUNT(*)::int AS total FROM omnichannel_conversations'),
      db.query('SELECT COUNT(*)::int AS total FROM omnichannel_messages'),
      db.query('SELECT COUNT(*)::int AS total FROM quick_replies'),
      db.query('SELECT COUNT(*)::int AS total FROM conversation_notes'),
    ]);

  const s = settingsRes.rows[0] || {};
  const wa = getWhatsAppQrRuntimeState();
  const mem = process.memoryUsage();
  const cfg = getMasterAgentConfig();

  return {
    commercialName: s.commercial_name || 'CRM',
    ruc: s.ruc || '',
    appVersion: getCurrentAppVersion(),
    publicUrl: cfg.publicUrl || '',
    dbEngine: db.getEngineMode(),
    nodeVersion: process.version,
    platform: `${os.platform()} ${os.arch()}`,
    uptimeSec: Math.round(process.uptime()),
    rssMb: Math.round((mem.rss / 1024 / 1024) * 10) / 10,
    heapUsedMb: Math.round((mem.heapUsed / 1024 / 1024) * 10) / 10,
    sseClients: getRealtimeClientCount(),
    whatsappStatus: wa.status,
    whatsappPhone: wa.phone || '',
    r2Configured: isR2Configured(r2Cfg),
    r2Bucket: r2Cfg.bucketName || '',
    r2Prefix: r2Cfg.prefix || '',
    counts: {
      users: usersRes.rows[0]?.total || 0,
      conversations: convRes.rows[0]?.total || 0,
      messages: msgRes.rows[0]?.total || 0,
      quickReplies: qrRes.rows[0]?.total || 0,
      notes: notesRes.rows[0]?.total || 0,
    },
    storage,
    plan: {
      name: storage.planName,
      priceUsd: storage.planPriceUsd,
      status: storage.planStatus,
      startDate: storage.planStartDate,
      renewalDate: storage.planRenewalDate,
      quotaGb: storage.quotaGb,
      extraPriceUsd: storage.extraPriceUsd,
      isExpired: storage.isExpired,
    },
  };
}

export async function applyMasterDirectives(directives: {
  plan?: {
    plan_name?: string;
    plan_price_usd?: number;
    plan_status?: string;
    plan_start_date?: string;
    plan_renewal_date?: string;
    storage_quota_gb?: number;
    storage_extra_price_usd?: number;
    storage_upgrade_url?: string;
  };
  r2?: {
    r2_account_id?: string;
    r2_access_key_id?: string;
    r2_secret_access_key?: string;
    r2_bucket_name?: string;
    r2_public_url?: string;
    r2_prefix?: string;
  };
  cleanup?: { olderThanDays?: number; all?: boolean };
  release?: { latest_version?: string; release_notes?: string };
}): Promise<void> {
  if (directives.plan) {
    const p = directives.plan;
    await db.query(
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
       WHERE id = 1`,
      [
        p.plan_name ?? null,
        p.plan_price_usd !== undefined ? Number(p.plan_price_usd) : null,
        p.plan_status ?? null,
        p.plan_start_date ?? null,
        p.plan_renewal_date ?? null,
        p.storage_quota_gb !== undefined ? Math.max(0.5, Number(p.storage_quota_gb)) : null,
        p.storage_extra_price_usd !== undefined ? Math.max(0, Number(p.storage_extra_price_usd)) : null,
        p.storage_upgrade_url ?? null,
      ]
    );
  }

  if (directives.r2) {
    const r = directives.r2;
    if (r.r2_prefix !== undefined) {
      process.env.R2_PREFIX = String(r.r2_prefix || '').trim();
    }
    if (r.r2_account_id && r.r2_access_key_id && r.r2_secret_access_key && r.r2_bucket_name) {
      await db.query(
        `UPDATE channel_connections SET
          r2_account_id = $1,
          r2_access_key_id = $2,
          r2_secret_access_key = $3,
          r2_bucket_name = $4,
          r2_public_url = COALESCE($5, r2_public_url),
          updated_at = CURRENT_TIMESTAMP
         WHERE id = 1`,
        [
          r.r2_account_id,
          r.r2_access_key_id,
          r.r2_secret_access_key,
          r.r2_bucket_name,
          r.r2_public_url ?? null,
        ]
      );
    }
  }

  if (directives.cleanup) {
    await cleanupStorageFiles(directives.cleanup);
  }

  if (directives.release?.latest_version) {
    await db.query(
      `UPDATE system_settings SET
        latest_available_version = $1,
        latest_release_notes = COALESCE($2, latest_release_notes),
        updated_at = CURRENT_TIMESTAMP
       WHERE id = 1`,
      [
        String(directives.release.latest_version).trim(),
        directives.release.release_notes ?? null,
      ]
    );
  }

  const freshStorage = await getStorageUsageSummary();
  emitRealtimeEvent('storage.updated', { storage: freshStorage });
}

export async function pushHeartbeatToMaster(): Promise<void> {
  const cfg = getMasterAgentConfig();
  if (!cfg.masterUrl || !cfg.instanceKey) return;

  try {
    const telemetry = await collectInstanceTelemetry();
    const resp = await fetch(`${cfg.masterUrl}/api/agent/heartbeat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-instance-key': cfg.instanceKey,
      },
      body: JSON.stringify(telemetry),
    });

    if (!resp.ok) {
      lastSyncStatus = {
        connected: false,
        masterUrl: cfg.masterUrl,
        lastHeartbeatAt: lastSyncStatus.lastHeartbeatAt,
        lastError: `HTTP ${resp.status}`,
      };
      return;
    }

    const data = (await resp.json().catch(() => ({}))) as any;
    lastSyncStatus = {
      connected: true,
      masterUrl: cfg.masterUrl,
      lastHeartbeatAt: new Date().toISOString(),
      lastError: null,
    };

    // Aplicar directivas en tiempo real enviadas desde el Panel Maestro (plan, cuota, R2 compartido, limpieza)
    if (data?.directives) {
      await applyMasterDirectives(data.directives);
    }
  } catch (err) {
    lastSyncStatus = {
      connected: false,
      masterUrl: cfg.masterUrl,
      lastHeartbeatAt: lastSyncStatus.lastHeartbeatAt,
      lastError: (err as Error).message,
    };
  }
}

export async function startMasterPanelAgent(): Promise<void> {
  await refreshMasterConfigFromDb();
  const cfg = getMasterAgentConfig();
  if (!cfg.masterUrl || !cfg.instanceKey) {
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    lastSyncStatus = {
      connected: false,
      masterUrl: '',
      lastHeartbeatAt: null,
      lastError: null,
    };
    return;
  }
  console.log(`[MASTER-AGENT] Conectando instancia en tiempo real con ${cfg.masterUrl}`);
  await pushHeartbeatToMaster().catch(() => {});
  if (heartbeatTimer) clearInterval(heartbeatTimer);
  heartbeatTimer = setInterval(() => {
    pushHeartbeatToMaster().catch(() => {});
  }, 15000);
}
