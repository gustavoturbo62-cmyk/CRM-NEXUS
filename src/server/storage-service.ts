import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  HeadBucketCommand,
} from '@aws-sdk/client-s3';
import { db } from './db';
import { emitRealtimeEvent } from './realtime';

const execFileAsync = promisify(execFile);

let ffmpegBinaryPath: string | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const staticPath = require('ffmpeg-static');
  if (typeof staticPath === 'string' && fs.existsSync(staticPath)) {
    ffmpegBinaryPath = staticPath;
  }
} catch {
  ffmpegBinaryPath = null;
}

export interface R2Config {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucketName: string;
  publicUrl: string;
  prefix: string;
}

export interface UploadedMediaResult {
  url: string;
  storage: 'r2' | 'local' | 'passthrough';
  key?: string;
  mimeType: string;
  filename: string;
  sizeBytes?: number;
  originalSizeBytes?: number;
}

export interface StorageUsageSummary {
  usedBytes: number;
  originalBytes: number;
  savedBytes: number;
  quotaGb: number;
  quotaBytes: number;
  percentUsed: number;
  fileCount: number;
  provider: 'r2' | 'local';
  bucketName: string;
  extraPriceUsd: number;
  upgradeUrl: string;
  planName: string;
  planPriceUsd: number;
  planStatus: string;
  planStartDate: string;
  planRenewalDate: string;
  isExpired: boolean;
  daysUntilExpiry: number | null;
  byCategory: {
    images: { count: number; bytes: number };
    videos: { count: number; bytes: number };
    audios: { count: number; bytes: number };
    documents: { count: number; bytes: number };
  };
}

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/svg+xml': 'svg',
  'image/x-icon': 'ico',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
  'audio/ogg': 'ogg',
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/webm': 'webm',
  'audio/mp4': 'm4a',
  'audio/wav': 'wav',
  'application/pdf': 'pdf',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.ms-excel': 'xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/zip': 'zip',
  'text/plain': 'txt',
  'text/csv': 'csv',
};

let cachedClientSignature = '';
let cachedClient: S3Client | null = null;

function buildS3Client(cfg: R2Config): S3Client {
  const sig = `${cfg.accountId}|${cfg.accessKeyId}|${cfg.secretAccessKey}`;
  if (cachedClient && cachedClientSignature === sig) {
    return cachedClient;
  }
  cachedClientSignature = sig;
  cachedClient = new S3Client({
    region: 'auto',
    endpoint: `https://${cfg.accountId}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: cfg.accessKeyId,
      secretAccessKey: cfg.secretAccessKey,
    },
  });
  return cachedClient;
}

export function isR2Configured(cfg: R2Config): boolean {
  return Boolean(
    cfg.accountId.trim() &&
      cfg.accessKeyId.trim() &&
      cfg.secretAccessKey.trim() &&
      cfg.bucketName.trim()
  );
}

export async function getEffectiveR2Config(
  override?: Partial<R2Config>
): Promise<R2Config> {
  let dbRow: Record<string, any> = {};
  try {
    const res = await db.query(
      `SELECT r2_account_id, r2_access_key_id, r2_secret_access_key, r2_bucket_name, r2_public_url
       FROM channel_connections WHERE id = 1`
    );
    if (res.rows[0]) {
      dbRow = res.rows[0];
    }
  } catch {
    // Ignore early boot
  }

  const pick = (o?: string, d?: string, e?: string) =>
    String(o ?? '').trim() || String(d ?? '').trim() || String(e ?? '').trim();

  return {
    accountId: pick(override?.accountId, dbRow.r2_account_id, process.env.R2_ACCOUNT_ID),
    accessKeyId: pick(
      override?.accessKeyId,
      dbRow.r2_access_key_id,
      process.env.R2_ACCESS_KEY_ID
    ),
    secretAccessKey: pick(
      override?.secretAccessKey,
      dbRow.r2_secret_access_key,
      process.env.R2_SECRET_ACCESS_KEY
    ),
    bucketName: pick(
      override?.bucketName,
      dbRow.r2_bucket_name,
      process.env.R2_BUCKET_NAME
    ),
    publicUrl: pick(override?.publicUrl, dbRow.r2_public_url, process.env.R2_PUBLIC_URL),
    prefix: String(override?.prefix ?? process.env.R2_PREFIX ?? '')
      .trim()
      .replace(/^\/+|\/+$/g, ''),
  };
}

function sanitizeFilename(rawName: string, ext: string): string {
  const base = rawName
    .replace(/[/\\?%*:|"<>]/g, '')
    .replace(/\s+/g, '_')
    .replace(/[^a-zA-Z0-9._-]/g, '')
    .slice(0, 64);
  if (!base) return `file.${ext}`;
  if (base.includes('.')) return base;
  return `${base}.${ext}`;
}

async function compressVideoBufferIfPossible(
  inputBuffer: Buffer,
  inputExt: string
): Promise<{ buffer: Buffer; mimeType: string; ext: string } | null> {
  if (!ffmpegBinaryPath || inputBuffer.length < 350 * 1024) {
    return null;
  }
  const tmpId = `crm-vid-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
  const inPath = path.join(os.tmpdir(), `${tmpId}.${inputExt || 'mp4'}`);
  const outPath = path.join(os.tmpdir(), `${tmpId}-out.mp4`);

  try {
    fs.writeFileSync(inPath, inputBuffer);
    await execFileAsync(
      ffmpegBinaryPath,
      [
        '-y',
        '-i',
        inPath,
        '-vf',
        "scale='min(1280,iw)':-2",
        '-c:v',
        'libx264',
        '-crf',
        '28',
        '-preset',
        'veryfast',
        '-c:a',
        'aac',
        '-b:a',
        '96k',
        '-movflags',
        '+faststart',
        outPath,
      ],
      { timeout: 60000 }
    );
    if (fs.existsSync(outPath)) {
      const compressed = fs.readFileSync(outPath);
      if (compressed.length > 0 && compressed.length < inputBuffer.length) {
        return { buffer: compressed, mimeType: 'video/mp4', ext: 'mp4' };
      }
    }
    return null;
  } catch (err) {
    console.warn('[MEDIA] Compresión de video omitida:', (err as Error).message);
    return null;
  } finally {
    try {
      if (fs.existsSync(inPath)) fs.unlinkSync(inPath);
    } catch {}
    try {
      if (fs.existsSync(outPath)) fs.unlinkSync(outPath);
    } catch {}
  }
}

export async function getStorageUsageSummary(): Promise<StorageUsageSummary> {
  let settings: Record<string, any> = {};
  try {
    const sRes = await db.query(
      `SELECT plan_name, plan_price_usd, plan_status, plan_start_date, plan_renewal_date,
              storage_quota_gb, storage_extra_price_usd, storage_upgrade_url
       FROM system_settings WHERE id = 1`
    );
    settings = sRes.rows[0] || {};
  } catch {
    settings = {};
  }

  const quotaGb = Number(settings.storage_quota_gb ?? process.env.STORAGE_QUOTA_GB ?? 3) || 3;
  const quotaBytes = Math.round(quotaGb * 1024 * 1024 * 1024);

  let usedBytes = 0;
  let originalBytes = 0;
  let fileCount = 0;
  const byCategory = {
    images: { count: 0, bytes: 0 },
    videos: { count: 0, bytes: 0 },
    audios: { count: 0, bytes: 0 },
    documents: { count: 0, bytes: 0 },
  };

  const addFileStat = (mimeOrExt: string, sz: number, orig: number) => {
    usedBytes += sz;
    originalBytes += orig;
    fileCount += 1;
    const m = String(mimeOrExt || '').toLowerCase();
    if (m.startsWith('image/') || /\.(jpg|jpeg|png|webp|gif|svg|ico)$/.test(m)) {
      byCategory.images.count += 1;
      byCategory.images.bytes += sz;
    } else if (m.startsWith('video/') || /\.(mp4|webm|mov|mkv)$/.test(m)) {
      byCategory.videos.count += 1;
      byCategory.videos.bytes += sz;
    } else if (m.startsWith('audio/') || /\.(ogg|mp3|wav|m4a|opus)$/.test(m)) {
      byCategory.audios.count += 1;
      byCategory.audios.bytes += sz;
    } else {
      byCategory.documents.count += 1;
      byCategory.documents.bytes += sz;
    }
  };

  try {
    const fRes = await db.query(
      `SELECT mime_type, size_bytes, original_size_bytes FROM storage_files`
    );
    for (const row of fRes.rows) {
      const sz = Number(row.size_bytes || 0);
      const orig = Number(row.original_size_bytes || sz);
      addFileStat(row.mime_type, sz, orig);
    }
  } catch {
    // Table may not exist yet
  }

  // También contabilizar archivos multimedia locales de WhatsApp (data/media) en tiempo real
  try {
    const waMediaDir = path.join(process.cwd(), 'data', 'media');
    if (fs.existsSync(waMediaDir)) {
      const entries = fs.readdirSync(waMediaDir);
      for (const name of entries) {
        const full = path.join(waMediaDir, name);
        try {
          const stat = fs.statSync(full);
          if (stat.isFile()) {
            addFileStat(name, stat.size, stat.size);
          }
        } catch {
          // ignore
        }
      }
    }
  } catch {
    // ignore
  }

  const cfg = await getEffectiveR2Config();
  const r2Active = isR2Configured(cfg);
  const percentUsed =
    quotaBytes > 0 ? Math.min(100, Math.round((usedBytes / quotaBytes) * 1000) / 10) : 0;

  const planStatus = String(settings.plan_status || 'active');
  const planStartDate = String(settings.plan_start_date || '');
  const planRenewalDate = String(settings.plan_renewal_date || '');

  let isExpired = planStatus === 'suspended';
  let daysUntilExpiry: number | null = null;
  if (planRenewalDate) {
    const parsed = new Date(`${planRenewalDate}T23:59:59`);
    if (!Number.isNaN(parsed.getTime())) {
      const diffMs = parsed.getTime() - Date.now();
      daysUntilExpiry = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
      if (diffMs < 0) isExpired = true;
    }
  }

  return {
    usedBytes,
    originalBytes,
    savedBytes: Math.max(0, originalBytes - usedBytes),
    quotaGb,
    quotaBytes,
    percentUsed,
    fileCount,
    provider: r2Active ? 'r2' : 'local',
    bucketName: cfg.bucketName || 'local/uploads',
    extraPriceUsd: Number(settings.storage_extra_price_usd ?? 2) || 2,
    upgradeUrl: String(settings.storage_upgrade_url || ''),
    planName: String(settings.plan_name || 'Plan Emprendedor'),
    planPriceUsd: Number(settings.plan_price_usd ?? 0) || 0,
    planStatus,
    planStartDate,
    planRenewalDate,
    isExpired,
    daysUntilExpiry,
    byCategory,
  };
}

export async function uploadMediaDataUrl(input: {
  dataUrl: string;
  filename?: string;
  mimeType?: string;
  folder?: string;
  originalSizeBytes?: number;
}): Promise<UploadedMediaResult> {
  const raw = String(input.dataUrl || '').trim();
  const fallbackMime = String(input.mimeType || 'application/octet-stream').trim();
  const fallbackName = String(input.filename || '').trim();

  if (
    !raw ||
    raw.startsWith('http://') ||
    raw.startsWith('https://') ||
    raw.startsWith('/uploads/') ||
    raw.startsWith('/media/') ||
    raw.startsWith('/api/media/r2/')
  ) {
    return {
      url: raw,
      storage: 'passthrough',
      mimeType: fallbackMime,
      filename: fallbackName,
    };
  }

  const match = raw.match(/^data:([^;]+);base64,(.+)$/s);
  if (!match) {
    return {
      url: raw,
      storage: 'passthrough',
      mimeType: fallbackMime,
      filename: fallbackName,
    };
  }

  let detectedMime = (match[1] || fallbackMime).split(';')[0].trim().toLowerCase();
  let buffer: Buffer = Buffer.from(match[2], 'base64');
  const originalSizeBytes = Math.max(
    buffer.length,
    Number(input.originalSizeBytes || buffer.length)
  );
  let ext =
    MIME_TO_EXT[detectedMime] ||
    (fallbackName.includes('.') ? fallbackName.split('.').pop()!.toLowerCase() : 'bin');

  // Auto-compress videos via ffmpeg-static (720p H.264) to minimize storage footprint
  if (detectedMime.startsWith('video/')) {
    const compressed = await compressVideoBufferIfPossible(buffer, ext);
    if (compressed) {
      buffer = compressed.buffer;
      detectedMime = compressed.mimeType;
      ext = compressed.ext;
    }
  }

  // Enforce account storage quota (default 3 GB)
  const usage = await getStorageUsageSummary();
  if (usage.quotaBytes > 0 && usage.usedBytes + buffer.length > usage.quotaBytes) {
    throw new Error(
      `Cuota de almacenamiento alcanzada (${usage.quotaGb} GB). Amplía tu espacio por $${usage.extraPriceUsd} USD adicionales o libera archivos antiguos.`
    );
  }

  const baseName = fallbackName ? fallbackName.replace(/\.[^.]+$/, '') : `media`;
  const safeFile = sanitizeFilename(`${baseName}.${ext}`, ext);
  const folder = String(input.folder || 'chat')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .toLowerCase();

  const now = new Date();
  const yyyy = String(now.getUTCFullYear());
  const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
  const uniqueId = `${Date.now()}-${crypto.randomBytes(5).toString('hex')}`;
  const cfg = await getEffectiveR2Config();
  const baseKey = `${folder}/${yyyy}/${mm}/${uniqueId}-${safeFile}`;
  const key = cfg.prefix ? `${cfg.prefix}/${baseKey}` : baseKey;

  let storageProvider: 'r2' | 'local' = 'local';
  let finalUrl = `/uploads/${key}`;

  if (isR2Configured(cfg)) {
    try {
      const client = buildS3Client(cfg);
      await client.send(
        new PutObjectCommand({
          Bucket: cfg.bucketName,
          Key: key,
          Body: buffer,
          ContentType: detectedMime,
          CacheControl: 'public, max-age=31536000, immutable',
        })
      );
      storageProvider = 'r2';
      finalUrl = cfg.publicUrl
        ? `${cfg.publicUrl.replace(/\/+$/, '')}/${key}`
        : `/api/media/r2/${key}`;
    } catch (err) {
      console.error(
        '[R2] Error subiendo archivo a Cloudflare R2, usando fallback local:',
        (err as Error).message
      );
    }
  }

  if (storageProvider === 'local') {
    const uploadsRoot = path.join(process.cwd(), 'data', 'uploads');
    const targetPath = path.join(uploadsRoot, ...key.split('/'));
    const targetDir = path.dirname(targetPath);
    if (!fs.existsSync(targetDir)) {
      fs.mkdirSync(targetDir, { recursive: true });
    }
    fs.writeFileSync(targetPath, buffer);
  }

  // Record file in storage_files for quota & Modo Dios management
  try {
    await db.query(
      `INSERT INTO storage_files
       (storage_provider, object_key, public_url, filename, mime_type, folder, size_bytes, original_size_bytes)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        storageProvider,
        key,
        finalUrl,
        safeFile,
        detectedMime,
        folder,
        buffer.length,
        originalSizeBytes,
      ]
    );
  } catch (err) {
    console.warn('[STORAGE] No se pudo registrar archivo en storage_files:', (err as Error).message);
  }

  getStorageUsageSummary()
    .then((summary) => emitRealtimeEvent('storage.updated', { storage: summary }))
    .catch(() => {});

  return {
    url: finalUrl,
    storage: storageProvider,
    key,
    mimeType: detectedMime,
    filename: safeFile,
    sizeBytes: buffer.length,
    originalSizeBytes,
  };
}

export async function deleteStorageFileById(id: number): Promise<{ deleted: boolean; freedBytes: number }> {
  const res = await db.query('SELECT * FROM storage_files WHERE id = $1', [id]);
  if (res.rowCount === 0) return { deleted: false, freedBytes: 0 };
  const row = res.rows[0];
  await removePhysicalObject(row.storage_provider, row.object_key);
  await db.query('DELETE FROM storage_files WHERE id = $1', [id]);
  getStorageUsageSummary()
    .then((summary) => emitRealtimeEvent('storage.updated', { storage: summary }))
    .catch(() => {});
  return { deleted: true, freedBytes: Number(row.size_bytes || 0) };
}

async function removePhysicalObject(provider: string, key: string): Promise<void> {
  if (!key || key.includes('..')) return;
  if (provider === 'r2') {
    try {
      const cfg = await getEffectiveR2Config();
      if (isR2Configured(cfg)) {
        const client = buildS3Client(cfg);
        await client.send(
          new DeleteObjectCommand({
            Bucket: cfg.bucketName,
            Key: key,
          })
        );
      }
    } catch (err) {
      console.warn('[R2] Aviso eliminando objeto:', (err as Error).message);
    }
  } else {
    try {
      const localPath = path.join(process.cwd(), 'data', 'uploads', ...key.split('/'));
      if (fs.existsSync(localPath)) {
        fs.unlinkSync(localPath);
      }
    } catch (err) {
      console.warn('[LOCAL] Aviso eliminando archivo:', (err as Error).message);
    }
  }
}

export async function cleanupStorageFiles(options: {
  olderThanDays?: number;
  folder?: string;
  all?: boolean;
}): Promise<{ deletedCount: number; freedBytes: number }> {
  let query = 'SELECT id, storage_provider, object_key, size_bytes FROM storage_files';
  const params: any[] = [];
  const clauses: string[] = [];

  if (!options.all) {
    if (options.olderThanDays && options.olderThanDays > 0) {
      const cutoff = new Date(Date.now() - options.olderThanDays * 24 * 60 * 60 * 1000).toISOString();
      params.push(cutoff);
      clauses.push(`created_at < $${params.length}`);
    }
    if (options.folder) {
      params.push(options.folder);
      clauses.push(`folder = $${params.length}`);
    }
  }

  if (clauses.length > 0) {
    query += ' WHERE ' + clauses.join(' AND ');
  }

  const rows = (await db.query(query, params)).rows;
  let deletedCount = 0;
  let freedBytes = 0;

  for (const row of rows) {
    await removePhysicalObject(row.storage_provider, row.object_key);
    await db.query('DELETE FROM storage_files WHERE id = $1', [row.id]);
    deletedCount += 1;
    freedBytes += Number(row.size_bytes || 0);
  }

  getStorageUsageSummary()
    .then((summary) => emitRealtimeEvent('storage.updated', { storage: summary }))
    .catch(() => {});

  return { deletedCount, freedBytes };
}

export async function getR2Object(key: string, rangeHeader?: string) {
  const cfg = await getEffectiveR2Config();
  if (!isR2Configured(cfg)) {
    throw new Error('Cloudflare R2 no está configurado.');
  }
  const cleanKey = key.replace(/^\/+/, '');
  if (!cleanKey || cleanKey.includes('..')) {
    throw new Error('Clave de archivo inválida.');
  }
  const client = buildS3Client(cfg);
  const resp = await client.send(
    new GetObjectCommand({
      Bucket: cfg.bucketName,
      Key: cleanKey,
      ...(rangeHeader ? { Range: rangeHeader } : {}),
    })
  );
  return resp;
}

export async function testR2Connection(override?: Partial<R2Config>): Promise<{
  ok: boolean;
  message: string;
  bucket?: string;
  endpoint?: string;
}> {
  const cfg = await getEffectiveR2Config(override);
  if (!isR2Configured(cfg)) {
    return {
      ok: false,
      message:
        'Faltan credenciales de Cloudflare R2 (Account ID, Access Key ID, Secret Access Key y Bucket Name).',
    };
  }

  const endpoint = `https://${cfg.accountId}.r2.cloudflarestorage.com`;
  try {
    const client = buildS3Client(cfg);
    await client.send(new HeadBucketCommand({ Bucket: cfg.bucketName }));
    return {
      ok: true,
      message: `Conexión exitosa con el bucket "${cfg.bucketName}" en Cloudflare R2.`,
      bucket: cfg.bucketName,
      endpoint,
    };
  } catch (err: any) {
    return {
      ok: false,
      message: `No se pudo conectar a R2 (${err?.name || 'Error'}): ${err?.message || 'Verifica tus credenciales y permisos del bucket.'}`,
      bucket: cfg.bucketName,
      endpoint,
    };
  }
}
