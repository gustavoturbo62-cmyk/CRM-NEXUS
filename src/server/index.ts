import express from 'express';
import compression from 'compression';
import cors from 'cors';
import path from 'path';
import fs from 'fs';
import net from 'net';
import { execSync } from 'child_process';
import dotenv from 'dotenv';
import { initializeSchema } from './schema';
import { db } from './db';
import { router } from './routes';
import { initWhatsAppQrEngineOnBoot, getWhatsAppQrRuntimeState } from './whatsapp-qr-service';
import { getRealtimeClientCount } from './realtime';
import { startMasterPanelAgent } from './master-agent';
import { startBotFollowupScheduler } from './bot-engine';

dotenv.config();

// Evitar que errores asíncronos internos del WebSocket de WhatsApp cierren el proceso del servidor
process.on('uncaughtException', (err) => {
  console.error('[WARN] Excepción capturada (servidor continúa activo):', err?.message || err);
});

process.on('unhandledRejection', (reason: any) => {
  console.error('[WARN] Promesa rechazada capturada (servidor continúa activo):', reason?.message || reason);
});

const app = express();
const PORT = Number(process.env.PORT || 3000);

app.disable('x-powered-by');
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

app.use(cors());
app.use(
  compression({
    filter: (req, res) => {
      if (req.path === '/api/inbox/events') return false;
      return compression.filter(req, res);
    },
  })
);
// Allow uploading base64 media (favicon, PWA logo, profile avatars, quick reply audio/video/docs/photos) up to 40MB
app.use(express.json({ limit: '40mb' }));
app.use(express.urlencoded({ extended: true, limit: '40mb' }));

// Health check para monitoreo y supervisores
app.get('/health', async (_req, res) => {
  try {
    await db.query('SELECT 1');
    const wa = getWhatsAppQrRuntimeState();
    res.json({
      status: 'ok',
      db: db.getEngineMode(),
      whatsapp: wa.status,
      sseClients: getRealtimeClientCount(),
      uptimeSec: Math.round(process.uptime()),
    });
  } catch (err) {
    res.status(503).json({ status: 'error', error: (err as Error).message });
  }
});

// Mount API & Dynamic Manifest Routes
app.use(router);

// Serve persistent user media files (WhatsApp audios, photos, videos, documents)
const mediaDir = path.join(process.cwd(), 'data', 'media');
if (!fs.existsSync(mediaDir)) {
  fs.mkdirSync(mediaDir, { recursive: true });
}
app.use('/media', express.static(mediaDir));

// Serve local fallback uploads when Cloudflare R2 is not configured
const uploadsDir = path.join(process.cwd(), 'data', 'uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}
app.use('/uploads', express.static(uploadsDir, { maxAge: '30d' }));

// Serve static compiled frontend & Service Worker
const publicDir = path.join(__dirname, '..', 'public');
app.use(
  express.static(publicDir, {
    setHeaders: (res, filePath) => {
      if (filePath.endsWith('sw.js')) {
        res.setHeader('Service-Worker-Allowed', '/');
        res.setHeader('Cache-Control', 'no-cache');
      }
    },
  })
);

// SPA fallback
app.get('*', (_req, res) => {
  res.sendFile(path.join(publicDir, 'index.html'));
});

function ensurePortFree(port: number): Promise<void> {
  return new Promise((resolve) => {
    const tester = net
      .createServer()
      .once('error', (err: any) => {
        if (err.code === 'EADDRINUSE' && process.platform === 'win32') {
          try {
            const out = execSync(`netstat -ano | findstr :${port}`, { encoding: 'utf-8' });
            const lines = out.split(/\r?\n/).filter((l) => l.includes('LISTENING'));
            for (const line of lines) {
              const parts = line.trim().split(/\s+/);
              const pid = Number(parts[parts.length - 1]);
              if (pid && pid !== process.pid) {
                try {
                  process.kill(pid, 'SIGTERM');
                } catch {
                  // ignore
                }
              }
            }
          } catch {
            // ignore
          }
          setTimeout(resolve, 600);
        } else {
          resolve();
        }
      })
      .once('listening', () => {
        tester.close(() => resolve());
      })
      .listen(port);
  });
}

async function startServer() {
  try {
    await ensurePortFree(PORT);
    console.log('[BOOT] Inicializando base de datos PostgreSQL...');
    await initializeSchema();

    const server = app.listen(PORT, () => {
      console.log(`[SERVER] Servidor SaaS CRM compilado ejecutandose en http://localhost:${PORT}`);
      // Iniciar motor WhatsApp QR en segundo plano sin bloquear el arranque HTTP
      initWhatsAppQrEngineOnBoot().catch((err) => {
        console.error('[WA-QR] Aviso en inicio de motor WhatsApp:', err);
      });
      // Conectar agente en tiempo real con el Panel Maestro (app.midominio.com) si está configurado
      startMasterPanelAgent();
      // Iniciar programador de seguimientos automáticos del Bot (wait_followup)
      startBotFollowupScheduler();
    });

    server.on('error', (err: any) => {
      if (err.code === 'EADDRINUSE') {
        console.error(`[ERROR] El puerto ${PORT} ya está en uso por otra ventana o proceso de Node.`);
      } else {
        console.error('[ERROR] Error en servidor HTTP:', err);
      }
      process.exit(1);
    });
  } catch (err) {
    console.error('[ERROR] Error al iniciar el servidor:', err);
    process.exit(1);
  }
}

startServer();
