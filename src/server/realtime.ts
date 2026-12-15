import { Request, Response } from 'express';

export type RealtimeEventType =
  | 'connected'
  | 'message.new'
  | 'message.status'
  | 'message.edited'
  | 'message.deleted'
  | 'conversation.update'
  | 'wa.status'
  | 'wa.sync'
  | 'inbox.refresh'
  | 'storage.updated'
  | 'ticket.updated'
  | 'deal.updated'
  | 'bot.updated'
  | 'survey.updated';

interface SseClient {
  id: string;
  userId: number;
  res: Response;
  connectedAt: number;
}

const clients = new Set<SseClient>();
let clientSeq = 0;

// Heartbeat cada 25s para mantener vivas las conexiones SSE a través de proxies/NAT
const heartbeatTimer = setInterval(() => {
  if (clients.size === 0) return;
  for (const client of clients) {
    try {
      client.res.write(': ping\n\n');
    } catch {
      clients.delete(client);
    }
  }
}, 25000);
heartbeatTimer.unref?.();

export function registerSseClient(userId: number, req: Request, res: Response): void {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const client: SseClient = {
    id: `sse_${++clientSeq}_${Date.now()}`,
    userId,
    res,
    connectedAt: Date.now(),
  };

  clients.add(client);

  try {
    res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, clients: clients.size })}\n\n`);
  } catch {
    clients.delete(client);
    return;
  }

  req.on('close', () => {
    clients.delete(client);
  });
}

export function emitRealtimeEvent(event: RealtimeEventType, data: unknown): void {
  if (clients.size === 0) return;
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const client of clients) {
    try {
      client.res.write(payload);
    } catch {
      clients.delete(client);
    }
  }
}

export function getRealtimeClientCount(): number {
  return clients.size;
}
