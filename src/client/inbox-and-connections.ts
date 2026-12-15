import {
  ChannelConnections,
  OmnichannelConversation,
  OmnichannelMessage,
  QuickReplyItem,
  CrmTagItem,
  ConversationNoteItem,
  UserItem,
} from './types';
import {
  formatSystemCurrency,
  getActiveSettings,
  showSystemToast,
  showSystemConfirmModal,
  showSystemFormModal,
} from './theme-engine';
import { svgIcon, IconName, filledBrandIcon, BrandChannelName } from './icons';
import { openWhatsAppPhotoEditor } from './photo-editor';
import { compressImageFileToDataUrl } from './god-mode';

export interface PendingMediaAttachment {
  media_type: 'image' | 'video' | 'audio' | 'document' | 'sticker';
  media_url: string;
  media_filename: string;
  media_mimetype: string;
}

export interface WaSyncStatus {
  active: boolean;
  channel?: 'all' | 'whatsapp' | 'instagram' | 'facebook' | 'tiktok';
  title?: string;
  detail?: string;
  pct?: number;
  chats: number;
  totalMessages: number;
  processedMessages: number;
  elapsedMs: number;
}

export interface OmnichannelSubState {
  waSync?: WaSyncStatus;
  connections: ChannelConnections | null;
  conversations: OmnichannelConversation[];
  messages: OmnichannelMessage[];
  quickReplies: QuickReplyItem[];
  tags: CrmTagItem[];
  notes: ConversationNoteItem[];
  users: UserItem[];
  selectedConversationId: number | null;
  channelFilter: 'all' | 'whatsapp' | 'facebook' | 'instagram' | 'tiktok';
  tagFilter: string;
  searchQuery: string;
  sideDrawerTab: 'none' | 'profile' | 'gallery' | 'soon';
  galleryFilter?: 'all' | 'image' | 'video' | 'document';
  pendingAttachment: PendingMediaAttachment | null;
  replyingTo?: {
    id: number;
    sender: string;
    body: string;
    media_url?: string;
    media_type?: string;
  } | null;
  lastSentMessageId?: number | null;
}

function escapeHtml(str: string): string {
  if (!str) return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function renderDeliveryChecks(status?: 'sent' | 'delivered' | 'read', msgId?: number): string {
  const currentStatus = status || 'read';
  const attr = msgId ? ` data-delivery-checks="${msgId}"` : '';
  if (currentStatus === 'sent') {
    return `
      <span class="msg-checks check-sent"${attr} title="Enviado">
        <svg width="15" height="15" viewBox="0 0 16 15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M3 8.5L6.5 12L13 3.5"/>
        </svg>
      </span>
    `;
  }
  if (currentStatus === 'delivered') {
    return `
      <span class="msg-checks check-delivered"${attr} title="Entregado">
        <svg width="18" height="15" viewBox="0 0 20 15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M2 8.5L5.5 12L12 3.5"/>
          <path d="M7 8.5L10.5 12L17 3.5"/>
        </svg>
      </span>
    `;
  }
  return `
    <span class="msg-checks check-read"${attr} title="Visto / Leído">
      <svg width="18" height="15" viewBox="0 0 20 15" fill="none" stroke="#38bdf8" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M2 8.5L5.5 12L12 3.5"/>
        <path d="M7 8.5L10.5 12L17 3.5"/>
      </svg>
    </span>
  `;
}

export function parseTagsJson(raw?: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map((t) => String(t).trim()).filter(Boolean) : [];
  } catch {
    return [];
  }
}

export function getTagColor(tagName: string, catalog: CrmTagItem[]): string {
  const found = catalog.find((t) => t.name.toLowerCase() === tagName.toLowerCase());
  return found?.color || '#6366f1';
}

export function renderMinimalTagPill(
  tagName: string,
  catalog: CrmTagItem[],
  extraClass = '',
  attrs = ''
): string {
  const color = getTagColor(tagName, catalog);
  return `<span class="tag-pill-minimal ${extraClass}" style="--tag-color:${color};" ${attrs}><span class="tag-dot"></span><span>${tagName}</span></span>`;
}

async function readLocalFileAsDataUrl(file: File): Promise<string> {
  if (file.type && file.type.startsWith('image/')) {
    const compressed = await compressImageFileToDataUrl(file, 1600, 0.8);
    return compressed.dataUrl;
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('No se pudo leer el archivo seleccionado'));
    reader.readAsDataURL(file);
  });
}

function detectMediaTypeFromMime(mime: string): 'image' | 'video' | 'audio' | 'document' {
  const m = (mime || '').toLowerCase();
  if (m.startsWith('image/')) return 'image';
  if (m.startsWith('video/')) return 'video';
  if (m.startsWith('audio/')) return 'audio';
  return 'document';
}

function mediaTypeIcon(type?: string): IconName {
  switch (type) {
    case 'image':
      return 'image';
    case 'video':
      return 'video';
    case 'audio':
      return 'music';
    case 'document':
      return 'fileText';
    default:
      return 'messageSquare';
  }
}

function mediaTypeLabel(type?: string): string {
  switch (type) {
    case 'image':
      return 'Foto';
    case 'video':
      return 'Video';
    case 'audio':
      return 'Audio';
    case 'document':
      return 'Documento';
    default:
      return 'Texto';
  }
}

function channelIconName(channel: OmnichannelConversation['channel']): IconName {
  switch (channel) {
    case 'whatsapp':
      return 'whatsapp';
    case 'facebook':
      return 'facebook';
    case 'instagram':
      return 'instagram';
    case 'tiktok':
      return 'tiktok';
  }
}

function channelLabel(channel: OmnichannelConversation['channel']): string {
  switch (channel) {
    case 'whatsapp':
      return 'WhatsApp';
    case 'facebook':
      return 'Facebook';
    case 'instagram':
      return 'Instagram';
    case 'tiktok':
      return 'TikTok';
  }
}

function waSyncProgress(s: WaSyncStatus): { pct: number; detail: string; title: string } {
  const total = s.totalMessages || 0;
  const computedPct = total > 0 ? Math.min(99, Math.round((s.processedMessages / total) * 100)) : 25;
  const pct = typeof s.pct === 'number' && s.pct > 0 ? s.pct : computedPct;

  let defaultTitle = 'Sincronizando mensajes';
  let defaultDetail = 'Descargando conversaciones y mensajes en tiempo real...';

  if (s.channel === 'whatsapp') {
    defaultTitle = 'Sincronizando chats de WhatsApp';
    defaultDetail =
      total > 0
        ? `${s.processedMessages.toLocaleString('es-PE')} de ${total.toLocaleString('es-PE')} mensajes · ${s.chats.toLocaleString('es-PE')} chats`
        : 'Conectando con WhatsApp y recibiendo chats...';
  } else if (s.channel === 'instagram') {
    defaultTitle = 'Sincronizando Instagram Direct';
    defaultDetail = 'Descargando conversaciones y respuestas de Instagram...';
  } else if (s.channel === 'facebook') {
    defaultTitle = 'Sincronizando Facebook Messenger';
    defaultDetail = 'Descargando conversaciones de la Fan Page comercial...';
  } else if (s.channel === 'all') {
    defaultTitle = 'Sincronizando todas las redes';
    defaultDetail = 'Descargando mensajes de WhatsApp, Instagram y Facebook...';
  }

  const title = s.title || defaultTitle;
  const detail = s.detail || defaultDetail;

  return { pct, detail, title };
}

function renderWaSyncBanner(s?: WaSyncStatus): string {
  if (!s || !s.active) return '';
  const { pct, detail, title } = waSyncProgress(s);
  return `
    <div class="wa-sync-banner" id="wa-sync-banner" role="status" aria-live="polite">
      <span class="wa-sync-spinner" aria-hidden="true"></span>
      <div class="wa-sync-text">
        <strong id="wa-sync-title">${title}</strong>
        <span id="wa-sync-detail">${detail}</span>
      </div>
      <div class="wa-sync-bar"><i id="wa-sync-bar-fill" style="width:${pct}%"></i></div>
    </div>
  `;
}

export interface LinkPreviewData {
  title: string;
  description: string;
  image: string;
  favicon?: string;
  domain: string;
  siteName: string;
  error?: string;
}

const linkPreviewClientCache = new Map<string, LinkPreviewData>();

function extractUrlsFromText(text: string): string[] {
  if (!text) return [];
  const urlRegex = /(https?:\/\/[^\s<>"']+)|(www\.[^\s<>"']+)/gi;
  const matches = text.match(urlRegex) || [];
  return matches.map((u) => (u.startsWith('http') ? u : `https://${u}`));
}

function renderFormattedMessageText(text: string): string {
  if (!text) return '';
  let out = escapeHtml(text);

  // Proteger bloques de código ```...``` y código en línea `...`
  const codePlaceholders: string[] = [];
  out = out.replace(/```([\s\S]*?)```/g, (_m, code) => {
    const idx = codePlaceholders.length;
    codePlaceholders.push(`<pre class="m3-code-block"><code>${code.replace(/^\n+|\n+$/g, '')}</code></pre>`);
    return `\u0000CODEBLOCK_${idx}\u0000`;
  });
  out = out.replace(/`([^`\n]+)`/g, (_m, code) => {
    const idx = codePlaceholders.length;
    codePlaceholders.push(`<code class="m3-inline-code">${code}</code>`);
    return `\u0000CODEINLINE_${idx}\u0000`;
  });

  // Enlaces
  out = out.replace(/(https?:\/\/[^\s<>"']+|www\.[^\s<>"']+)/gi, (url) => {
    const fullUrl = url.startsWith('http') ? url : `https://${url}`;
    return `<a href="${fullUrl}" target="_blank" rel="noopener noreferrer" class="chat-inline-link" onclick="event.stopPropagation();">${url}</a>`;
  });

  // Listas estilo WhatsApp (- punto, * punto, 1. numerada) antes de negrita/cursiva
  out = out.replace(/^(?:-|\*)\s+(.+)$/gm, '<span class="m3-msg-list-item"><span class="m3-msg-bullet">•</span><span>$1</span></span>');
  out = out.replace(/^(\d+)\.\s+(.+)$/gm, '<span class="m3-msg-list-item"><span class="m3-msg-num">$1.</span><span>$2</span></span>');

  // Negrita (**texto** o *texto*), Cursiva (_texto_), Tachado (~texto~)
  out = out.replace(/\*\*([^\*\n]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/(^|[\s(>])\*([^\*\n]+)\*(?=$|[\s.,!?;:)<])/g, '$1<strong>$2</strong>');
  out = out.replace(/(^|[\s(>])_([^_\n]+)_(?=$|[\s.,!?;:)<])/g, '$1<em>$2</em>');
  out = out.replace(/(^|[\s(>])~([^~\n]+)~(?=$|[\s.,!?;:)<])/g, '$1<s>$2</s>');

  // Cita / Párrafo destacado (&gt; texto)
  out = out.replace(/^&gt;\s?(.+)$/gm, '<span class="m3-msg-quote-line">$1</span>');

  // Restaurar bloques de código
  out = out.replace(/\u0000CODE(?:BLOCK|INLINE)_(\d+)\u0000/g, (_m, i) => codePlaceholders[Number(i)] || '');
  return out;
}

function renderLinkPreviewCardsHtml(text: string): string {
  const urls = extractUrlsFromText(text);
  if (urls.length === 0) return '';
  const firstUrl = urls[0];
  let domain = firstUrl;
  try {
    domain = new URL(firstUrl).hostname.replace(/^www\./, '');
  } catch {}

  const favicon = `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=128`;
  const cached = linkPreviewClientCache.get(firstUrl);
  if (cached) {
    const title = cached.title || domain;
    const desc = cached.description || '';
    const img = cached.image || '';

    return `
      <a href="${firstUrl}" target="_blank" rel="noopener noreferrer" class="wa-link-preview-card" onclick="event.stopPropagation();">
        ${
          img
            ? `<div class="wa-link-preview-img-box"><img src="${img}" alt="" class="wa-link-preview-img" loading="lazy" onerror="this.src='${favicon}'; this.className='wa-link-preview-fallback-favicon';" /></div>`
            : `<div class="wa-link-preview-img-box" style="background:rgba(0,0,0,0.04);display:flex;align-items:center;justify-content:center;height:60px;"><img src="${favicon}" alt="" class="wa-link-preview-fallback-favicon" style="width:32px;height:32px;" /></div>`
        }
        <div class="wa-link-preview-info">
          <strong class="wa-link-preview-title">${escapeHtml(title)}</strong>
          ${desc ? `<p class="wa-link-preview-desc">${escapeHtml(desc)}</p>` : ''}
          <span class="wa-link-preview-domain">${svgIcon('link', 11)} ${escapeHtml(cached.domain || domain)}</span>
        </div>
      </a>
    `;
  }

  return `
    <a href="${firstUrl}" target="_blank" rel="noopener noreferrer" class="wa-link-preview-card js-link-preview-target" data-url="${firstUrl}" onclick="event.stopPropagation();">
      <div class="wa-link-preview-info">
        <strong class="wa-link-preview-title">${escapeHtml(domain)}</strong>
        <span class="wa-link-preview-domain">${svgIcon('link', 11)} ${escapeHtml(domain)}</span>
      </div>
    </a>
  `;
}

async function fetchInboxHelper<T = any>(url: string, options: RequestInit = {}): Promise<T> {
  const token = localStorage.getItem('nexus_crm_token');
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  const res = await fetch(url, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data as T;
}

async function hydrateLinkPreviews(): Promise<void> {
  const targets = document.querySelectorAll<HTMLElement>('.js-link-preview-target:not([data-hydrated])');
  targets.forEach(async (el) => {
    el.setAttribute('data-hydrated', 'true');
    const url = el.getAttribute('data-url');
    if (!url) return;

    try {
      let data = linkPreviewClientCache.get(url);
      if (!data) {
        const tk = localStorage.getItem('nexus_crm_token') || '';
        data = await fetch(`/api/link-preview?url=${encodeURIComponent(url)}`, {
          headers: tk ? { Authorization: `Bearer ${tk}` } : {},
        }).then((r) => (r.ok ? r.json() : null));
        if (!data) return;
        if (data && !data.error) linkPreviewClientCache.set(url, data);
      }
      if (!data || data.error) return;

      let domain = data.domain || '';
      try {
        if (!domain) domain = new URL(url).hostname.replace(/^www\./, '');
      } catch {}

      const title = data.title || domain;
      const desc = data.description || '';
      const img = data.image || '';
      const favicon = data.favicon || `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=128`;

      el.innerHTML = `
        ${
          img
            ? `<div class="wa-link-preview-img-box"><img src="${img}" alt="" class="wa-link-preview-img" loading="lazy" onerror="this.src='${favicon}'; this.className='wa-link-preview-fallback-favicon';" /></div>`
            : `<div class="wa-link-preview-img-box" style="background:rgba(0,0,0,0.04);display:flex;align-items:center;justify-content:center;height:60px;"><img src="${favicon}" alt="" class="wa-link-preview-fallback-favicon" style="width:32px;height:32px;" /></div>`
        }
        <div class="wa-link-preview-info">
          <strong class="wa-link-preview-title">${escapeHtml(title)}</strong>
          ${desc ? `<p class="wa-link-preview-desc">${escapeHtml(desc)}</p>` : ''}
          <span class="wa-link-preview-domain">${svgIcon('link', 11)} ${escapeHtml(data.domain || domain)}</span>
        </div>
      `;
    } catch {
      // Ignorar error y mantener tarjeta básica
    }
  });
}

function deliveryBadgeLabel(via: OmnichannelMessage['delivery_via']): string {
  switch (via) {
    case 'wa-qr':
      return 'WhatsApp';
    case 'wa-api':
      return 'WhatsApp API';
    case 'wa-chatbot':
      return 'Chatbot IA';
    case 'wa-broadcast':
      return 'Masivo API';
    case 'tiktok':
      return 'TikTok';
    default:
      return 'Meta Inbox';
  }
}

function renderMessageMediaHtml(m: OmnichannelMessage): string {
  const type = m.media_type || 'none';
  const url = m.media_url || '';
  if (type === 'none' || !url) return '';

  const filename = m.media_filename || 'archivo_adjunto';
  if (type === 'image') {
    // Las imágenes se procesan preferentemente como wa-standalone-image-card
    return `
      <div class="chat-media-attachment js-open-media-lightbox" data-media-type="image" data-media-url="${url}" data-media-title="${escapeHtml(filename)}" style="cursor:pointer;">
        <img src="${url}" alt="${escapeHtml(filename)}" loading="lazy" />
      </div>
    `;
  }
  if (type === 'video') {
    return `
      <div class="chat-media-attachment js-open-media-lightbox" data-media-type="video" data-media-url="${url}" data-media-title="${escapeHtml(filename)}" style="cursor:pointer;position:relative;border-radius:10px;overflow:hidden;background:#000;">
        <video src="${url}" preload="metadata" style="max-height:240px;width:100%;object-fit:cover;pointer-events:none;"></video>
        <div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,0.35);">
          <span style="width:44px;height:44px;border-radius:50%;background:rgba(0,0,0,0.65);color:#fff;display:flex;align-items:center;justify-content:center;box-shadow:0 4px 14px rgba(0,0,0,0.4);">
            ${svgIcon('play', 20)}
          </span>
        </div>
      </div>
    `;
  }
  if (type === 'audio') {
    return `
      <div class="chat-media-attachment wa-audio-bubble" data-audio-src="${url}">
        <button type="button" class="wa-audio-play-btn js-wa-audio-toggle" aria-label="Reproducir nota de voz">
          ${svgIcon('play', 16)}
        </button>
        <div class="wa-audio-content">
          <div class="wa-audio-track-wrapper js-wa-audio-track">
            <div class="wa-audio-waveform-bars">
              ${[40, 65, 30, 85, 55, 95, 45, 75, 60, 90, 35, 70, 80, 50, 65, 85, 45, 95, 70, 40]
                .map((h) => `<span class="wa-wave-bar" style="height:${h}%;"></span>`)
                .join('')}
            </div>
            <div class="wa-audio-scrubber-track">
              <div class="wa-audio-scrubber-fill js-wa-audio-fill" style="width: 0%;"></div>
            </div>
          </div>
          <div class="wa-audio-meta-row">
            <span class="wa-audio-time-label js-wa-audio-time">0:00</span>
            <div style="display:flex;align-items:center;gap:0.4rem;">
              <button type="button" class="wa-audio-speed-btn js-wa-audio-speed" title="Velocidad de reproducción (1x, 1.5x, 2x)">1x</button>
              <span class="wa-audio-mic-indicator" title="Nota de voz">${svgIcon('mic', 12)}</span>
            </div>
          </div>
        </div>
        <audio class="wa-audio-native-tag" src="${url}" preload="metadata"></audio>
      </div>
    `;
  }
  const extMatch = filename.split('.').pop();
  const ext = extMatch && extMatch.length <= 5 ? extMatch.toUpperCase() : 'DOC';
  const isPdf = ext === 'PDF' || Boolean(m.media_mimetype?.toLowerCase().includes('pdf')) || url.startsWith('data:application/pdf');
  const thumbHtml = isPdf
    ? `<div class="m3-doc-thumb-box is-pdf">
        <iframe src="${url}#toolbar=0&navpanes=0&scrollbar=0&page=1" class="m3-doc-thumb-iframe" tabindex="-1" aria-hidden="true"></iframe>
        <span class="m3-doc-thumb-pill">PDF</span>
      </div>`
    : `<div class="m3-doc-thumb-box">
        <div class="m3-doc-page-mock">
          <div class="m3-doc-page-lines"><span></span><span></span><span></span></div>
          <span class="m3-doc-page-ext">${escapeHtml(ext)}</span>
        </div>
      </div>`;

  return `
    <div class="chat-media-attachment">
      <div class="m3-doc-card m3-doc-card-with-thumb js-open-media-lightbox" data-media-type="document" data-media-url="${url}" data-media-title="${escapeHtml(filename)}">
        ${thumbHtml}
        <div class="m3-doc-footer-row">
          <div class="m3-doc-icon-box">
            ${svgIcon('fileText', 18)}
          </div>
          <div class="m3-doc-info">
            <strong class="m3-doc-title">${escapeHtml(filename)}</strong>
            <span class="m3-doc-meta">
              <span class="m3-doc-ext-badge">${escapeHtml(ext)}</span>
              <span>Toca para ver o descargar</span>
            </span>
          </div>
          <a href="${url}" download="${escapeHtml(filename)}" class="m3-doc-download-btn" title="Descargar documento" onclick="event.stopPropagation();">
            ${svgIcon('download', 16)}
          </a>
        </div>
      </div>
    </div>
  `;
}

function parseReactionsJson(
  raw?: string | Array<{ emoji: string; user_id?: number; user_name?: string }>
): Array<{ emoji: string; user_id?: number; user_name?: string }> {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function renderMessageReactionsHtml(m: OmnichannelMessage): string {
  const list = parseReactionsJson(m.reactions_json);
  if (list.length === 0) return '';
  const counts = new Map<string, { count: number; users: string[] }>();
  list.forEach((r) => {
    if (!r.emoji) return;
    const prev = counts.get(r.emoji) || { count: 0, users: [] };
    prev.count += 1;
    if (r.user_name) prev.users.push(r.user_name);
    counts.set(r.emoji, prev);
  });
  if (counts.size === 0) return '';
  return `
    <div class="m3-reactions-row">
      ${Array.from(counts.entries())
        .map(
          ([emoji, info]) => `
        <button
          type="button"
          class="m3-reaction-chip js-toggle-reaction"
          data-id="${m.id}"
          data-emoji="${escapeHtml(emoji)}"
          title="${escapeHtml(info.users.join(', ') || 'Reacción')}"
        >
          <span>${escapeHtml(emoji)}</span>
          ${info.count > 1 ? `<span class="m3-reaction-count">${info.count}</span>` : ''}
        </button>
      `
        )
        .join('')}
    </div>
  `;
}

function renderLocationCardHtml(text: string): string {
  if (!text) return '';
  let decodedText = text;
  try {
    decodedText = decodeURIComponent(text);
  } catch {}
  const mapsUrlMatch = text.match(/https?:\/\/(?:www\.)?(?:maps\.google\.com|google\.com\/maps|maps\.app\.goo\.gl)\S*/i);
  const coordsMatch = decodedText.match(/(-?\d{1,2}\.\d{4,})\s*,\s*(-?\d{1,3}\.\d{4,})/);
  if (!mapsUrlMatch && !coordsMatch) return '';

  const mapUrl = mapsUrlMatch
    ? mapsUrlMatch[0]
    : `https://www.google.com/maps?q=${coordsMatch![1]},${coordsMatch![2]}`;
  const coordsLabel = coordsMatch
    ? `${coordsMatch[1]}, ${coordsMatch[2]}`
    : 'Ver punto exacto en el mapa';

  return `
    <a href="${escapeHtml(mapUrl)}" target="_blank" rel="noopener noreferrer" class="m3-location-card m3-location-card-v2" onclick="event.stopPropagation();">
      <div class="m3-location-map-banner">
        <div class="m3-map-grid-lines" aria-hidden="true"></div>
        <span class="m3-map-provider-chip">${svgIcon('mapPin', 11)} Google Maps</span>
        <span class="m3-location-pin-circle">${svgIcon('mapPin', 20)}</span>
      </div>
      <div class="m3-location-card-footer">
        <div class="m3-location-info">
          <strong class="m3-location-title">Ubicación compartida</strong>
          <span class="m3-location-coords">${escapeHtml(coordsLabel)}</span>
        </div>
        <span class="m3-location-open-pill">
          <span>Abrir</span>
          ${svgIcon('externalLink', 13)}
        </span>
      </div>
    </a>
  `;
}

// ============================================================================
// VISTA DEL MÓDULO PRINCIPAL: BANDEJA DE MENSAJES OMNICANAL (MATERIAL DESIGN 3)
// ============================================================================
function renderSingleMessageHtml(
  m: OmnichannelMessage,
  isLatest: boolean,
  lastSentMessageId?: number | null
): string {
      // Eventos de sistema en línea y Tarjetas Embebidas de Ticket (estilo CX Hub)
      if (m.system_event_type) {
        let meta: Record<string, any> = {};
        if (m.system_event_meta) {
          if (typeof m.system_event_meta === 'string') {
            try {
              meta = JSON.parse(m.system_event_meta);
            } catch {
              meta = {};
            }
          } else {
            meta = m.system_event_meta;
          }
        }

        if (m.system_event_type === 'bot_cta' && meta.cta_url) {
          return `
            <div class="chat-msg-row outgoing ${isLatest ? 'latest-target' : ''}" data-msg-id="${m.id}">
              <div class="chat-msg-bubble" style="min-width:250px;max-width:360px;">
                <div class="chat-msg-meta">
                  <strong>${escapeHtml(m.sender_name || 'Bot CRM')}</strong>
                  <span style="opacity:0.75;font-size:0.68rem;">Botón CTA</span>
                </div>
                ${meta.header ? `<div style="font-weight:800;font-size:0.84rem;margin-bottom:0.25rem;">${escapeHtml(meta.header)}</div>` : ''}
                <div class="chat-msg-text">${renderFormattedMessageText(m.body || '')}</div>
                ${meta.footer ? `<div style="font-size:0.72rem;opacity:0.75;margin-top:0.25rem;">${escapeHtml(meta.footer)}</div>` : ''}
                <a href="${escapeHtml(meta.cta_url)}" target="_blank" rel="noopener noreferrer"
                   style="margin-top:0.55rem;padding:0.52rem 0.85rem;border-radius:12px;background:rgba(255,255,255,0.18);border:1px solid rgba(255,255,255,0.28);color:inherit;text-decoration:none;font-size:0.82rem;font-weight:700;display:flex;align-items:center;justify-content:center;gap:0.4rem;">
                  ${svgIcon('externalLink', 14)}
                  <span>${escapeHtml(meta.cta_label || 'Abrir enlace')}</span>
                </a>
                <div class="chat-msg-footer" style="margin-top:0.35rem;">
                  <span>${escapeHtml(m.time_label)}</span>
                  ${renderDeliveryChecks(m.delivery_status, m.id)}
                </div>
              </div>
            </div>
          `;
        }

        if (m.system_event_type === 'bot_buttons' && Array.isArray(meta.buttons) && meta.buttons.length > 0) {
          return `
            <div class="chat-msg-row outgoing ${isLatest ? 'latest-target' : ''}" data-msg-id="${m.id}">
              <div class="chat-msg-bubble" style="min-width:250px;max-width:360px;">
                <div class="chat-msg-meta">
                  <strong>${escapeHtml(m.sender_name || 'Bot CRM')}</strong>
                  <span style="opacity:0.75;font-size:0.68rem;">Interactivo</span>
                </div>
                ${meta.header ? `<div style="font-weight:800;font-size:0.84rem;margin-bottom:0.25rem;">${escapeHtml(meta.header)}</div>` : ''}
                <div class="chat-msg-text">${renderFormattedMessageText(m.body || '')}</div>
                ${meta.footer ? `<div style="font-size:0.72rem;opacity:0.75;margin-top:0.25rem;">${escapeHtml(meta.footer)}</div>` : ''}
                <div style="display:flex;flex-direction:column;gap:0.32rem;margin-top:0.5rem;">
                  ${meta.buttons
                    .map(
                      (b: any) =>
                        `<div style="padding:0.42rem 0.7rem;border-radius:11px;background:rgba(255,255,255,0.16);border:1px solid rgba(255,255,255,0.24);text-align:center;font-size:0.8rem;font-weight:700;">${escapeHtml(b.title || '')}</div>`
                    )
                    .join('')}
                </div>
                <div class="chat-msg-footer" style="margin-top:0.35rem;">
                  <span>${escapeHtml(m.time_label)}</span>
                  ${renderDeliveryChecks(m.delivery_status, m.id)}
                </div>
              </div>
            </div>
          `;
        }

        if (m.system_event_type === 'bot_flow') {
          return `
            <div class="chat-msg-row outgoing ${isLatest ? 'latest-target' : ''}" data-msg-id="${m.id}">
              <div class="chat-msg-bubble" style="min-width:250px;max-width:360px;">
                <div class="chat-msg-meta">
                  <strong>${escapeHtml(m.sender_name || 'Bot CRM')}</strong>
                  <span style="opacity:0.75;font-size:0.68rem;">WhatsApp Flow</span>
                </div>
                <div class="chat-msg-text">${renderFormattedMessageText(m.body || '')}</div>
                <div style="margin-top:0.55rem;padding:0.5rem 0.85rem;border-radius:12px;background:rgba(255,255,255,0.18);border:1px solid rgba(255,255,255,0.28);font-size:0.82rem;font-weight:700;display:flex;align-items:center;justify-content:center;gap:0.4rem;">
                  ${svgIcon('gitBranch', 14)}
                  <span>${escapeHtml(meta.flow_cta || 'Abrir formulario')}</span>
                </div>
                <div class="chat-msg-footer" style="margin-top:0.35rem;">
                  <span>${escapeHtml(m.time_label)}</span>
                  ${renderDeliveryChecks(m.delivery_status, m.id)}
                </div>
              </div>
            </div>
          `;
        }

        if (m.system_event_type === 'ticket_created' && meta.ticket_code) {
          const prio = String(meta.priority || 'medium');
          return `
            <div class="cx-embedded-ticket-wrap" data-msg-id="${m.id}">
              <div class="cx-system-event-line">
                <span class="cx-sys-icon is-blue">${svgIcon('ticket', 13)}</span>
                <span><strong>${escapeHtml(m.sender_name || 'Sistema')}</strong> creó el ticket <strong>${escapeHtml(meta.ticket_code)}</strong></span>
                <span class="cx-sys-time">${escapeHtml(m.time_label)}</span>
              </div>
              <div class="cx-embedded-ticket-card">
                <div class="cx-embedded-ticket-head">
                  <div>
                    <span class="cx-ticket-code">${escapeHtml(meta.ticket_code)}</span>
                    <strong>${escapeHtml(meta.subject || m.body)}</strong>
                  </div>
                  <span class="cx-prio-pill is-${escapeHtml(prio)}">${escapeHtml(prio)}</span>
                </div>
                <div class="cx-embedded-ticket-grid">
                  <div><span>Cliente</span><strong>${escapeHtml(meta.customer_name || 'Cliente')}</strong></div>
                  <div><span>Categoría</span><strong>${escapeHtml(meta.category || 'Soporte')}</strong></div>
                  <div><span>Canal</span><strong>${escapeHtml(meta.source_channel || 'whatsapp')}</strong></div>
                </div>
                ${
                  meta.description
                    ? `<div class="cx-embedded-ticket-desc"><span>Descripción</span><p>${escapeHtml(String(meta.description))}</p></div>`
                    : ''
                }
              </div>
            </div>
          `;
        }

        const iconName: IconName =
          m.system_event_type === 'ticket_solved'
            ? 'checkCircle'
            : m.system_event_type === 'deal_updated'
            ? 'kanban'
            : m.system_event_type === 'survey_answered'
            ? 'barChart'
            : 'bot';
        const toneClass =
          m.system_event_type === 'ticket_solved'
            ? 'is-green'
            : m.system_event_type === 'deal_updated'
            ? 'is-purple'
            : 'is-amber';

        return `
          <div class="cx-system-event-line is-standalone" data-msg-id="${m.id}">
            <span class="cx-sys-icon ${toneClass}">${svgIcon(iconName, 13)}</span>
            <span><strong>${escapeHtml(m.sender_name || 'Sistema')}</strong>: ${escapeHtml(m.body)}</span>
            <span class="cx-sys-time">${escapeHtml(m.time_label)}</span>
          </div>
        `;
      }

      const isIncoming = m.sender_type === 'contact';
      const isChatbot = m.sender_type === 'chatbot';
      const isAudio = m.media_type === 'audio';
      const isSticker = m.media_type === 'sticker' || Boolean(m.media_url?.includes('sticker'));
      const isImage = m.media_type === 'image' && !isSticker;
      const isVideo = m.media_type === 'video';
      const isPinned = Boolean(m.is_pinned);

      // Caja de mensaje citado si responde a otro (con salto interactivo y miniatura de imagen)
      const hasQuoted = Boolean(m.reply_to_body || m.reply_to_media_url);
      const isQuotedImage = m.reply_to_media_type === 'image' || Boolean(m.reply_to_media_url);
      const quotedReplyHtml = hasQuoted
        ? `
          <div class="chat-quoted-box js-jump-to-reply" data-target-id="${m.reply_to_id || ''}" title="Clic para ir al mensaje citado">
            <div class="chat-quoted-inner">
              <div class="chat-quoted-sender">${escapeHtml(m.reply_to_sender || 'Mensaje')}</div>
              <div class="chat-quoted-body">
                ${isQuotedImage ? `<span style="display:inline-flex;align-items:center;gap:0.25rem;font-weight:600;">${svgIcon('image', 12)} Foto</span> ` : ''}
                ${escapeHtml(m.reply_to_body || (isQuotedImage ? 'Foto' : ''))}
              </div>
            </div>
            ${
              m.reply_to_media_url && isQuotedImage
                ? `
              <div class="chat-quoted-thumb-box">
                <img src="${m.reply_to_media_url}" class="chat-quoted-thumb" alt="" />
              </div>
            `
                : ''
            }
          </div>
        `
        : '';

      const isHighlight = m.id === lastSentMessageId;
      const highlightClass = isHighlight ? 'chat-msg-highlight-pulse' : '';
      const isForwarded = Boolean(m.is_forwarded);
      const forwardedLabelHtml = isForwarded
        ? `<div class="chat-msg-forwarded-label">${svgIcon('cornerUpRight', 11)} <span>Reenviado</span></div>`
        : '';
      const pinnedLabelHtml = isPinned
        ? `<div class="m3-msg-pinned-badge">${svgIcon('pin', 11)} <span>Fijado</span></div>`
        : '';
      const reactionsHtml = renderMessageReactionsHtml(m);

      const actionsGroupHtml = `
        <div class="chat-msg-actions-group">
          <div class="m3-react-picker-wrapper">
            <button
              type="button"
              class="chat-msg-action-btn js-open-react-picker"
              data-id="${m.id}"
              title="Reaccionar"
            >
              ${svgIcon('smile', 13)}
            </button>
            <div class="m3-react-popover" data-react-menu="${m.id}">
              ${['👍', '❤️', '😂', '😮', '🙏']
                .map(
                  (em) =>
                    `<button type="button" class="m3-react-opt js-toggle-reaction" data-id="${m.id}" data-emoji="${em}">${em}</button>`
                )
                .join('')}
            </div>
          </div>
          <button
            type="button"
            class="chat-msg-action-btn ${isPinned ? 'is-pinned' : ''} js-pin-msg"
            data-id="${m.id}"
            title="${isPinned ? 'Desfijar mensaje' : 'Fijar mensaje'}"
          >
            ${svgIcon('pin', 13)}
          </button>
          <button
            type="button"
            class="chat-msg-action-btn js-reply-msg"
            data-id="${m.id}"
            data-sender="${escapeHtml(m.sender_name)}"
            data-body="${escapeHtml(m.body || (m.media_type === 'image' ? 'Foto' : m.media_type ? `[${m.media_type}]` : ''))}"
            data-media-type="${m.media_type || 'none'}"
            data-media-url="${m.media_url || ''}"
            title="Responder"
          >
            ${svgIcon('cornerUpLeft', 13)}
          </button>
          <button
            type="button"
            class="chat-msg-action-btn js-forward-msg"
            data-id="${m.id}"
            data-sender="${escapeHtml(m.sender_name)}"
            data-body="${escapeHtml(m.body || '')}"
            data-media-type="${m.media_type || 'none'}"
            data-media-url="${m.media_url || ''}"
            data-media-filename="${escapeHtml(m.media_filename || '')}"
            title="Reenviar mensaje"
          >
            ${svgIcon('cornerUpRight', 13)}
          </button>
        </div>
      `;

      if (isAudio) {
        const audioUrl = m.media_url || '';
      return `
          <div class="chat-msg-row ${isIncoming ? 'incoming' : 'outgoing'} chat-audio-msg-row ${highlightClass}" data-id="${m.id}" data-sender="${escapeHtml(m.sender_name)}" data-body="[Nota de voz]" data-media-type="audio" data-media-url="${audioUrl}" data-is-incoming="${isIncoming}" data-is-deleted="${Boolean(m.is_deleted)}" data-is-edited="${Boolean(m.is_edited)}">
            <div class="chat-swipe-indicator-reply">${svgIcon('cornerUpLeft', 16)}</div>
            <div class="wa-standalone-audio-card wa-audio-bubble ${isLatest ? 'latest-target' : ''} ${isIncoming ? 'incoming' : 'outgoing'}" data-audio-src="${audioUrl}">
              ${forwardedLabelHtml}
              ${quotedReplyHtml}
              <div class="wa-standalone-audio-main">
                <button type="button" class="wa-audio-play-btn js-wa-audio-toggle" aria-label="Reproducir nota de voz">
                  ${svgIcon('play', 16)}
                </button>
                <div class="wa-audio-content">
                  <div class="wa-audio-track-wrapper js-wa-audio-track">
                    <div class="wa-audio-waveform-bars">
                      ${[40, 65, 30, 85, 55, 95, 45, 75, 60, 90, 35, 70, 80, 50, 65, 85, 45, 95, 70, 40]
                        .map((h) => `<span class="wa-wave-bar" style="height:${h}%;"></span>`)
                        .join('')}
                    </div>
                    <div class="wa-audio-scrubber-track">
                      <div class="wa-audio-scrubber-fill js-wa-audio-fill" style="width: 0%;"></div>
                    </div>
                  </div>
                  <div class="wa-audio-meta-row">
                    <span class="wa-audio-time-label js-wa-audio-time">0:00</span>
                    <div class="wa-audio-sub-meta">
                      <button type="button" class="wa-audio-speed-btn js-wa-audio-speed" title="Velocidad (1x, 1.5x, 2x)">1x</button>
                      <span class="wa-audio-mic-indicator" title="Nota de voz">${svgIcon('mic', 12)}</span>
                      <span class="wa-audio-time-stamp">${m.time_label}</span>
                      ${m.is_edited ? '<span class="chat-msg-edited-badge">editado</span>' : ''}
                      ${!isIncoming ? renderDeliveryChecks(m.delivery_status, m.id) : ''}
                    </div>
                  </div>
                </div>
              </div>
              ${actionsGroupHtml}
            </div>
          </div>
        `;
      }

      if (isSticker) {
        const stickerUrl = m.media_url || '';
      return `
          <div class="chat-msg-row ${isIncoming ? 'incoming' : 'outgoing'} chat-sticker-msg-row ${highlightClass}" data-id="${m.id}" data-sender="${escapeHtml(m.sender_name)}" data-body="[Sticker]" data-media-type="sticker" data-media-url="${stickerUrl}" data-is-incoming="${isIncoming}" data-is-deleted="${Boolean(m.is_deleted)}" data-is-edited="${Boolean(m.is_edited)}">
            <div class="chat-swipe-indicator-reply">${svgIcon('cornerUpLeft', 16)}</div>
            <div class="wa-standalone-sticker-card ${isLatest ? 'latest-target' : ''} ${isIncoming ? 'incoming' : 'outgoing'}">
              ${forwardedLabelHtml}
              ${quotedReplyHtml}
              <div class="wa-sticker-media-wrapper js-open-media-lightbox" data-media-type="image" data-media-url="${stickerUrl}" data-media-title="Sticker de ${escapeHtml(m.sender_name)}">
                <img src="${stickerUrl}" class="wa-sticker-img" alt="Sticker" loading="lazy" />
              </div>
              <div class="wa-sticker-meta-row">
                <span class="wa-sticker-time-badge">
                  <span>${m.time_label}</span>
                  ${m.is_edited ? '<span class="chat-msg-edited-badge">editado</span>' : ''}
                  ${!isIncoming ? renderDeliveryChecks(m.delivery_status, m.id) : ''}
                </span>
              </div>
              ${actionsGroupHtml}
            </div>
          </div>
        `;
      }

      if (isImage) {
        const imageUrl = m.media_url || '';
        const caption =
          m.body &&
          !m.body.startsWith('[Foto') &&
          m.body !== '[Foto enviada]' &&
          m.body !== 'null'
            ? m.body
            : '';
      return `
          <div class="chat-msg-row ${isIncoming ? 'incoming' : 'outgoing'} chat-image-msg-row ${highlightClass}" data-id="${m.id}" data-sender="${escapeHtml(m.sender_name)}" data-body="${escapeHtml(caption || 'Foto')}" data-media-type="image" data-media-url="${imageUrl}" data-is-incoming="${isIncoming}" data-is-deleted="${Boolean(m.is_deleted)}" data-is-edited="${Boolean(m.is_edited)}">
            <div class="chat-swipe-indicator-reply">${svgIcon('cornerUpLeft', 16)}</div>
            <div class="wa-standalone-image-card ${isLatest ? 'latest-target' : ''} ${isIncoming ? 'incoming' : 'outgoing'}">
              ${pinnedLabelHtml}
              ${forwardedLabelHtml}
              ${quotedReplyHtml}
              <div class="wa-image-media-wrapper js-open-media-lightbox" data-media-type="image" data-media-url="${imageUrl}" data-media-title="${escapeHtml(m.media_filename || 'Foto de WhatsApp')}">
                <img src="${imageUrl}" alt="${escapeHtml(m.media_filename || 'Foto')}" class="wa-standalone-image-el" loading="lazy" />
                <div class="wa-image-gradient-overlay">
                  <span class="wa-image-time-stamp">${m.time_label}</span>
                  ${m.is_edited ? '<span class="chat-msg-edited-badge">editado</span>' : ''}
                  ${!isIncoming ? renderDeliveryChecks(m.delivery_status, m.id) : ''}
                </div>
              </div>
              ${caption ? `<div class="wa-image-caption-text">${renderFormattedMessageText(caption)}</div>` : ''}
              ${caption ? renderLocationCardHtml(caption) : ''}
              ${caption ? renderLinkPreviewCardsHtml(caption) : ''}
              ${reactionsHtml}
              ${actionsGroupHtml}
            </div>
          </div>
        `;
      }

      if (isVideo) {
        const videoUrl = m.media_url || '';
        const caption =
          m.body &&
          !m.body.startsWith('[Video') &&
          m.body !== '[Video enviado]' &&
          m.body !== 'null'
            ? m.body
            : '';
      return `
          <div class="chat-msg-row ${isIncoming ? 'incoming' : 'outgoing'} chat-video-msg-row ${highlightClass}" data-id="${m.id}" data-sender="${escapeHtml(m.sender_name)}" data-body="${escapeHtml(caption || 'Video')}" data-media-type="video" data-media-url="${videoUrl}" data-is-incoming="${isIncoming}" data-is-deleted="${Boolean(m.is_deleted)}" data-is-edited="${Boolean(m.is_edited)}">
            <div class="chat-swipe-indicator-reply">${svgIcon('cornerUpLeft', 16)}</div>
            <div class="wa-standalone-video-card ${isLatest ? 'latest-target' : ''} ${isIncoming ? 'incoming' : 'outgoing'}">
              ${pinnedLabelHtml}
              ${forwardedLabelHtml}
              ${quotedReplyHtml}
              <div class="wa-video-media-wrapper js-open-media-lightbox" data-media-type="video" data-media-url="${videoUrl}" data-media-title="${escapeHtml(m.media_filename || 'Video de WhatsApp')}">
                <video src="${videoUrl}" preload="metadata" playsinline class="wa-standalone-video-el" style="max-height:260px;width:100%;object-fit:cover;border-radius:14px;background:#000;display:block;"></video>
                <div class="wa-video-play-overlay">
                  <span class="wa-video-center-btn" title="Reproducir en Visor Moderno">
                    ${svgIcon('play', 26)}
                  </span>
                </div>
                <div class="wa-video-gradient-overlay">
                  <span class="wa-video-time-stamp">${m.time_label}</span>
                  ${m.is_edited ? '<span class="chat-msg-edited-badge">editado</span>' : ''}
                  ${!isIncoming ? renderDeliveryChecks(m.delivery_status, m.id) : ''}
                </div>
              </div>
              ${caption ? `<div class="wa-video-caption-text">${renderFormattedMessageText(caption)}</div>` : ''}
              ${caption ? renderLocationCardHtml(caption) : ''}
              ${caption ? renderLinkPreviewCardsHtml(caption) : ''}
              ${reactionsHtml}
              ${actionsGroupHtml}
            </div>
          </div>
        `;
      }

      // Mensaje estándar (no audio, no imagen standalone, no video standalone)
      const isDocPlaceholder =
        m.media_type === 'document' &&
        Boolean(m.body) &&
        (/^\[Documento(?::\s*.*)?\]$/i.test(m.body.trim()) || m.body.trim() === m.media_filename);
      const cleanBody =
        m.body && m.body !== '[Audio enviado]' && !isDocPlaceholder ? m.body : '';
      const locationCardHtml = cleanBody ? renderLocationCardHtml(cleanBody) : '';
      const displayBody = locationCardHtml
        ? cleanBody
            .replace(/https?:\/\/(?:www\.)?(?:maps\.google\.com|google\.com\/maps|maps\.app\.goo\.gl)\S*/gi, '')
            .trim()
        : cleanBody;
      const previewCardsHtml = cleanBody && !locationCardHtml ? renderLinkPreviewCardsHtml(cleanBody) : '';

      // Card independiente para Documento (sin burbuja envolvente)
      if (m.media_type === 'document' && m.media_url && !m.is_deleted) {
        return `
          <div class="chat-msg-row ${isIncoming ? 'incoming' : 'outgoing'} ${highlightClass}" data-id="${m.id}" data-sender="${escapeHtml(m.sender_name)}" data-body="${escapeHtml(m.media_filename || 'Documento')}" data-media-type="document" data-media-url="${m.media_url}" data-is-incoming="${isIncoming}" data-is-deleted="false" data-is-edited="${Boolean(m.is_edited)}">
            <div class="chat-swipe-indicator-reply">${svgIcon('cornerUpLeft', 16)}</div>
            <div class="m3-standalone-card-shell ${isLatest ? 'latest-target' : ''} ${isIncoming ? 'incoming' : 'outgoing'}">
              ${pinnedLabelHtml}
              ${forwardedLabelHtml}
              ${quotedReplyHtml}
              ${renderMessageMediaHtml(m)}
              ${displayBody ? `<div class="m3-standalone-caption">${renderFormattedMessageText(displayBody)}</div>` : ''}
              ${reactionsHtml}
              <div class="m3-standalone-footer-row">
                <span class="chat-msg-time">${m.time_label}</span>
                ${m.is_edited ? '<span class="chat-msg-edited-badge">editado</span>' : ''}
                ${!isIncoming ? renderDeliveryChecks(m.delivery_status, m.id) : ''}
              </div>
              ${actionsGroupHtml}
            </div>
          </div>
        `;
      }

      // Card independiente para Ubicación (sin burbuja envolvente)
      if (locationCardHtml && !m.is_deleted && (!m.media_type || m.media_type === 'none')) {
        return `
          <div class="chat-msg-row ${isIncoming ? 'incoming' : 'outgoing'} ${highlightClass}" data-id="${m.id}" data-sender="${escapeHtml(m.sender_name)}" data-body="${escapeHtml(displayBody || 'Ubicación')}" data-media-type="none" data-media-url="" data-is-incoming="${isIncoming}" data-is-deleted="false" data-is-edited="${Boolean(m.is_edited)}">
            <div class="chat-swipe-indicator-reply">${svgIcon('cornerUpLeft', 16)}</div>
            <div class="m3-standalone-card-shell ${isLatest ? 'latest-target' : ''} ${isIncoming ? 'incoming' : 'outgoing'}">
              ${pinnedLabelHtml}
              ${forwardedLabelHtml}
              ${quotedReplyHtml}
              ${locationCardHtml}
              ${displayBody ? `<div class="m3-standalone-caption">${renderFormattedMessageText(displayBody)}</div>` : ''}
              ${reactionsHtml}
              <div class="m3-standalone-footer-row">
                <span class="chat-msg-time">${m.time_label}</span>
                ${m.is_edited ? '<span class="chat-msg-edited-badge">editado</span>' : ''}
                ${!isIncoming ? renderDeliveryChecks(m.delivery_status, m.id) : ''}
              </div>
              ${actionsGroupHtml}
            </div>
          </div>
        `;
      }

      // Card independiente para Enlace (sin burbuja envolvente y sin mostrar la URL cruda)
      if (previewCardsHtml && !m.is_deleted && (!m.media_type || m.media_type === 'none')) {
        const linkCaption = cleanBody
          .replace(/https?:\/\/\S+/gi, '')
          .replace(/\(\s*\)/g, '')
          .trim();
        return `
          <div class="chat-msg-row ${isIncoming ? 'incoming' : 'outgoing'} ${highlightClass}" data-id="${m.id}" data-sender="${escapeHtml(m.sender_name)}" data-body="${escapeHtml(linkCaption || 'Enlace')}" data-media-type="none" data-media-url="" data-is-incoming="${isIncoming}" data-is-deleted="false" data-is-edited="${Boolean(m.is_edited)}">
            <div class="chat-swipe-indicator-reply">${svgIcon('cornerUpLeft', 16)}</div>
            <div class="m3-standalone-card-shell m3-standalone-link-shell ${isLatest ? 'latest-target' : ''} ${isIncoming ? 'incoming' : 'outgoing'}">
              ${pinnedLabelHtml}
              ${forwardedLabelHtml}
              ${quotedReplyHtml}
              ${linkCaption ? `<div class="m3-standalone-link-caption">${renderFormattedMessageText(linkCaption)}</div>` : ''}
              ${previewCardsHtml}
              ${reactionsHtml}
              <div class="m3-standalone-footer-row">
                <span class="chat-msg-time">${m.time_label}</span>
                ${m.is_edited ? '<span class="chat-msg-edited-badge">editado</span>' : ''}
                ${!isIncoming ? renderDeliveryChecks(m.delivery_status, m.id) : ''}
              </div>
              ${actionsGroupHtml}
            </div>
          </div>
        `;
      }

      return `
        <div class="chat-msg-row ${isIncoming ? 'incoming' : 'outgoing'} ${isChatbot ? 'is-chatbot' : ''} ${highlightClass}" data-id="${m.id}" data-sender="${escapeHtml(m.sender_name)}" data-body="${escapeHtml(cleanBody)}" data-media-type="${m.media_type || 'none'}" data-media-url="${m.media_url || ''}" data-is-incoming="${isIncoming}" data-is-deleted="${Boolean(m.is_deleted)}" data-is-edited="${Boolean(m.is_edited)}">
          <div class="chat-swipe-indicator-reply">${svgIcon('cornerUpLeft', 16)}</div>
          <div class="chat-msg-bubble ${isLatest ? 'latest-target' : ''}">
            ${pinnedLabelHtml}
            ${forwardedLabelHtml}
            <div class="m3-msg-header-row">
              <strong class="m3-msg-sender-name">
                ${isChatbot ? svgIcon('bot', 12) : m.sender_type === 'broadcast' ? svgIcon('megaphone', 12) : ''}
                <span>${m.sender_name}</span>
              </strong>
              <span class="m3-msg-via-label">${deliveryBadgeLabel(m.delivery_via)}</span>
            </div>
            ${quotedReplyHtml}
            ${renderMessageMediaHtml(m)}
            ${m.is_deleted ? `<div style="font-style:italic;opacity:0.72;display:flex;align-items:center;gap:0.35rem;">${svgIcon('xCircle', 13)} <span>Este mensaje fue eliminado</span></div>` : (displayBody ? `<div style="white-space:pre-wrap;word-break:break-word;">${renderFormattedMessageText(displayBody)}</div>` : '')}
            ${!m.is_deleted ? locationCardHtml : ''}
            ${!m.is_deleted ? previewCardsHtml : ''}
            ${reactionsHtml}
            <div class="chat-msg-footer-row">
              <span class="chat-msg-time">${m.time_label}</span>
              ${m.is_edited ? '<span class="chat-msg-edited-badge">editado</span>' : ''}
              ${!isIncoming ? renderDeliveryChecks(m.delivery_status, m.id) : ''}
            </div>
            ${actionsGroupHtml}
          </div>
        </div>
      `;

}

export function renderOmnichannelInboxModuleHtml(
  sub: OmnichannelSubState,
  currencyCode: string,
  canCreate: boolean,
  currentUserId?: number
): string {
  const conn = sub.connections || ({} as any);
  const archivedCount = sub.conversations.filter((c) => Boolean(c.is_archived)).length;
  const filteredConvs = sub.conversations.filter((c) => {
    if (sub.tagFilter === '__archived__') {
      if (!c.is_archived) return false;
    } else if (c.is_archived) {
      return false;
    }
    if (sub.channelFilter !== 'all' && c.channel !== sub.channelFilter) return false;
    if (sub.tagFilter && sub.tagFilter !== '__archived__') {
      const convTags = parseTagsJson(c.tags_json);
      const legacyMatch = c.tag && c.tag.toLowerCase() === sub.tagFilter.toLowerCase();
      if (!convTags.some((t) => t.toLowerCase() === sub.tagFilter.toLowerCase()) && !legacyMatch) {
        return false;
      }
    }
    if (sub.searchQuery.trim()) {
      const q = sub.searchQuery.toLowerCase();
      const convTags = parseTagsJson(c.tags_json).join(' ').toLowerCase();
      return (
        c.contact_name.toLowerCase().includes(q) ||
        c.contact_handle.toLowerCase().includes(q) ||
        c.last_message_text.toLowerCase().includes(q) ||
        convTags.includes(q)
      );
    }
    return true;
  });

  const activeConv =
    sub.selectedConversationId !== null
      ? filteredConvs.find((c) => c.id === sub.selectedConversationId) || null
      : null;

  const activeMessages = activeConv
    ? sub.messages.filter((m) => m.conversation_id === activeConv.id)
    : [];

  const activeNotes = activeConv
    ? sub.notes.filter((n) => n.conversation_id === activeConv.id)
    : [];

  const activeConvTags = activeConv ? parseTagsJson(activeConv.tags_json) : [];
  const assignedUser = activeConv?.assigned_user_id
    ? sub.users.find((u) => u.id === activeConv.assigned_user_id) || null
    : null;
  const isLockedByOtherAgent = Boolean(
    activeConv &&
      activeConv.assigned_user_id &&
      currentUserId &&
      Number(activeConv.assigned_user_id) !== Number(currentUserId)
  );

  const totalUnreadCount = sub.conversations.reduce((acc, c) => acc + (c.unread_count || 0), 0);

  const convListHtml = filteredConvs
    .map((c) => {
      const isSelected = activeConv?.id === c.id;
      const initials = c.contact_name
        .split(/\s+/)
        .slice(0, 2)
        .map((w) => w[0]?.toUpperCase() || '')
        .join('');

      const itemTags = parseTagsJson(c.tags_json);
      const visibleTags = itemTags.slice(0, 2);
      const extraTagsCount = Math.max(0, itemTags.length - 2);
      const assignedAgent = c.assigned_user_id
        ? sub.users.find((u) => u.id === c.assigned_user_id)
        : null;

      return `
        <button type="button" class="conv-item ${isSelected ? 'active' : ''} js-select-conv" data-conv-id="${c.id}">
          <div class="conv-avatar" style="background:${c.avatar_color};">
            ${
              c.avatar_url
                ? `<img src="${escapeHtml(c.avatar_url)}" alt="${escapeHtml(c.contact_name)}" class="conv-avatar-img" />`
                : `<span>${initials || 'WA'}</span>`
            }
            <span class="conv-channel-badge ch-${c.channel}" title="${channelLabel(c.channel)}">
              ${svgIcon(channelIconName(c.channel), 10)}
            </span>
          </div>
          <div class="conv-item-body">
            <div class="conv-item-top">
              <strong class="conv-item-name">${escapeHtml(c.contact_name)}</strong>
              <span class="conv-item-time">${escapeHtml(c.last_message_time || '')}</span>
            </div>
            <div class="conv-item-middle">
              <p class="conv-item-preview">${escapeHtml(c.last_message_text || c.contact_handle || '')}</p>
              ${
                c.unread_count > 0
                  ? `<span class="conv-unread-dot" title="${c.unread_count} sin leer">${c.unread_count > 1 ? c.unread_count : ''}</span>`
                  : ''
              }
            </div>
            ${
              visibleTags.length > 0 || assignedAgent || c.is_closed
                ? `<div class="conv-item-meta">
                    <div class="conv-tags-inline">
                      ${c.is_closed ? `<span class="m3-conv-closed-chip">Cerrado</span>` : ''}
                      ${visibleTags.map((t) => renderMinimalTagPill(t, sub.tags)).join('')}
                      ${
                        extraTagsCount > 0
                          ? `<span class="tag-pill-minimal" style="--tag-color:var(--text-muted);">+${extraTagsCount}</span>`
                          : ''
                      }
                      ${
                        assignedAgent
                          ? `<span class="conv-agent-chip" title="Asignado a ${escapeHtml(assignedAgent.full_name)}">${escapeHtml(assignedAgent.full_name.split(' ')[0])}</span>`
                          : ''
                      }
                    </div>
                  </div>`
                : ''
            }
          </div>
        </button>
      `;
    })
    .join('');

  const messagesHtml = activeMessages
    .map((m, idx) => renderSingleMessageHtml(m, idx === activeMessages.length - 1, sub.lastSentMessageId))
    .join('');

  const showNotifBanner =
    typeof Notification !== 'undefined' &&
    Notification.permission === 'default' &&
    !sessionStorage.getItem('nexus_dismiss_notif_banner');

  return `
    <div class="inbox-workspace-100vh">
      ${
        showNotifBanner
          ? `
        <div class="inbox-notification-permission-banner" id="inbox-notification-banner">
          <div style="display:flex;align-items:center;gap:0.6rem;">
            <span class="inbox-notif-bell-icon">${svgIcon('bell', 16)}</span>
            <div style="font-size:0.8rem;line-height:1.3;">
              <strong>Activa las notificaciones en tiempo real</strong>
              <span style="opacity:0.85;display:block;">Recibe alertas sonoras y emergentes en tu navegador o celular APK cuando lleguen nuevos mensajes.</span>
            </div>
          </div>
          <div style="display:flex;align-items:center;gap:0.4rem;">
            <button type="button" class="btn btn-primary btn-sm" id="btn-request-notif-permission">Activar</button>
            <button type="button" class="btn btn-secondary btn-sm" id="btn-dismiss-notif-banner" title="Ocultar">${svgIcon('close', 13)}</button>
          </div>
        </div>
      `
          : ''
      }

      ${renderWaSyncBanner(sub.waSync)}

      <!-- Contenedor de tarjetas flotantes estilo moderno -->
      <div class="omnichannel-shell">
        <!-- Columna Izquierda: Lista de Conversaciones (Tarjeta redondeada independiente) -->
        <aside class="inbox-sidebar">
          <div class="inbox-card-header">
            <h2 class="inbox-card-title">Mensajes</h2>
            <div class="inbox-card-actions">
              <button
                type="button"
                class="inbox-icon-btn js-opt-sync-all"
                title="${totalUnreadCount > 0 ? `${totalUnreadCount} mensajes sin leer • Sincronizar` : 'Sincronizar todas las redes'}"
                aria-label="Sincronizar mensajes"
              >
                ${svgIcon('refresh', 16)}
                ${totalUnreadCount > 0 ? `<span class="inbox-icon-badge">${totalUnreadCount > 99 ? '99+' : totalUnreadCount}</span>` : ''}
              </button>
              <div class="inbox-pc-dropdown-wrapper">
                <button
                  type="button"
                  class="inbox-icon-btn"
                  id="btn-inbox-pc-menu"
                  title="Opciones de bandeja"
                  aria-label="Opciones de bandeja"
                >
                  ${svgIcon('sliders', 16)}
                </button>
                <div class="inbox-pc-dropdown-menu m3-dropdown-menu" id="inbox-pc-dropdown-menu" style="display:none;">
                  <button type="button" class="inbox-dropdown-item js-opt-new-contact">
                    <span class="m3-dropdown-icon-pill">${svgIcon('plus', 14)}</span>
                    <span>Añadir contacto / Iniciar chat</span>
                  </button>
                  <button type="button" class="inbox-dropdown-item js-opt-sync-all">
                    <span class="m3-dropdown-icon-pill">${svgIcon('refresh', 14)}</span>
                    <span>Sincronizar Todas las Redes</span>
                  </button>
                  <button type="button" class="inbox-dropdown-item js-opt-sync-wa">
                    <span class="m3-dropdown-icon-pill is-wa">${filledBrandIcon('whatsapp', 14)}</span>
                    <span>Sincronizar WhatsApp</span>
                  </button>
                  <button type="button" class="inbox-dropdown-item js-opt-sync-ig">
                    <span class="m3-dropdown-icon-pill is-ig">${filledBrandIcon('instagram', 14)}</span>
                    <span>Sincronizar Instagram Direct</span>
                  </button>
                  <button type="button" class="inbox-dropdown-item js-opt-sync-fb">
                    <span class="m3-dropdown-icon-pill is-fb">${filledBrandIcon('facebook', 14)}</span>
                    <span>Sincronizar Facebook</span>
                  </button>
                  <button type="button" class="inbox-dropdown-item js-opt-quick-replies">
                    <span class="m3-dropdown-icon-pill">${svgIcon('zap', 14)}</span>
                    <span>Respuestas Rápidas (/)</span>
                  </button>
                  <button type="button" class="inbox-dropdown-item js-opt-tags">
                    <span class="m3-dropdown-icon-pill">${svgIcon('tag', 14)}</span>
                    <span>Etiquetas</span>
                  </button>
                  <div class="inbox-dropdown-divider"></div>
                  <button type="button" class="inbox-dropdown-item js-opt-broadcast" style="color:var(--widget-accent);">
                    <span class="m3-dropdown-icon-pill is-accent">${svgIcon('megaphone', 14)}</span>
                    <strong>Mensaje Masivo</strong>
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div class="inbox-filter-bar">
            <div class="inbox-search-wrapper">
              <span class="inbox-search-icon">${svgIcon('search', 14)}</span>
              <input
                type="search"
                id="inbox-search-input"
                class="inbox-search-input"
                placeholder="Buscar contacto, número o etiqueta..."
                value="${escapeHtml(sub.searchQuery)}"
              />
            </div>
            <div class="channel-pills-row" role="tablist" aria-label="Filtrar por canal de mensajería">
              ${(
                [
                  { id: 'all', label: 'Todos los canales' },
                  { id: 'whatsapp', label: 'WhatsApp' },
                  { id: 'facebook', label: 'Facebook Messenger' },
                  { id: 'instagram', label: 'Instagram DM' },
                  { id: 'tiktok', label: 'TikTok Direct' },
                ] as const
              )
                .map(
                  (tab) => `
                  <button
                    type="button"
                    class="channel-filter-pill ${sub.channelFilter === tab.id ? 'active' : ''} js-filter-channel"
                    data-channel="${tab.id}"
                    title="${tab.label}"
                    aria-label="${tab.label}"
                  >
                    ${filledBrandIcon(tab.id, 16)}
                  </button>
                `
                )
                .join('')}
            </div>

            <!-- Filtro rápido por Etiquetas Material Design 3 -->
            <div class="inbox-tags-scroller m3-inbox-tags-bar">
              <button
                type="button"
                class="m3-inbox-filter-chip ${!sub.tagFilter ? 'active' : ''} js-filter-tag"
                data-tag=""
              >
                <span>Todas (${sub.conversations.length - archivedCount})</span>
              </button>
              ${
                archivedCount > 0
                  ? `<button
                      type="button"
                      class="m3-inbox-filter-chip ${sub.tagFilter === '__archived__' ? 'active' : ''} js-filter-tag"
                      data-tag="__archived__"
                    >
                      <span>Archivados (${archivedCount})</span>
                    </button>`
                  : ''
              }
              ${sub.tags
                .map((t) => {
                  const isAct = sub.tagFilter.toLowerCase() === t.name.toLowerCase();
                  return `
                    <button
                      type="button"
                      class="m3-inbox-filter-chip ${isAct ? 'active' : ''} js-filter-tag"
                      data-tag="${escapeHtml(t.name)}"
                      style="--chip-color:${t.color || 'var(--widget-accent)'};"
                    >
                      <span class="m3-chip-dot"></span>
                      <span>${escapeHtml(t.name)}</span>
                    </button>
                  `;
                })
                .join('')}
            </div>
          </div>

          <div class="inbox-conversations-list" id="inbox-conversations-list">
            ${
              filteredConvs.length > 0
                ? `<div class="inbox-list-section-label">Todos los mensajes</div>`
                : ''
            }
            ${
              convListHtml ||
              (() => {
                if (sub.channelFilter === 'facebook') {
                  if (!conn.fb_connected) {
      return `
                      <div class="inbox-empty-channel-box">
                        <span class="empty-icon-circle fb">${svgIcon('facebook', 30)}</span>
                        <strong>Facebook no conectado</strong>
                        <p>Para recibir y responder mensajes de tu Fan Page comercial, conéctala en la pestaña de Conexiones.</p>
                        <button type="button" class="btn btn-primary btn-sm js-goto-connections" style="margin-top:0.35rem;">
                          ${svgIcon('settings', 14)} <span>Configurar Facebook</span>
                        </button>
                      </div>
                    `;
                  }
      return `
                    <div class="inbox-empty-channel-box">
                      <span class="empty-icon-circle fb">${svgIcon('facebook', 30)}</span>
                      <strong>Sin chats descargados</strong>
                      <p>Página "${conn.fb_page_name || 'Facebook'}" vinculada. Haz clic en sincronizar para descargar las conversaciones activas.</p>
                      <button type="button" class="btn btn-primary btn-sm js-opt-sync-fb" style="margin-top:0.35rem;">
                        ${svgIcon('refresh', 14)} <span>Sincronizar Facebook</span>
                      </button>
                    </div>
                  `;
                }

                if (sub.channelFilter === 'instagram') {
      return `
                    <div class="inbox-empty-channel-box">
                      <span class="empty-icon-circle ig">${svgIcon('instagram', 30)}</span>
                      <strong>${conn.ig_connected ? 'Sin mensajes de Instagram' : 'Instagram sin activar'}</strong>
                      <p>${conn.ig_connected ? 'No hay mensajes directos nuevos registrados aún.' : 'Conecta tu cuenta profesional de Instagram en Configuración para atender DMs e historias.'}</p>
                      ${
                        !conn.ig_connected
                          ? `<button type="button" class="btn btn-primary btn-sm js-goto-connections" style="margin-top:0.35rem;">
                              ${svgIcon('settings', 14)} <span>Configurar Instagram</span>
                            </button>`
                          : `<button type="button" class="btn btn-primary btn-sm js-opt-sync-ig" style="margin-top:0.35rem;">
                              ${svgIcon('refresh', 14)} <span>Sincronizar Instagram</span>
                            </button>`
                      }
                    </div>
                  `;
                }

                if (sub.channelFilter === 'tiktok') {
      return `
                    <div class="inbox-empty-channel-box">
                      <span class="empty-icon-circle tt">${svgIcon('tiktok', 30)}</span>
                      <strong>${conn.tt_connected ? 'Sin mensajes de TikTok' : 'TikTok Business sin activar'}</strong>
                      <p>${conn.tt_connected ? 'No hay mensajes o leads nuevos registrados aún.' : 'Conecta tu perfil comercial de TikTok en Configuración para atender mensajes y leads.'}</p>
                      ${
                        !conn.tt_connected
                          ? `<button type="button" class="btn btn-primary btn-sm js-goto-connections" style="margin-top:0.35rem;">
                              ${svgIcon('settings', 14)} <span>Configurar TikTok</span>
                            </button>`
                          : ''
                      }
                    </div>
                  `;
                }

                if (sub.channelFilter === 'whatsapp') {
                  const isOctuviaLinked =
                    conn.wa_active_mode === 'api' && Boolean(conn.octuvia_api_key && conn.octuvia_api_key.trim());
                  const isWaLinked = conn.wa_qr_status === 'connected' || isOctuviaLinked;
                  if (!isWaLinked) {
      return `
                      <div class="inbox-empty-channel-box">
                        <span class="empty-icon-circle wa">${svgIcon('whatsapp', 30)}</span>
                        <strong>WhatsApp no vinculado</strong>
                        <p>Escanea el código QR o configura Octuvia API en Conexiones para vincular tu WhatsApp.</p>
                        <button type="button" class="btn btn-primary btn-sm js-goto-connections" style="margin-top:0.35rem;">
                          ${svgIcon('settings', 14)} <span>Vincular WhatsApp</span>
                        </button>
                      </div>
                    `;
                  }
      return `
                    <div class="inbox-empty-channel-box">
                      <span class="empty-icon-circle wa">${svgIcon('whatsapp', 30)}</span>
                      <strong>${isOctuviaLinked ? 'Octuvia API Vinculado y Activo' : 'WhatsApp Vinculado y Activo'}</strong>
                      <p>${
                        isOctuviaLinked
                          ? `Cuenta conectada: ${conn.octuvia_account_id || 'Octuvia API'}. Los mensajes que lleguen al webhook o chats que inicies aparecerán aquí en vivo.`
                          : `Número vinculado: ${conn.wa_qr_phone || 'WhatsApp'}. Los mensajes entrantes o salientes se mostrarán aquí en vivo.`
                      }</p>
                      <div style="display:flex;gap:0.4rem;flex-wrap:wrap;justify-content:center;margin-top:0.35rem;">
                        <button type="button" class="btn btn-secondary btn-sm js-opt-sync-wa">
                          ${svgIcon('refresh', 14)} <span>Sincronizar</span>
                        </button>
                        <button type="button" class="btn btn-primary btn-sm js-opt-new-contact">
                          ${svgIcon('plus', 14)} <span>Iniciar Chat</span>
                        </button>
                      </div>
                    </div>
                  `;
                }

      return `
                  <div style="padding:3rem 1.25rem;text-align:center;color:var(--text-muted);font-size:0.84rem;display:flex;flex-direction:column;align-items:center;gap:0.6rem;">
                    <span style="opacity:0.5;">${svgIcon('messageSquare', 32)}</span>
                    <strong style="color:var(--text-primary);font-size:0.9rem;">Bandeja vacía</strong>
                    <span style="line-height:1.4;max-width:220px;">No hay conversaciones activas en este filtro.</span>
                  </div>
                `;
              })()
            }
          </div>
        </aside>

        <!-- Columna Derecha: Hilo de Mensajes, Compositor con Comandos / y Panel Lateral de Notas y Etiquetas -->
        <section class="chat-pane">
          ${
            activeConv
              ? `
            <div class="chat-contact-bar">
              <div class="chat-header-left-group">
                <button type="button" class="chat-mobile-back-btn js-chat-back-to-list" title="Regresar a la lista de chats">
                  ${svgIcon('arrowLeft', 18)}
                </button>
                <div class="conv-avatar" style="background:${activeConv.avatar_color};width:38px;height:38px;font-size:0.84rem;">
                  ${
                    activeConv.avatar_url
                      ? `<img src="${escapeHtml(activeConv.avatar_url)}" alt="${escapeHtml(activeConv.contact_name)}" class="conv-avatar-img" />`
                      : `<span>${activeConv.contact_name.slice(0, 2).toUpperCase()}</span>`
                  }
                  <span class="conv-channel-badge ch-${activeConv.channel}">
                    ${svgIcon(channelIconName(activeConv.channel), 10)}
                  </span>
                </div>
                <div class="chat-header-meta-col">
                  <div class="chat-header-title-line">
                    <strong class="chat-header-contact-name" title="${escapeHtml(activeConv.contact_name)}">${escapeHtml(activeConv.contact_name)}</strong>
                    <span class="chat-header-contact-handle" title="${escapeHtml(activeConv.contact_handle)}">(${escapeHtml(activeConv.contact_handle)})</span>
                  </div>
                  <div class="chat-header-tags-line">
                    ${
                      activeConvTags.length > 0
                        ? activeConvTags.map((t) => renderMinimalTagPill(t, sub.tags)).join('')
                        : `<span style="font-size:0.71rem;color:var(--text-muted);white-space:nowrap;">Sin etiquetas asignadas</span>`
                    }
                  </div>
                </div>
              </div>

              <div class="chat-contact-actions">
                <button
                  type="button"
                  class="cx-bot-toggle-pill ${activeConv.bot_enabled !== false ? 'is-on' : 'is-paused'}"
                  id="btn-toggle-conv-bot"
                  data-conv-id="${activeConv.id}"
                  data-bot-enabled="${activeConv.bot_enabled !== false ? '1' : '0'}"
                  title="${activeConv.bot_enabled !== false ? 'Bot activo — Clic para pausar y tomar control humano' : 'Bot pausado — Clic para reactivar el Bot'}"
                >
                  ${svgIcon('bot', 14)}
                  <span class="chat-btn-label-desktop">${activeConv.bot_enabled !== false ? 'Bot Activo' : 'Bot Pausado'}</span>
                </button>
                <button
                  type="button"
                  class="m3-details-header-btn"
                  id="btn-quick-create-ticket"
                  data-conv-id="${activeConv.id}"
                  title="Crear Ticket desde esta conversación"
                >
                  <span class="m3-details-icon-wrap">${svgIcon('ticket', 15)}</span>
                  <span class="chat-btn-label-desktop">Ticket</span>
                </button>
                <button
                  type="button"
                  class="m3-details-header-btn ${sub.sideDrawerTab !== 'none' ? 'active' : ''}"
                  id="btn-toggle-chat-details"
                  title="Perfil, etiquetas, notas y galería"
                  aria-label="Detalles del chat"
                >
                  <span class="m3-details-icon-wrap">${svgIcon('sliders', 15)}</span>
                  <span class="chat-btn-label-desktop">Detalles</span>
                  ${
                    activeConvTags.length + activeNotes.length > 0
                      ? `<span class="m3-header-count-pill">${activeConvTags.length + activeNotes.length}</span>`
                      : ''
                  }
                </button>
              </div>
            </div>

            ${(() => {
              const pinnedMsgs = activeMessages.filter((pm) => Boolean(pm.is_pinned) && !pm.is_deleted);
              if (pinnedMsgs.length === 0) return '';
              const latestPinned = pinnedMsgs[pinnedMsgs.length - 1];
              const pinPreview = latestPinned.body || (latestPinned.media_type && latestPinned.media_type !== 'none' ? `[${mediaTypeLabel(latestPinned.media_type)}]` : 'Mensaje fijado');
      return `
                <div class="m3-pinned-banner js-jump-to-reply" data-target-id="${latestPinned.id}" title="Ir al mensaje fijado">
                  <span class="m3-pinned-banner-icon">${svgIcon('pin', 14)}</span>
                  <div class="m3-pinned-banner-text">
                    <strong>Mensaje fijado${pinnedMsgs.length > 1 ? ` (${pinnedMsgs.length})` : ''}</strong>
                    <span>${escapeHtml(pinPreview)}</span>
                  </div>
                  <button
                    type="button"
                    class="m3-pinned-unpin-btn js-pin-msg"
                    data-id="${latestPinned.id}"
                    title="Desfijar mensaje"
                    onclick="event.stopPropagation();"
                  >
                    ${svgIcon('close', 13)}
                  </button>
                </div>
              `;
            })()}

            <!-- Cuerpo dividido: Mensajes + Drawer Lateral (Notas Aparte / Etiquetas) -->
            <div class="chat-body-split">
              <div class="chat-main-column" id="chat-main-column">
                <!-- Dropzone Overlay para Arrastrar y Soltar Archivos (Fotos, Videos, Audios, Docs) -->
                <div class="chat-dropzone-overlay" id="chat-dropzone-overlay" style="display:none;">
                  <div class="chat-dropzone-inner">
                    ${svgIcon('uploadCloud', 42)}
                    <h4>Suelte aquí sus archivos</h4>
                    <p>Arrastre imágenes, notas de audio, videos o documentos para enviar a este chat</p>
                  </div>
                </div>

                <div class="chat-messages-scroller" id="chat-messages-scroller">
                  ${messagesHtml}
                </div>

                <!-- Contenedor del Compositor y Popover Flotante Slash (/) -->
                <div class="chat-composer-area">
                  <!-- Menú flotante de Respuestas Rápidas al escribir / -->
                  <div class="slash-command-popover" id="slash-command-popover" style="display:none;">
                    <div class="slash-command-header">
                      <span><strong>Respuestas Automáticas / Rápidas</strong> — Clic o Enter para usar</span>
                      <button type="button" class="btn btn-secondary btn-sm" id="btn-popover-manage-qr" style="padding:0.15rem 0.5rem;font-size:0.7rem;">
                        ${svgIcon('plus', 11)}
                        <span>Gestionar / Crear</span>
                      </button>
                    </div>
                    <div class="slash-command-list" id="slash-command-list"></div>
                  </div>

                  <!-- Pestaña de Persona Asignada arriba del compositor (PC y Móvil) -->
                  <div class="m3-composer-assigned-bar">
                    <button type="button" class="m3-assigned-pill-btn js-open-profile-tab" title="Ver o cambiar agente asignado">
                      <span class="m3-assigned-dot ${assignedUser ? 'is-assigned' : ''}"></span>
                      <span class="m3-assigned-label">
                        ${
                          assignedUser
                            ? `Asignado a: <strong>${escapeHtml(assignedUser.full_name)}</strong>`
                            : `Sin agente asignado · <span>Asignar</span>`
                        }
                      </span>
                    </button>
                  </div>

                  ${
                    sub.replyingTo
                      ? `
                    <div class="chat-reply-preview-bar m3-reply-preview-card">
                      ${
                        sub.replyingTo.media_url && (sub.replyingTo.media_type === 'image' || !sub.replyingTo.media_type || sub.replyingTo.media_type === 'none')
                          ? `
                        <div class="chat-reply-preview-thumb">
                          <img src="${sub.replyingTo.media_url}" alt="Foto citada" />
                        </div>
                      `
                          : ''
                      }
                      <div class="chat-reply-preview-content">
                        <div class="chat-reply-preview-sender">
                          ${svgIcon('cornerUpLeft', 13)}
                          <span>Respondiendo a <strong>${escapeHtml(sub.replyingTo.sender)}</strong></span>
                        </div>
                        <div class="chat-reply-preview-text">
                          ${sub.replyingTo.media_type === 'image' || (sub.replyingTo.media_url && !sub.replyingTo.body) ? `<span style="display:inline-flex;align-items:center;gap:0.25rem;font-weight:600;">${svgIcon('image', 12)} Foto:</span> ` : ''}${escapeHtml(sub.replyingTo.body || (sub.replyingTo.media_type === 'image' ? 'Foto' : ''))}
                        </div>
                      </div>
                      <button type="button" class="chat-reply-cancel-btn js-cancel-reply" title="Cancelar respuesta">
                        ${svgIcon('close', 15)}
                      </button>
                    </div>
                  `
                      : ''
                  }

                  ${
                    sub.pendingAttachment
                      ? `
                    <div class="m3-pending-attachment-card">
                      <div class="m3-pending-att-icon">
                        ${svgIcon(mediaTypeIcon(sub.pendingAttachment.media_type), 18)}
                      </div>
                      <div class="m3-pending-att-info">
                        <strong class="m3-pending-att-name">${escapeHtml(sub.pendingAttachment.media_filename)}</strong>
                        <span class="m3-pending-att-sub">${mediaTypeLabel(sub.pendingAttachment.media_type)} listo para enviar</span>
                      </div>
                      <button type="button" class="m3-pending-att-remove" id="btn-clear-pending-media" title="Quitar archivo">
                        ${svgIcon('close', 14)}
                        <span>Quitar</span>
                      </button>
                    </div>
                  `
                      : ''
                  }

                  <!-- Barra Flotante de Vista Previa Open Graph en el Compositor (Estilo WhatsApp) -->
                  <div id="composer-link-preview-box" class="composer-link-preview-box" style="display:none;"></div>

                  <!-- Menú Card Desplegable de Adjuntos (Cámara, Imagen/Video, Documento, Ubicación) -->
                  <div class="m3-attach-card-menu" id="m3-attach-card-menu" style="display:none;">
                    <button type="button" class="m3-attach-card-item js-attach-opt-camera">
                      <span class="m3-attach-card-icon is-cam">${svgIcon('camera', 17)}</span>
                      <div class="m3-attach-card-text">
                        <strong>Cámara</strong>
                        <span>Tomar foto en vivo</span>
                      </div>
                    </button>
                    <button type="button" class="m3-attach-card-item js-attach-opt-media">
                      <span class="m3-attach-card-icon is-media">${svgIcon('image', 17)}</span>
                      <div class="m3-attach-card-text">
                        <strong>Imagen o Video</strong>
                        <span>Desde tu galería</span>
                      </div>
                    </button>
                    <button type="button" class="m3-attach-card-item js-attach-opt-doc">
                      <span class="m3-attach-card-icon is-doc">${svgIcon('fileText', 17)}</span>
                      <div class="m3-attach-card-text">
                        <strong>Documento</strong>
                        <span>PDF, Word, Excel, ZIP</span>
                      </div>
                    </button>
                    <button type="button" class="m3-attach-card-item js-attach-opt-location">
                      <span class="m3-attach-card-icon is-loc">${svgIcon('mapPin', 17)}</span>
                      <div class="m3-attach-card-text">
                        <strong>Ubicación</strong>
                        <span>Enviar mapa y coordenadas</span>
                      </div>
                    </button>
                  </div>

                  <!-- Burbuja flotante de formato al seleccionar texto en el compositor -->
                  <div class="m3-format-bubble" id="m3-format-bubble" style="display:none;" role="toolbar" aria-label="Estilos de texto">
                    <button type="button" class="m3-fmt-btn js-apply-text-fmt" data-fmt="paragraph" title="Párrafo / Cita (> texto)">
                      <span>¶</span>
                    </button>
                    <button type="button" class="m3-fmt-btn js-apply-text-fmt" data-fmt="bold" title="Negrita (*texto*)">
                      <strong>B</strong>
                    </button>
                    <button type="button" class="m3-fmt-btn js-apply-text-fmt" data-fmt="italic" title="Cursiva (_texto_)">
                      <em>I</em>
                    </button>
                    <button type="button" class="m3-fmt-btn js-apply-text-fmt" data-fmt="strike" title="Tachado (~texto~)">
                      <s>S</s>
                    </button>
                    <button type="button" class="m3-fmt-btn js-apply-text-fmt" data-fmt="list" title="Lista con viñetas (- texto)">
                      <span>•≡</span>
                    </button>
                    <button type="button" class="m3-fmt-btn js-apply-text-fmt" data-fmt="code" title="Código (\`código\`)">
                      <code>&lt;/&gt;</code>
                    </button>
                  </div>

                  <!-- Galería de Emoticones estilo iOS y Stickers -->
                  <div class="m3-ios-emoji-popover" id="m3-ios-emoji-popover" style="display:none;">
                    <div class="m3-ios-emoji-header">
                      <button type="button" class="m3-ios-seg-btn active js-ios-picker-tab" data-picker-tab="emojis">Emojis iOS</button>
                      <button type="button" class="m3-ios-seg-btn js-ios-picker-tab" data-picker-tab="stickers">Stickers</button>
                    </div>
                    <div class="m3-ios-emoji-body" id="m3-ios-emoji-body"></div>
                  </div>

                  ${
                    isLockedByOtherAgent
                      ? `
                    <div class="m3-composer-locked-card" role="status">
                      <div class="m3-locked-icon-box">
                        ${svgIcon('lock', 18)}
                      </div>
                      <div class="m3-locked-text-col">
                        <strong>Chat asignado a ${escapeHtml(assignedUser?.full_name || 'otro agente')}</strong>
                        <span>Solo el agente responsable puede enviar mensajes en esta conversación.</span>
                      </div>
                      <button type="button" class="m3-locked-reassign-btn js-open-profile-tab">
                        <span>Reasignar</span>
                      </button>
                    </div>
                  `
                      : `
                  <form id="chat-composer-form" class="chat-composer-form">
                    <input
                      type="file"
                      id="chat-direct-file-input"
                      accept="image/*,video/*,audio/*,.pdf,.doc,.docx,.xls,.xlsx,.txt,.zip"
                      style="display:none;"
                    />
                    <button
                      type="button"
                      class="m3-composer-tool-btn"
                      id="btn-attach-media-file"
                      title="Adjuntar cámara, imagen, video, documento o ubicación"
                      ${canCreate ? '' : 'disabled'}
                    >
                      ${svgIcon('paperclip', 18)}
                    </button>
                    <button
                      type="button"
                      class="m3-composer-tool-btn"
                      id="btn-composer-emoji-picker"
                      title="Emojis estilo iOS y Stickers"
                      ${canCreate ? '' : 'disabled'}
                    >
                      ${svgIcon('smile', 18)}
                    </button>

                    <label for="chat-composer-input" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0);">
                      Escribir mensaje para ${activeConv.contact_name}
                    </label>
                    <textarea
                      id="chat-composer-input"
                      class="chat-composer-textarea"
                      rows="1"
                      placeholder="Mensaje..."
                      ${canCreate ? '' : 'disabled'}
                    ></textarea>

                    <!-- Botón de Acción estilo WhatsApp: Micrófono cuando está vacío / Enviar con ícono cuando tiene texto -->
                    <button
                      type="submit"
                      class="chat-action-btn ${sub.pendingAttachment ? 'is-send' : 'is-mic'}"
                      id="btn-chat-action"
                      title="${sub.pendingAttachment ? 'Enviar mensaje' : 'Grabar nota de voz'}"
                      ${canCreate ? '' : 'disabled'}
                    >
                      <span class="chat-action-icon-send" style="display:${sub.pendingAttachment ? 'inline-flex' : 'none'};">
                        ${svgIcon('send', 17)}
                      </span>
                      <span class="chat-action-icon-mic" style="display:${sub.pendingAttachment ? 'none' : 'inline-flex'};">
                        ${svgIcon('mic', 18)}
                      </span>
                    </button>
                  </form>
                  `
                  }
                </div>
              </div>

              ${
                sub.sideDrawerTab !== 'none'
                  ? (() => {
                      const drawerTab =
                        sub.sideDrawerTab === 'gallery' || sub.sideDrawerTab === 'soon'
                          ? sub.sideDrawerTab
                          : 'profile';
                      const gFilter = sub.galleryFilter || 'all';
                      const mediaMsgs = activeMessages.filter(
                        (mm) =>
                          !mm.is_deleted &&
                          mm.media_url &&
                          (mm.media_type === 'image' || mm.media_type === 'video' || mm.media_type === 'document')
                      );
                      const filteredGallery =
                        gFilter === 'all'
                          ? mediaMsgs
                          : mediaMsgs.filter((mm) => mm.media_type === gFilter);
                      const visualItems = filteredGallery.filter(
                        (mm) => mm.media_type === 'image' || mm.media_type === 'video'
                      );
                      const docItems = filteredGallery.filter((mm) => mm.media_type === 'document');

      return `
                <!-- BACKDROP Y OFFCANVAS MATERIAL DESIGN 3 CON 3 PESTAÑAS -->
                <div class="chat-side-drawer-backdrop" id="chat-side-drawer-backdrop" title="Tocar para cerrar"></div>
                <aside class="chat-side-drawer m3-offcanvas open" aria-label="Detalles del contacto">
                  <div class="chat-side-drawer-handle"></div>
                  <div class="chat-side-drawer-header">
                    <strong class="m3-drawer-title">
                      ${svgIcon('info', 16)}
                      <span>Detalles del chat</span>
                    </strong>
                    <button type="button" class="m3-icon-close-btn" id="btn-close-side-drawer" title="Cerrar">
                      ${svgIcon('close', 15)}
                    </button>
                  </div>

                  <!-- M3 3-Tab Navigation Bar -->
                  <div class="m3-drawer-tabs" role="tablist">
                    <button
                      type="button"
                      class="m3-drawer-tab ${drawerTab === 'profile' ? 'active' : ''} js-switch-drawer-tab"
                      data-tab="profile"
                      role="tab"
                    >
                      ${svgIcon('user', 14)}
                      <span>Perfil</span>
                    </button>
                    <button
                      type="button"
                      class="m3-drawer-tab ${drawerTab === 'gallery' ? 'active' : ''} js-switch-drawer-tab"
                      data-tab="gallery"
                      role="tab"
                    >
                      ${svgIcon('image', 14)}
                      <span>Galería</span>
                      ${mediaMsgs.length > 0 ? `<span class="m3-tab-badge">${mediaMsgs.length}</span>` : ''}
                    </button>
                    <button
                      type="button"
                      class="m3-drawer-tab ${drawerTab === 'soon' ? 'active' : ''} js-switch-drawer-tab"
                      data-tab="soon"
                      role="tab"
                    >
                      ${svgIcon('sparkles', 14)}
                      <span>Próximamente</span>
                    </button>
                  </div>

                  <div class="chat-side-drawer-body m3-drawer-scroll m3-tab-pane-anim" data-active-tab="${drawerTab}">
                    ${
                      drawerTab === 'profile'
                        ? `
                      <!-- SECCIÓN 1: PERFIL Y GUARDAR CONTACTO CON FOTO -->
                      <form id="form-save-contact-profile" class="m3-drawer-section">
                        <div class="m3-profile-avatar-header">
                          <label for="profile-avatar-file-input" class="m3-profile-avatar-picker" title="Cambiar foto del contacto">
                            <div class="m3-profile-avatar-circle" style="background:${activeConv.avatar_color};">
                              ${
                                activeConv.avatar_url
                                  ? `<img src="${escapeHtml(activeConv.avatar_url)}" alt="${escapeHtml(activeConv.contact_name)}" id="profile-avatar-preview-img" />`
                                  : `<span id="profile-avatar-initials">${activeConv.contact_name.slice(0, 2).toUpperCase()}</span>`
                              }
                            </div>
                            <span class="m3-profile-avatar-cam">${svgIcon('camera', 13)}</span>
                            <input type="file" id="profile-avatar-file-input" accept="image/*" style="display:none;" />
                            <input type="hidden" id="profile-avatar-url-hidden" value="${escapeHtml(activeConv.avatar_url || '')}" />
                          </label>
                          <div class="m3-profile-channel-meta">
                            <span class="m3-channel-pill-chip">${svgIcon(channelIconName(activeConv.channel), 12)} ${channelLabel(activeConv.channel)}</span>
                            <span style="font-size:0.72rem;color:var(--text-muted);">Toca la foto para actualizarla</span>
                          </div>
                        </div>

                        <div class="m3-field-group">
                          <label class="m3-field-label" for="profile-contact-name">Nombre del contacto</label>
                          <input
                            type="text"
                            id="profile-contact-name"
                            class="form-control m3-input"
                            value="${escapeHtml(activeConv.contact_name)}"
                            placeholder="Nombre completo"
                            required
                          />
                        </div>

                        <div class="m3-field-group">
                          <label class="m3-field-label" for="profile-contact-handle">Teléfono o usuario</label>
                          <input
                            type="text"
                            id="profile-contact-handle"
                            class="form-control m3-input"
                            value="${escapeHtml(activeConv.contact_handle)}"
                            placeholder="+51 999 000 000 o @usuario"
                          />
                        </div>

                        <button type="submit" class="btn btn-primary btn-sm" id="btn-save-contact-profile" style="width:100%;">
                          ${svgIcon('save', 14)}
                          <span>Guardar contacto</span>
                        </button>
                      </form>

                      <!-- SECCIÓN 2: ETIQUETAS Y ASIGNACIÓN -->
                      <div class="m3-drawer-section">
                        <div class="m3-section-header">
                          <span class="m3-section-title">${svgIcon('tag', 13)} Etiquetas</span>
                          <button type="button" class="btn btn-secondary btn-sm" id="btn-drawer-open-tag-crud" style="padding:0.2rem 0.6rem;font-size:0.72rem;">
                            ${svgIcon('plus', 11)}
                            <span>Gestionar</span>
                          </button>
                        </div>
                        <div style="display:flex;flex-wrap:wrap;gap:0.38rem;">
                          ${
                            sub.tags.length > 0
                              ? sub.tags
                                  .map((t) => {
                                    const hasTag = activeConvTags.some(
                                      (ct) => ct.toLowerCase() === t.name.toLowerCase()
                                    );
                                    return renderMinimalTagPill(
                                      t.name,
                                      sub.tags,
                                      `interactive ${hasTag ? 'active-filter' : ''} js-toggle-conv-tag`,
                                      `data-tag-name="${t.name}" role="button" tabindex="0"`
                                    );
                                  })
                                  .join('')
                              : `<span style="font-size:0.74rem;color:var(--text-muted);">No hay etiquetas creadas aún.</span>`
                          }
                        </div>

                        <div style="margin-top:0.75rem;">
                          <label class="m3-field-label" for="conv-assigned-user-select">Agente responsable</label>
                          <select id="conv-assigned-user-select" class="form-select m3-input" style="margin-top:0.25rem;font-size:0.8rem;padding:0.42rem 0.65rem;">
                            <option value="">— Sin agente asignado —</option>
                            ${sub.users
                              .map(
                                (u) =>
                                  `<option value="${u.id}" ${activeConv.assigned_user_id === u.id ? 'selected' : ''}>${u.full_name} (${u.role_name || 'Agente'})</option>`
                              )
                              .join('')}
                          </select>
                        </div>
                      </div>

                      <!-- SECCIÓN 3: NOTAS INTERNAS -->
                      <div class="m3-drawer-section">
                        <div class="m3-section-header">
                          <span class="m3-section-title">${svgIcon('stickyNote', 13)} Notas (${activeNotes.length})</span>
                        </div>
                        <form id="form-add-conv-note" style="display:flex;flex-direction:column;gap:0.45rem;">
                          <textarea
                            id="new-conv-note-input"
                            class="form-control m3-input"
                            rows="2"
                            placeholder="Añadir nota interna privada..."
                            style="font-size:0.8rem;"
                            required
                          ></textarea>
                          <button type="submit" class="btn btn-secondary btn-sm" style="align-self:flex-end;">
                            ${svgIcon('plus', 13)}
                            <span>Guardar nota</span>
                          </button>
                        </form>

                        <div style="display:flex;flex-direction:column;gap:0.5rem;margin-top:0.5rem;">
                          ${
                            activeNotes.length > 0
                              ? activeNotes
                                  .map(
                                    (n) => `
                                  <div class="note-card-item m3-note-card">
                                    <div style="display:flex;align-items:center;justify-content:space-between;gap:0.4rem;font-size:0.69rem;color:var(--text-muted);">
                                      <strong>${n.author_name}</strong>
                                      <div style="display:inline-flex;align-items:center;gap:0.25rem;">
                                        <button type="button" class="btn btn-secondary btn-sm js-edit-conv-note" data-note-id="${n.id}" style="padding:0.12rem 0.35rem;" title="Editar nota">
                                          ${svgIcon('edit', 11)}
                                        </button>
                                        <button type="button" class="btn btn-danger btn-sm js-delete-conv-note" data-note-id="${n.id}" style="padding:0.12rem 0.35rem;" title="Eliminar nota">
                                          ${svgIcon('trash', 11)}
                                        </button>
                                      </div>
                                    </div>
                                    <div style="font-size:0.8rem;color:var(--text-primary);white-space:pre-wrap;line-height:1.4;">${n.content}</div>
                                  </div>
                                `
                                  )
                                  .join('')
                              : `<p style="font-size:0.76rem;color:var(--text-muted);text-align:center;padding:0.5rem 0;margin:0;">Sin notas registradas en este chat.</p>`
                          }
                        </div>
                      </div>
                    `
                        : drawerTab === 'gallery'
                        ? `
                      <!-- PESTAÑA 2: GALERÍA (IMÁGENES, VIDEOS Y DOCUMENTOS) -->
                      <div class="m3-gallery-filters">
                        ${(
                          [
                            { id: 'all', label: 'Todo' },
                            { id: 'image', label: 'Imágenes' },
                            { id: 'video', label: 'Videos' },
                            { id: 'document', label: 'Docs' },
                          ] as const
                        )
                          .map(
                            (gf) => `
                          <button type="button" class="m3-filter-chip ${gFilter === gf.id ? 'active' : ''} js-gallery-filter" data-filter="${gf.id}">
                            ${gf.label}
                          </button>
                        `
                          )
                          .join('')}
                      </div>

                      ${
                        filteredGallery.length === 0
                          ? `
                        <div class="m3-empty-tab-box">
                          <div class="m3-empty-tab-icon">${svgIcon('folder', 26)}</div>
                          <strong>Galería vacía</strong>
                          <p>No hay ${gFilter === 'all' ? 'imágenes, videos ni documentos' : gFilter === 'image' ? 'imágenes' : gFilter === 'video' ? 'videos' : 'documentos'} compartidos en esta conversación.</p>
                        </div>
                      `
                          : `
                        ${
                          visualItems.length > 0
                            ? `
                          <div class="m3-gallery-grid">
                            ${visualItems
                              .map((item) =>
                                item.media_type === 'image'
                                  ? `
                                <button
                                  type="button"
                                  class="m3-gallery-thumb js-open-media-lightbox"
                                  data-media-type="image"
                                  data-media-url="${item.media_url}"
                                  data-media-title="${escapeHtml(item.media_filename || 'Imagen')}"
                                  title="Ver imagen"
                                >
                                  <img src="${item.media_url}" alt="${escapeHtml(item.media_filename || 'Imagen')}" loading="lazy" />
                                </button>
                              `
                                  : `
                                <button
                                  type="button"
                                  class="m3-gallery-thumb is-video js-open-media-lightbox"
                                  data-media-type="video"
                                  data-media-url="${item.media_url}"
                                  data-media-title="${escapeHtml(item.media_filename || 'Video')}"
                                  title="Reproducir video"
                                >
                                  <video src="${item.media_url}" preload="metadata"></video>
                                  <span class="m3-gallery-video-play">${svgIcon('play', 16)}</span>
                                </button>
                              `
                              )
                              .join('')}
                          </div>
                        `
                            : ''
                        }

                        ${
                          docItems.length > 0
                            ? `
                          <div class="m3-gallery-docs-list">
                            ${docItems
                              .map((doc) => {
                                const fname = doc.media_filename || 'Documento';
      return `
                                <div class="m3-doc-card js-open-media-lightbox" data-media-type="document" data-media-url="${doc.media_url}" data-media-title="${escapeHtml(fname)}">
                                  <div class="m3-doc-icon-box">${svgIcon('fileText', 18)}</div>
                                  <div class="m3-doc-info">
                                    <strong class="m3-doc-title">${escapeHtml(fname)}</strong>
                                    <span class="m3-doc-meta">${doc.time_label}</span>
                                  </div>
                                  <a href="${doc.media_url}" download="${escapeHtml(fname)}" class="m3-doc-download-btn" title="Descargar" onclick="event.stopPropagation();">
                                    ${svgIcon('download', 15)}
                                  </a>
                                </div>
                              `;
                              })
                              .join('')}
                          </div>
                        `
                            : ''
                        }
                      `
                      }
                    `
                        : `
                      <!-- PESTAÑA 3: PRÓXIMAMENTE -->
                      <div class="m3-empty-tab-box m3-soon-box">
                        <div class="m3-empty-tab-icon">${svgIcon('sparkles', 28)}</div>
                        <strong>Próximamente</strong>
                        <p>Aquí podrás ver el historial de pedidos, cotizaciones, automatizaciones IA y actividad CRM vinculada a este contacto.</p>
                        <span class="m3-channel-pill-chip">Material Design 3 · En desarrollo</span>
                      </div>
                    `
                    }
                  </div>
                </aside>
              `;
                    })()
                  : ''
              }
            </div>
          `
              : `
              <div class="inbox-welcome-screen">
                <div class="m3-welcome-card">
                  <div class="m3-welcome-hero-row">
                    <div class="inbox-welcome-illustration">
                      <div class="inbox-welcome-icon-circle">
                        ${
                          sub.channelFilter === 'facebook'
                            ? svgIcon('facebook', 38)
                            : sub.channelFilter === 'instagram'
                            ? svgIcon('instagram', 38)
                            : sub.channelFilter === 'tiktok'
                            ? svgIcon('tiktok', 38)
                            : svgIcon('messageSquare', 38)
                        }
                      </div>
                      <div class="inbox-welcome-badge">
                        ${svgIcon('check', 13)}
                      </div>
                    </div>
                    <span class="m3-welcome-status-chip">
                      <span class="m3-assigned-dot is-assigned"></span>
                      <span>Omnicanal activo</span>
                    </span>
                  </div>

                  <h2 class="inbox-welcome-title">
                    ${
                      sub.channelFilter === 'facebook'
                        ? 'Bandeja de Facebook Messenger'
                        : sub.channelFilter === 'instagram'
                        ? 'Bandeja de Instagram Direct'
                        : sub.channelFilter === 'tiktok'
                        ? 'Bandeja de TikTok Business'
                        : sub.channelFilter === 'whatsapp'
                        ? 'Bandeja de WhatsApp'
                        : 'Empieza tu chat ahora'
                    }
                  </h2>
                  <p class="inbox-welcome-subtitle">
                    ${
                      sub.channelFilter === 'facebook'
                        ? `Atiende los mensajes y comentarios de ${conn.fb_page_name || 'tu Fan Page comercial'} en tiempo real.`
                        : sub.channelFilter === 'instagram'
                        ? `Gestiona mensajes directos, menciones y respuestas de historias de Instagram.`
                        : sub.channelFilter === 'tiktok'
                        ? `Gestiona prospectos de TikTok Ads y mensajes directos comerciales.`
                        : 'Centraliza WhatsApp, Facebook, Instagram y TikTok desde una sola bandeja. Selecciona un chat o inicia uno nuevo.'
                    }
                  </p>

                  <div class="m3-welcome-actions-stack">
                    <button type="button" class="btn btn-primary m3-welcome-primary-btn js-opt-new-contact" id="btn-welcome-new-chat">
                      ${svgIcon('plus', 16)}
                      <span>Añadir contacto / Iniciar chat</span>
                    </button>

                    <div class="m3-welcome-tiles-grid">
                      ${
                        sub.channelFilter === 'instagram'
                          ? `
                        <button type="button" class="m3-welcome-tile-btn js-opt-sync-ig">
                          <span class="m3-welcome-tile-icon">${svgIcon('instagram', 17)}</span>
                          <div>
                            <strong>Sincronizar Instagram</strong>
                            <span>Actualizar mensajes</span>
                          </div>
                        </button>
                        `
                          : sub.channelFilter === 'facebook'
                          ? `
                        <button type="button" class="m3-welcome-tile-btn js-opt-sync-fb">
                          <span class="m3-welcome-tile-icon">${svgIcon('facebook', 17)}</span>
                          <div>
                            <strong>Sincronizar Facebook</strong>
                            <span>Actualizar mensajes</span>
                          </div>
                        </button>
                        `
                          : sub.channelFilter === 'whatsapp'
                          ? `
                        <button type="button" class="m3-welcome-tile-btn js-opt-sync-wa">
                          <span class="m3-welcome-tile-icon">${svgIcon('whatsapp', 17)}</span>
                          <div>
                            <strong>Sincronizar WhatsApp</strong>
                            <span>Actualizar mensajes</span>
                          </div>
                        </button>
                        `
                          : `
                        <button type="button" class="m3-welcome-tile-btn js-opt-sync-all">
                          <span class="m3-welcome-tile-icon">${svgIcon('refresh', 17)}</span>
                          <div>
                            <strong>Sincronizar Redes</strong>
                            <span>Todas las bandejas</span>
                          </div>
                        </button>
                        `
                      }
                      <button type="button" class="m3-welcome-tile-btn js-opt-broadcast">
                        <span class="m3-welcome-tile-icon">${svgIcon('megaphone', 17)}</span>
                        <div>
                          <strong>Mensaje Masivo</strong>
                          <span>Campaña WhatsApp</span>
                        </div>
                      </button>
                    </div>
                  </div>

                  <div class="inbox-welcome-security-note">
                    ${svgIcon('lock', 13)}
                    <span>Mensajes protegidos con cifrado y trazabilidad oficial.</span>
                  </div>
                </div>
              </div>
            `
          }
        </section>
      </div>

      <!-- Botón Flotante para Móvil (FAB de Opciones de Bandeja) -->
      <button type="button" class="inbox-mobile-fab" id="btn-inbox-mobile-fab" aria-label="Opciones de Bandeja" title="Opciones de Bandeja">
        ${svgIcon('sliders', 22)}
      </button>

      <!-- Bottom Sheet de Opciones para Móvil -->
      <div class="inbox-mobile-sheet-overlay" id="inbox-mobile-sheet-overlay" style="display:none;">
        <div class="inbox-mobile-sheet">
          <div class="inbox-mobile-sheet-handle"></div>
          <div class="inbox-mobile-sheet-title">
            <strong style="font-size:0.95rem;">Opciones de Bandeja</strong>
            <button type="button" class="btn btn-secondary btn-sm" id="btn-close-mobile-sheet" style="padding:0.2rem 0.45rem;">
              ${svgIcon('close', 14)}
            </button>
          </div>
          <div class="inbox-mobile-sheet-items">
            <button type="button" class="inbox-sheet-btn js-opt-new-contact">
              <span class="inbox-sheet-icon" style="background:rgba(16,185,129,0.15);color:#10b981;">${svgIcon('plus', 18)}</span>
              <div style="text-align:left;">
                <strong>Añadir contacto / Iniciar chat</strong>
                <p>Comenzar conversación con un nuevo número o cliente</p>
              </div>
            </button>
            <button type="button" class="inbox-sheet-btn js-opt-sync-all">
              <span class="inbox-sheet-icon" style="background:rgba(99,102,241,0.15);color:#6366f1;">${svgIcon('refresh', 18)}</span>
              <div style="text-align:left;">
                <strong>Sincronizar Todas las Redes</strong>
                <p>Descargar chats de WhatsApp, Instagram y Facebook</p>
              </div>
            </button>
            <button type="button" class="inbox-sheet-btn js-opt-sync-wa">
              <span class="inbox-sheet-icon" style="background:rgba(59,130,246,0.15);color:#3b82f6;">${svgIcon('whatsapp', 18)}</span>
              <div style="text-align:left;">
                <strong>Sincronizar WhatsApp</strong>
                <p>Descargar últimos chats de WhatsApp Normal y Business</p>
              </div>
            </button>
            <button type="button" class="inbox-sheet-btn js-opt-sync-ig">
              <span class="inbox-sheet-icon" style="background:rgba(225,48,108,0.15);color:#e1306c;">${svgIcon('instagram', 18)}</span>
              <div style="text-align:left;">
                <strong>Sincronizar Instagram Direct</strong>
                <p>Descargar DMs de tu cuenta comercial @romaagenciape</p>
              </div>
            </button>
            <button type="button" class="inbox-sheet-btn js-opt-sync-fb">
              <span class="inbox-sheet-icon" style="background:rgba(37,99,235,0.15);color:#2563eb;">${svgIcon('facebook', 18)}</span>
              <div style="text-align:left;">
                <strong>Sincronizar Facebook</strong>
                <p>Descargar chats de tu Fan Page comercial</p>
              </div>
            </button>
            <button type="button" class="inbox-sheet-btn js-opt-quick-replies">
              <span class="inbox-sheet-icon" style="background:rgba(245,158,11,0.15);color:#f59e0b;">${svgIcon('zap', 18)}</span>
              <div style="text-align:left;">
                <strong>Respuestas Rápidas (/)</strong>
                <p>Crear, editar o usar plantillas con multimedia</p>
              </div>
            </button>
            <button type="button" class="inbox-sheet-btn js-opt-tags">
              <span class="inbox-sheet-icon" style="background:rgba(16,185,129,0.15);color:#10b981;">${svgIcon('tag', 18)}</span>
              <div style="text-align:left;">
                <strong>Gestor de Etiquetas</strong>
                <p>Organizar chats de clientes y agentes</p>
              </div>
            </button>
            <button type="button" class="inbox-sheet-btn js-opt-broadcast">
              <span class="inbox-sheet-icon" style="background:rgba(99,102,241,0.15);color:#6366f1;">${svgIcon('megaphone', 18)}</span>
              <div style="text-align:left;">
                <strong>Mensaje Masivo</strong>
                <p>Difusión a listas de contactos y etiquetas</p>
              </div>
            </button>
          </div>
        </div>
      </div>
    </div>
  `;
}

// ============================================================================
// MODAL GESTOR DE RESPUESTAS AUTOMÁTICAS / RÁPIDAS CON SLASH (/) Y MULTIMEDIA
// ============================================================================
function openQuickRepliesManagerModal(callbacks: {
  sub: OmnichannelSubState;
  apiFetch: <T = any>(url: string, options?: RequestInit) => Promise<T>;
  refreshInbox: () => Promise<void>;
  editingItem?: QuickReplyItem;
  onSelect?: (qr: QuickReplyItem) => void;
}): void {
  const { sub, apiFetch, refreshInbox, editingItem, onSelect } = callbacks;
  const dialog = document.getElementById('global-form-dialog') as HTMLDialogElement | null;
  if (!dialog) return;

  let uploadedMediaUrl = editingItem?.media_url || '';
  let uploadedFilename = editingItem?.media_filename || '';
  let uploadedMime = editingItem?.media_mimetype || '';

  const renderModalContent = () => {
    const selectedType =
      (dialog.querySelector('#qr-media-type') as HTMLSelectElement | null)?.value ||
      editingItem?.media_type ||
      'none';

    dialog.innerHTML = `
      <div class="crm-form-modal-surface m3-qr-modal" style="max-width:740px;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:0.75rem;margin-bottom:1.1rem;">
          <div style="display:flex;align-items:center;gap:0.7rem;">
            <span class="m3-modal-icon-badge">${svgIcon('zap', 18)}</span>
            <div>
              <h3 id="form-dialog-title" style="font-size:1.15rem;margin:0;">
                Respuestas Rápidas con Comando <code>/</code>
              </h3>
              <p style="font-size:0.78rem;color:var(--text-muted);margin:0.1rem 0 0;">
                Cree plantillas con texto formateado, audio, video, documento o foto.
              </p>
            </div>
          </div>
          <button type="button" class="m3-icon-close-btn" id="close-qr-manager" aria-label="Cerrar">
            ${svgIcon('close', 16)}
          </button>
        </div>

        <!-- Formulario para Crear o Editar Respuesta Rápida -->
        <form id="quick-reply-crud-form" class="m3-qr-form-card">
          <div style="display:flex;align-items:center;justify-content:space-between;">
            <strong style="font-size:0.88rem;">
              ${editingItem ? `Editando comando /${editingItem.shortcut}` : 'Nueva Respuesta Rápida (/)'}
            </strong>
            ${
              editingItem
                ? `<button type="button" class="btn btn-secondary btn-sm" id="btn-cancel-edit-qr">Cancelar edición</button>`
                : ''
            }
          </div>

          <div class="config-grid-3">
            <div class="form-group">
              <label class="form-label" for="qr-shortcut">Comando (sin /) *</label>
              <input type="text" id="qr-shortcut" class="form-control m3-input" placeholder="ej. catalogo" value="${editingItem?.shortcut || ''}" required />
            </div>
            <div class="form-group">
              <label class="form-label" for="qr-title">Título descriptivo *</label>
              <input type="text" id="qr-title" class="form-control m3-input" placeholder="ej. Catálogo PDF 2026" value="${editingItem?.title || ''}" required />
            </div>
            <div class="form-group">
              <label class="form-label" for="qr-media-type">Tipo de Adjunto</label>
              <select id="qr-media-type" class="form-select m3-input">
                <option value="none" ${selectedType === 'none' ? 'selected' : ''}>Solo Texto</option>
                <option value="image" ${selectedType === 'image' ? 'selected' : ''}>Foto / Imagen</option>
                <option value="video" ${selectedType === 'video' ? 'selected' : ''}>Video (MP4)</option>
                <option value="audio" ${selectedType === 'audio' ? 'selected' : ''}>Audio / Nota de Voz</option>
                <option value="document" ${selectedType === 'document' ? 'selected' : ''}>Documento (PDF / Office)</option>
              </select>
            </div>
          </div>

          <div class="form-group" id="qr-media-upload-row" style="display:${selectedType === 'none' ? 'none' : 'flex'};flex-direction:column;gap:0.45rem;">
            <label class="form-label" for="qr-media-file">Archivo de ${mediaTypeLabel(selectedType)}</label>
            <div style="display:flex;flex-wrap:wrap;align-items:center;gap:0.6rem;">
              <label for="qr-media-file" class="m3-user-avatar-upload-pill" style="flex:1;min-width:210px;">
                <span class="m3-user-avatar-mini">${svgIcon('uploadCloud', 15)}</span>
                <span id="qr-media-status-badge">${uploadedFilename ? escapeHtml(uploadedFilename) : 'Seleccionar archivo multimedia...'}</span>
                <input
                  type="file"
                  id="qr-media-file"
                  style="display:none;"
                  accept="image/*,video/*,audio/*,.pdf,.doc,.docx,.xls,.xlsx,.txt,.zip"
                />
              </label>
            </div>
          </div>

          <div class="form-group">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:0.5rem;flex-wrap:wrap;margin-bottom:0.35rem;">
              <label class="form-label" for="qr-body" style="margin:0;">Texto del Mensaje / Pie de archivo *</label>
              <div class="m3-qr-format-toolbar" role="toolbar" aria-label="Formato de respuesta rápida">
                <button type="button" class="m3-fmt-btn js-qr-fmt" data-fmt="paragraph" title="Párrafo / Cita">¶</button>
                <button type="button" class="m3-fmt-btn js-qr-fmt" data-fmt="bold" title="Negrita (*texto*)"><strong>B</strong></button>
                <button type="button" class="m3-fmt-btn js-qr-fmt" data-fmt="italic" title="Cursiva (_texto_)"><em>I</em></button>
                <button type="button" class="m3-fmt-btn js-qr-fmt" data-fmt="strike" title="Tachado (~texto~)"><s>S</s></button>
                <button type="button" class="m3-fmt-btn js-qr-fmt" data-fmt="list" title="Lista (- punto)">•≡</button>
                <button type="button" class="m3-fmt-btn js-qr-fmt" data-fmt="code" title="Código (\`código\`)"><code>&lt;/&gt;</code></button>
              </div>
            </div>
            <textarea id="qr-body" class="form-control m3-input" rows="3" placeholder="Escriba el texto (*negrita*, _cursiva_, - listas)..." required>${editingItem?.body || ''}</textarea>
          </div>

          <div style="display:flex;justify-content:flex-end;">
            <button type="submit" class="btn btn-primary btn-sm">
              ${svgIcon('save', 14)}
              <span>${editingItem ? 'Actualizar Respuesta (/)' : 'Guardar Nueva Respuesta (/)'}</span>
            </button>
          </div>
        </form>

        <!-- Lista de Respuestas Rápidas Existentes -->
        <div style="display:flex;flex-direction:column;gap:0.5rem;max-height:260px;overflow-y:auto;">
          ${sub.quickReplies
            .map(
              (qr) => `
              <div class="m3-qr-item-card">
                <div style="min-width:0;flex:1;">
                  <div style="display:flex;align-items:center;gap:0.45rem;flex-wrap:wrap;">
                    <span class="slash-shortcut-code">/${qr.shortcut}</span>
                    <strong style="font-size:0.85rem;">${qr.title}</strong>
                    ${
                      qr.media_type && qr.media_type !== 'none'
                        ? `<span class="tag-pill-minimal" style="--tag-color:var(--widget-accent);">
                            ${svgIcon(mediaTypeIcon(qr.media_type), 11)}
                            <span>${mediaTypeLabel(qr.media_type)}: ${qr.media_filename || 'Adjunto'}</span>
                          </span>`
                        : ''
                    }
                  </div>
                  <p style="font-size:0.78rem;color:var(--text-secondary);margin:0.2rem 0 0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                    ${escapeHtml(qr.body)}
                  </p>
                </div>
                <div style="display:flex;align-items:center;gap:0.35rem;flex:none;">
                  ${
                    onSelect
                      ? `
                    <button type="button" class="btn btn-primary btn-sm js-modal-use-qr" data-id="${qr.id}" style="padding:0.25rem 0.65rem;" title="Insertar esta respuesta en el chat activo">
                      ${svgIcon('send', 12)}
                      <span>Usar</span>
                    </button>
                  `
                      : ''
                  }
                  <button type="button" class="btn btn-secondary btn-sm js-modal-edit-qr" data-id="${qr.id}">
                    ${svgIcon('edit', 13)}
                  </button>
                  <button type="button" class="btn btn-danger btn-sm js-modal-delete-qr" data-id="${qr.id}" data-shortcut="${qr.shortcut}">
                    ${svgIcon('trash', 13)}
                  </button>
                </div>
              </div>
            `
            )
            .join('')}
        </div>
      </div>
    `;

    dialog.querySelectorAll('.js-modal-use-qr').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = Number(btn.getAttribute('data-id'));
        const found = sub.quickReplies.find((q) => q.id === id);
        if (found && onSelect) {
          onSelect(found);
          dialog.close();
        }
      });
    });

    dialog.querySelector('#close-qr-manager')?.addEventListener('click', () => dialog.close());
    dialog.querySelector('#btn-cancel-edit-qr')?.addEventListener('click', () => {
      openQuickRepliesManagerModal({ sub, apiFetch, refreshInbox, onSelect });
    });

    const typeSelect = dialog.querySelector('#qr-media-type') as HTMLSelectElement | null;
    const uploadRow = dialog.querySelector('#qr-media-upload-row') as HTMLElement | null;
    typeSelect?.addEventListener('change', () => {
      if (uploadRow) {
        uploadRow.style.display = typeSelect.value === 'none' ? 'none' : 'flex';
      }
    });

    const fileInput = dialog.querySelector('#qr-media-file') as HTMLInputElement | null;
    fileInput?.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      uploadedMediaUrl = await readLocalFileAsDataUrl(file);
      uploadedFilename = file.name;
      uploadedMime = file.type || 'application/octet-stream';
      const badge = dialog.querySelector('#qr-media-status-badge');
      if (badge) {
        badge.innerHTML = `<span class="tag-dot"></span><span>Cargado: ${uploadedFilename}</span>`;
      }
    });

    // Barra de formato de texto en Respuestas Rápidas
    dialog.querySelectorAll('.js-qr-fmt').forEach((fmtBtn) => {
      fmtBtn.addEventListener('mousedown', (ev) => ev.preventDefault());
      fmtBtn.addEventListener('click', () => {
        const ta = dialog.querySelector('#qr-body') as HTMLTextAreaElement | null;
        if (!ta) return;
        const fmt = fmtBtn.getAttribute('data-fmt');
        const start = ta.selectionStart || 0;
        const end = ta.selectionEnd || 0;
        const selected = ta.value.slice(start, end) || 'texto';
        let wrapped = selected;
        if (fmt === 'bold') wrapped = `*${selected}*`;
        else if (fmt === 'italic') wrapped = `_${selected}_`;
        else if (fmt === 'strike') wrapped = `~${selected}~`;
        else if (fmt === 'code') wrapped = selected.includes('\n') ? `\`\`\`\n${selected}\n\`\`\`` : `\`${selected}\``;
        else if (fmt === 'paragraph') wrapped = selected.split('\n').map((l) => `> ${l}`).join('\n');
        else if (fmt === 'list') wrapped = selected.split('\n').map((l) => `- ${l}`).join('\n');

        ta.value = ta.value.slice(0, start) + wrapped + ta.value.slice(end);
        ta.focus();
        ta.selectionStart = start;
        ta.selectionEnd = start + wrapped.length;
      });
    });

    dialog.querySelector('#quick-reply-crud-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const shortcut = (dialog.querySelector('#qr-shortcut') as HTMLInputElement).value.trim();
      const title = (dialog.querySelector('#qr-title') as HTMLInputElement).value.trim();
      const body = (dialog.querySelector('#qr-body') as HTMLTextAreaElement).value.trim();
      const media_type = (dialog.querySelector('#qr-media-type') as HTMLSelectElement).value as QuickReplyItem['media_type'];

      if (media_type !== 'none' && !uploadedMediaUrl) {
        showSystemToast(
          'Suba un archivo multimedia',
          `Seleccione un archivo de ${mediaTypeLabel(media_type)} o cambie el tipo a "Solo Texto".`,
          'warning'
        );
        return;
      }

      try {
        const payload = {
          shortcut,
          title,
          body,
          media_type,
          media_url: media_type === 'none' ? '' : uploadedMediaUrl,
          media_filename: media_type === 'none' ? '' : uploadedFilename,
          media_mimetype: media_type === 'none' ? '' : uploadedMime,
        };

        if (editingItem) {
          await apiFetch(`/api/inbox/quick-replies/${editingItem.id}`, {
            method: 'PUT',
            body: JSON.stringify(payload),
          });
          showSystemToast('Respuesta actualizada', `El comando /${shortcut} fue actualizado.`, 'success');
        } else {
          await apiFetch('/api/inbox/quick-replies', {
            method: 'POST',
            body: JSON.stringify(payload),
          });
          showSystemToast('Respuesta creada', `El comando /${shortcut} ya está disponible con /.`, 'success');
        }
        await refreshInbox();
        openQuickRepliesManagerModal({ sub, apiFetch, refreshInbox });
      } catch (err) {
        showSystemToast('Error guardando respuesta', (err as Error).message, 'danger');
      }
    });

    dialog.querySelectorAll('.js-modal-edit-qr').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = Number(btn.getAttribute('data-id'));
        const item = sub.quickReplies.find((q) => q.id === id);
        if (item) {
          openQuickRepliesManagerModal({ sub, apiFetch, refreshInbox, editingItem: item });
        }
      });
    });

    dialog.querySelectorAll('.js-modal-delete-qr').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = Number(btn.getAttribute('data-id'));
        const sc = btn.getAttribute('data-shortcut') || '';
        try {
          await apiFetch(`/api/inbox/quick-replies/${id}`, { method: 'DELETE' });
          showSystemToast('Respuesta eliminada', `Se eliminó /${sc}.`, 'info');
          await refreshInbox();
          openQuickRepliesManagerModal({ sub, apiFetch, refreshInbox });
        } catch (err) {
          showSystemToast('Error al eliminar', (err as Error).message, 'danger');
        }
      });
    });
  };

  renderModalContent();
  if (!dialog.open) dialog.showModal();
}

// ============================================================================
// MODAL GESTOR DE ETIQUETAS MODERNAS (PARA CHATS Y USUARIOS)
// ============================================================================
export function openTagsManagerModal(callbacks: {
  sub: OmnichannelSubState;
  apiFetch: <T = any>(url: string, options?: RequestInit) => Promise<T>;
  refreshInbox: () => Promise<void>;
  editingTag?: CrmTagItem;
}): void {
  const { sub, apiFetch, refreshInbox, editingTag } = callbacks;
  const dialog = document.getElementById('global-form-dialog') as HTMLDialogElement | null;
  if (!dialog) return;

  dialog.innerHTML = `
    <div class="crm-form-modal-surface" style="max-width:620px;">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:1rem;">
        <div>
          <h3 id="form-dialog-title" style="font-size:1.15rem;display:flex;align-items:center;gap:0.5rem;">
            ${svgIcon('tag', 18)}
            <span>Gestor de Etiquetas Modernas Minimalistas</span>
          </h3>
          <p style="font-size:0.8rem;color:var(--text-muted);">
            Diseñadas con borde sutil y punto de color para no saturar visualmente los chats ni las tablas de usuarios.
          </p>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" id="close-tags-manager">
          ${svgIcon('close', 16)}
        </button>
      </div>

      <form id="tag-crud-form" style="padding:0.95rem;border-radius:0.85rem;background:var(--surface-subtle);border:1px solid var(--widget-border);margin-bottom:1.1rem;display:flex;flex-wrap:wrap;align-items:flex-end;gap:0.75rem;">
        <div class="form-group" style="flex:1;min-width:180px;">
          <label class="form-label" for="tag-crud-name">Nombre de la Etiqueta *</label>
          <input type="text" id="tag-crud-name" class="form-control" placeholder="Ej. Cliente Mayorista" value="${editingTag?.name || ''}" required />
        </div>
        <div class="form-group" style="width:130px;">
          <label class="form-label" for="tag-crud-color">Color del Punto</label>
          <div class="color-picker-row" style="padding:0.25rem 0.5rem;">
            <input type="color" id="tag-crud-color" value="${editingTag?.color || '#10b981'}" style="width:28px;height:28px;" />
            <input type="text" id="tag-crud-color-txt" value="${editingTag?.color || '#10b981'}" readonly style="font-size:0.78rem;" />
          </div>
        </div>
        <div class="form-group" style="width:140px;">
          <label class="form-label" for="tag-crud-scope">Ámbito</label>
          <select id="tag-crud-scope" class="form-select">
            <option value="both" ${editingTag?.scope === 'both' ? 'selected' : ''}>Chats y Usuarios</option>
            <option value="chat" ${editingTag?.scope === 'chat' ? 'selected' : ''}>Solo Chats</option>
            <option value="user" ${editingTag?.scope === 'user' ? 'selected' : ''}>Solo Usuarios</option>
          </select>
        </div>
        <button type="submit" class="btn btn-primary btn-sm" style="height:38px;">
          ${svgIcon('save', 14)}
          <span>${editingTag ? 'Actualizar' : 'Crear Etiqueta'}</span>
        </button>
      </form>

      <div style="display:flex;flex-direction:column;gap:0.45rem;max-height:280px;overflow-y:auto;">
        ${sub.tags
          .map(
            (t) => `
            <div style="display:flex;align-items:center;justify-content:space-between;padding:0.55rem 0.8rem;border-radius:0.7rem;background:var(--page-bg);border:1px solid var(--widget-border);">
              <div style="display:flex;align-items:center;gap:0.65rem;">
                ${renderMinimalTagPill(t.name, sub.tags)}
                <span style="font-size:0.72rem;color:var(--text-muted);">
                  ${t.scope === 'chat' ? 'Chats' : t.scope === 'user' ? 'Usuarios' : 'Chats y Usuarios'}
                </span>
              </div>
              <div style="display:flex;align-items:center;gap:0.35rem;">
                <button type="button" class="btn btn-secondary btn-sm js-edit-tag-item" data-id="${t.id}">
                  ${svgIcon('edit', 12)}
                </button>
                <button type="button" class="btn btn-danger btn-sm js-delete-tag-item" data-id="${t.id}" data-name="${t.name}">
                  ${svgIcon('trash', 12)}
                </button>
              </div>
            </div>
          `
          )
          .join('')}
      </div>
    </div>
  `;

  dialog.querySelector('#close-tags-manager')?.addEventListener('click', () => dialog.close());
  const colorPicker = dialog.querySelector('#tag-crud-color') as HTMLInputElement | null;
  const colorTxt = dialog.querySelector('#tag-crud-color-txt') as HTMLInputElement | null;
  colorPicker?.addEventListener('input', () => {
    if (colorTxt) colorTxt.value = colorPicker.value;
  });

  dialog.querySelector('#tag-crud-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = (dialog.querySelector('#tag-crud-name') as HTMLInputElement).value.trim();
    const color = colorPicker?.value || '#6366f1';
    const scope = (dialog.querySelector('#tag-crud-scope') as HTMLSelectElement).value;

    try {
      if (editingTag) {
        await apiFetch(`/api/inbox/tags/${editingTag.id}`, {
          method: 'PUT',
          body: JSON.stringify({ name, color, scope }),
        });
        showSystemToast('Etiqueta actualizada', `Se actualizó "${name}".`, 'success');
      } else {
        await apiFetch('/api/inbox/tags', {
          method: 'POST',
          body: JSON.stringify({ name, color, scope }),
        });
        showSystemToast('Etiqueta creada', `La etiqueta "${name}" está lista para usarse.`, 'success');
      }
      await refreshInbox();
      openTagsManagerModal({ sub, apiFetch, refreshInbox });
    } catch (err) {
      showSystemToast('Error guardando etiqueta', (err as Error).message, 'danger');
    }
  });

  dialog.querySelectorAll('.js-edit-tag-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = Number(btn.getAttribute('data-id'));
      const found = sub.tags.find((x) => x.id === id);
      if (found) openTagsManagerModal({ sub, apiFetch, refreshInbox, editingTag: found });
    });
  });

  dialog.querySelectorAll('.js-delete-tag-item').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = Number(btn.getAttribute('data-id'));
      try {
        await apiFetch(`/api/inbox/tags/${id}`, { method: 'DELETE' });
        await refreshInbox();
        openTagsManagerModal({ sub, apiFetch, refreshInbox });
      } catch (err) {
        showSystemToast('Error al eliminar etiqueta', (err as Error).message, 'danger');
      }
    });
  });

  if (!dialog.open) dialog.showModal();
}

// ============================================================================
// PESTAÑA 4 DEL MÓDULO CONFIGURACIÓN: CONEXIONES (WhatsApp QR vs API, FB, IG, TikTok)
// ============================================================================
export function renderTabConnectionsHtml(
  conn: ChannelConnections | null,
  canEdit: boolean
): string {
  if (!conn) {
    return `<div class="crm-widget">Cargando configuración de conexiones...</div>`;
  }

  const disabledAttr = canEdit ? '' : 'disabled';
  const isQrMode = conn.wa_active_mode === 'qr';
  const octuviaWebhookUrl = `${window.location.origin}/api/webhooks/octuvia`;

  return `
    <div style="display:flex;flex-direction:column;gap:1.5rem;">
      <!-- 1. ARQUITECTURA DUAL DE WHATSAPP: SERVIDOR QR (WHATSAPP NORMAL O BUSINESS) VS WHATSAPP CLOUD API -->
      <div class="crm-widget crm-widget-accent-top">
        <div style="display:flex;flex-wrap:wrap;align-items:flex-start;justify-content:space-between;gap:1rem;margin-bottom:1.15rem;">
          <div>
            <h3 style="font-size:1.15rem;display:flex;align-items:center;gap:0.5rem;">
              ${svgIcon('whatsapp', 20)}
              <span>Conexión de WhatsApp (Normal y Business) — Selector de Modalidad</span>
            </h3>
            <p style="font-size:0.84rem;color:var(--text-muted);margin-top:0.2rem;">
              Compatible con <strong>WhatsApp Business</strong> y <strong>WhatsApp Normal</strong>. Sincroniza automáticamente todos sus chats existentes y mensajes entrantes/salientes.
            </p>
          </div>
          <span class="badge">
            Modalidad Activa: ${isQrMode ? 'Servidor QR Interno (WhatsApp Normal / Business)' : 'Octuvia API Omnicanal (api.octuvia.com/v1)'}
          </span>
        </div>

        <!-- Selector de las 2 modalidades de WhatsApp -->
        <div class="wa-mode-selector-grid">
          <button type="button" class="wa-mode-card ${isQrMode ? 'active' : ''} js-select-wa-mode" data-mode="qr" ${disabledAttr}>
            <div style="display:flex;align-items:center;justify-content:space-between;width:100%;">
              <strong style="font-size:0.98rem;display:inline-flex;align-items:center;gap:0.5rem;color:var(--text-primary);">
                ${svgIcon('qrCode', 18)}
                <span>Opción 1: Servidor QR Interno (WhatsApp Normal o Business)</span>
              </strong>
              ${isQrMode ? `<span class="micro-perm-pill on">${svgIcon('check', 12)} <span>Activo</span></span>` : ''}
            </div>
            <p style="font-size:0.8rem;color:var(--text-secondary);line-height:1.45;">
              Ideal para sincronizar todos sus chats de <strong>WhatsApp Business o WhatsApp Normal</strong> escaneando el código QR oficial, con envío de texto, fotos, videos, audios y documentos.
            </p>
          </button>

          <button type="button" class="wa-mode-card ${!isQrMode ? 'active' : ''} js-select-wa-mode" data-mode="api" ${disabledAttr}>
            <div style="display:flex;align-items:center;justify-content:space-between;width:100%;">
              <strong style="font-size:0.98rem;display:inline-flex;align-items:center;gap:0.5rem;color:var(--text-primary);">
                ${svgIcon('sparkles', 18)}
                <span>Opción 2: Octuvia API Omnicanal</span>
              </strong>
              ${!isQrMode ? `<span class="micro-perm-pill on">${svgIcon('check', 12)} <span>Activo</span></span>` : ''}
            </div>
            <p style="font-size:0.8rem;color:var(--text-secondary);line-height:1.45;">
              Conecta <strong>WhatsApp, Messenger, Instagram y TikTok</strong> con una sola API Key (<code>api.octuvia.com/v1</code>): plantillas, flows, leads, comentarios, publicaciones, colas, diagnóstico y webhooks.
            </p>
          </button>
        </div>

        <!-- Panel Dinámico según la modalidad de WhatsApp elegida -->
        ${
          isQrMode
            ? `
          <div id="wa-qr-live-panel" style="padding:1.25rem;border-radius:0.95rem;background:var(--surface-subtle);border:1px solid var(--widget-border);">
            <div class="config-grid-2" style="align-items:center;">
              <div style="display:flex;flex-direction:column;gap:0.85rem;">
                <div style="display:flex;flex-wrap:wrap;align-items:center;gap:0.5rem;">
                  <span class="micro-perm-pill ${conn.wa_qr_status === 'connected' ? 'on' : 'off'}">
                    <span class="status-dot"></span>
                    <span>${
                      conn.wa_qr_status === 'connected'
                        ? 'Sesión QR Vinculada y Sincronizando Chats'
                        : conn.wa_qr_status === 'awaiting_scan'
                        ? 'Código QR Oficial Listo para Escanear'
                        : 'Servidor QR Desconectado'
                    }</span>
                  </span>
                  <span style="font-size:0.75rem;color:var(--text-muted);">Soporta WhatsApp Normal y WhatsApp Business</span>
                </div>

                <h4 style="font-size:1.05rem;">Vinculación Directa por Código QR (Servidor Interno)</h4>
                <p style="font-size:0.83rem;color:var(--text-secondary);line-height:1.5;">
                  1. Abra <strong>WhatsApp</strong> o <strong>WhatsApp Business</strong> en su teléfono.<br/>
                  2. Toque en <strong>Dispositivos vinculados</strong> y luego en <strong>Vincular un dispositivo</strong>.<br/>
                  3. Escanee el código QR de la derecha para sincronizar todos sus chats e historial en la Bandeja de Entrada.
                </p>

                <div class="config-grid-2">
                  <div class="form-group">
                    <label class="form-label" for="conn-wa-qr-phone">Número de WhatsApp Vinculado</label>
                    <input type="tel" id="conn-wa-qr-phone" class="form-control" value="${conn.wa_qr_phone}" ${disabledAttr} />
                  </div>
                  <div class="form-group">
                    <label class="form-label" for="conn-wa-qr-device">Nombre del Servidor / Nodo</label>
                    <input type="text" id="conn-wa-qr-device" class="form-control" value="${conn.wa_qr_device}" ${disabledAttr} />
                  </div>
                </div>

                <div style="display:flex;flex-wrap:wrap;gap:0.55rem;margin-top:0.25rem;">
                  <button type="button" class="btn btn-primary btn-sm" id="btn-wa-qr-generate" ${disabledAttr}>
                    ${svgIcon('refresh', 14)}
                    <span>Generar Nuevo Código QR</span>
                  </button>
                  ${
                    conn.wa_qr_status === 'connected'
                      ? `<button type="button" class="btn btn-danger btn-sm" id="btn-wa-qr-disconnect" ${disabledAttr}>
                          ${svgIcon('xCircle', 14)}
                          <span>Cerrar Sesión QR / Desvincular</span>
                        </button>`
                      : ''
                  }
                </div>
              </div>

              <!-- Visor del Código QR Oficial de WhatsApp Web -->
              <div style="text-align:center;">
                <div class="qr-scanner-box" id="wa-qr-box-container">
                  ${
                    conn.wa_qr_status === 'connected'
                      ? `
                        <div style="padding:1.2rem 0.5rem;display:flex;flex-direction:column;align-items:center;gap:0.65rem;color:#059669;">
                          ${svgIcon('checkCircle', 62)}
                          <strong style="font-size:0.95rem;color:#0f172a;">WhatsApp Vinculado</strong>
                          <span style="font-size:0.8rem;color:#475569;font-weight:600;">${conn.wa_qr_phone}</span>
                          <span style="font-size:0.72rem;color:#64748b;">Chats sincronizados en Bandeja de Mensajes</span>
                        </div>
                      `
                      : conn.wa_qr_session_code && conn.wa_qr_session_code.startsWith('data:image/')
                      ? `
                        <img
                          id="wa-real-qr-img"
                          src="${conn.wa_qr_session_code}"
                          alt="Código QR Oficial de WhatsApp Web"
                          style="width:236px;height:236px;display:block;border-radius:0.5rem;"
                        />
                        <span style="font-size:0.75rem;font-weight:700;margin-top:0.5rem;color:#0f172a;">
                          Escanee con WhatsApp o WhatsApp Business
                        </span>
                      `
                      : `
                        <div style="padding:1.5rem 0.75rem;display:flex;flex-direction:column;align-items:center;gap:0.65rem;color:#475569;">
                          ${svgIcon('qrCode', 48)}
                          <strong style="font-size:0.84rem;color:#0f172a;">Generando QR oficial de WhatsApp...</strong>
                          <span style="font-size:0.74rem;color:#64748b;">Conectando con servidores de WhatsApp Web</span>
                        </div>
                      `
                  }
                </div>
              </div>
            </div>
          </div>
        `
            : `
          <!-- PANEL MODO 2: OCTUVIA API OMNICANAL (https://api.octuvia.com/v1) -->
          <div style="padding:1.25rem;border-radius:18px;background:var(--surface-subtle);border:1px solid var(--widget-border);display:flex;flex-direction:column;gap:1.1rem;">
            <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:0.75rem;">
              <div>
                <h4 style="font-size:1.05rem;display:flex;align-items:center;gap:0.45rem;">
                  ${svgIcon('sparkles', 17)}
                  <span>Integración Octuvia API Omnicanal</span>
                </h4>
                <p style="font-size:0.8rem;color:var(--text-muted);margin-top:0.15rem;">
                  Base URL: <code>https://api.octuvia.com/v1</code> · Una sola API Key de workspace para cuentas, plantillas, flows, mensajes, leads, comentarios, publicaciones y webhooks.
                </p>
              </div>
              <a href="https://docs.octuvia.com/" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-sm">
                ${svgIcon('externalLink', 13)}
                <span>Docs Octuvia</span>
              </a>
            </div>

            <div class="config-grid-3">
              <div class="form-group">
                <label class="form-label" for="conn-octuvia-api-key">API Key de Octuvia (Bearer) *</label>
                <input type="password" id="conn-octuvia-api-key" class="form-control" value="${escapeHtml(conn.octuvia_api_key || '')}" placeholder="octuvia_live_..." ${disabledAttr} />
              </div>
              <div class="form-group">
                <label class="form-label" for="conn-octuvia-account-id">Account ID (acc_...)</label>
                <input type="text" id="conn-octuvia-account-id" class="form-control" value="${escapeHtml(conn.octuvia_account_id || '')}" placeholder="acc_..." ${disabledAttr} />
              </div>
              <div class="form-group">
                <label class="form-label" for="conn-octuvia-webhook-secret">Webhook Secret (whsec_...)</label>
                <input type="password" id="conn-octuvia-webhook-secret" class="form-control" value="${escapeHtml(conn.octuvia_webhook_secret || '')}" placeholder="whsec_..." ${disabledAttr} />
              </div>
            </div>

            <div class="config-grid-2">
              <div class="form-group">
                <label class="form-label" for="conn-octuvia-platform">Plataforma para Connect Link (1 clic)</label>
                <div style="display:flex;gap:0.45rem;">
                  <select id="conn-octuvia-platform" class="form-select" ${disabledAttr}>
                    <option value="whatsapp" ${(conn.octuvia_platform || 'whatsapp') === 'whatsapp' ? 'selected' : ''}>WhatsApp</option>
                    <option value="messenger" ${conn.octuvia_platform === 'messenger' ? 'selected' : ''}>Messenger</option>
                    <option value="instagram" ${conn.octuvia_platform === 'instagram' ? 'selected' : ''}>Instagram</option>
                    <option value="tiktok" ${conn.octuvia_platform === 'tiktok' ? 'selected' : ''}>TikTok</option>
                  </select>
                  <button type="button" class="btn btn-primary btn-sm" id="btn-octuvia-connect-link" ${disabledAttr}>
                    ${svgIcon('link', 14)}
                    <span>Crear Connect Link</span>
                  </button>
                </div>
              </div>
              <div class="form-group">
                <label class="form-label">Webhook Callback URL para Octuvia</label>
                <div style="display:flex;gap:0.45rem;">
                  <input type="text" class="form-control" value="${octuviaWebhookUrl}" readonly />
                  <button type="button" class="btn btn-secondary btn-sm" id="btn-copy-webhook" data-url="${octuviaWebhookUrl}">
                    ${svgIcon('copy', 14)}
                    <span>Copiar</span>
                  </button>
                </div>
              </div>
            </div>

            <div style="display:flex;flex-wrap:wrap;gap:0.5rem;">
              <button type="button" class="btn btn-secondary btn-sm" id="btn-octuvia-list-accounts" ${disabledAttr}>
                ${svgIcon('refresh', 14)}
                <span>Listar Cuentas (GET /accounts)</span>
              </button>
              <button type="button" class="btn btn-secondary btn-sm" id="btn-octuvia-list-templates" ${disabledAttr}>
                ${svgIcon('fileText', 14)}
                <span>Ver Plantillas (GET /templates)</span>
              </button>
            </div>
            <div id="octuvia-api-result-box" style="display:none;padding:0.75rem 0.9rem;border-radius:14px;background:var(--widget-bg);border:1px solid var(--widget-border);font-size:0.78rem;max-height:220px;overflow-y:auto;"></div>

            <div style="display:flex;flex-wrap:wrap;gap:0.4rem;">
              ${[
                'WhatsApp · Números, Plantillas y Flows',
                'Messenger, Instagram y TikTok',
                'Webhooks firmados (whsec_)',
                'Comentarios y Menciones',
                'Leads y Formularios',
                'Publicaciones, Colas y Masivos',
                'Diagnóstico y Traza de Mensajes',
              ]
                .map(
                  (cap) => `<span class="m3-inbox-filter-chip active">${svgIcon('check', 11)}<span>${cap}</span></span>`
                )
                .join('')}
            </div>

            <div class="config-grid-2" style="padding-top:0.5rem;border-top:1px dashed var(--widget-border);">
              <div style="display:flex;flex-direction:column;gap:0.55rem;">
                <label style="display:flex;align-items:center;gap:0.65rem;font-size:0.88rem;font-weight:600;cursor:pointer;">
                  <input type="checkbox" id="conn-wa-mass-enabled" switch ${conn.wa_mass_messaging_enabled ? 'checked' : ''} ${disabledAttr} />
                  <span>Habilitar Campañas / Envíos Masivos con Octuvia</span>
                </label>
                <label style="display:flex;align-items:center;gap:0.65rem;font-size:0.88rem;font-weight:600;cursor:pointer;">
                  <input type="checkbox" id="conn-wa-chatbot-enabled" switch ${conn.wa_chatbot_enabled ? 'checked' : ''} ${disabledAttr} />
                  <span>Habilitar Respuesta Automática de Chatbot IA</span>
                </label>
              </div>

              <div class="form-group">
                <label class="form-label" for="conn-wa-chatbot-prompt">Mensaje / Prompt de Bienvenida del Chatbot Automático</label>
                <textarea id="conn-wa-chatbot-prompt" class="form-control" rows="2" ${disabledAttr}>${conn.wa_chatbot_prompt}</textarea>
              </div>
            </div>
          </div>
        `
        }
      </div>

      <!-- 2. CONEXIÓN FÁCIL DE BANDEJAS DE FACEBOOK MESSENGER, INSTAGRAM DIRECT Y TIKTOK -->
      <div class="config-grid-3">
        <!-- FACEBOOK MESSENGER -->
        <div class="crm-widget" style="border-top:3px solid #2563eb;display:flex;flex-direction:column;justify-content:space-between;gap:1rem;">
          <div style="display:flex;flex-direction:column;gap:0.85rem;">
            <div style="display:flex;align-items:center;justify-content:space-between;">
              <div style="display:flex;align-items:center;gap:0.55rem;">
                <span style="width:36px;height:36px;border-radius:10px;background:#2563eb;color:#fff;display:inline-flex;align-items:center;justify-content:center;">
                  ${svgIcon('facebook', 18)}
                </span>
                <div>
                  <h4 style="font-size:1rem;">Facebook Messenger</h4>
                  <span style="font-size:0.73rem;color:var(--text-muted);">Bandeja de Página Comercial</span>
                </div>
              </div>
              <span class="micro-perm-pill ${conn.fb_connected ? 'on' : 'off'}">
                <span class="status-dot"></span>
                <span>${conn.fb_connected ? 'Conectado' : 'Desconectado'}</span>
              </span>
            </div>

            <div class="form-group">
              <label class="form-label" for="conn-fb-page-name">Nombre de la Página de Facebook</label>
              <input type="text" id="conn-fb-page-name" class="form-control" value="${conn.fb_page_name}" ${disabledAttr} />
            </div>

            <div class="form-group">
              <label class="form-label" for="conn-fb-page-id">ID de Página (Page ID)</label>
              <input type="text" id="conn-fb-page-id" class="form-control" value="${conn.fb_page_id}" ${disabledAttr} />
            </div>

            <div class="form-group">
              <label class="form-label" for="conn-fb-token">Token de Acceso de Página</label>
              <input type="password" id="conn-fb-token" class="form-control" value="${conn.fb_access_token}" ${disabledAttr} />
            </div>

            <label style="display:flex;align-items:center;gap:0.55rem;font-size:0.82rem;font-weight:600;cursor:pointer;">
              <input type="checkbox" id="conn-fb-sync" switch ${conn.fb_auto_sync ? 'checked' : ''} ${disabledAttr} />
              <span>Recibir mensajes y comentarios de Facebook en Bandeja</span>
            </label>
          </div>

          <div style="display:flex;gap:0.45rem;">
            <button type="button" class="btn ${conn.fb_connected ? 'btn-secondary' : 'btn-primary'} btn-sm js-verify-fb-conn" style="flex:1;" ${disabledAttr}>
              ${svgIcon('facebook', 14)}
              <span>${conn.fb_connected ? 'Reconectar / Sincronizar Facebook' : 'Conectar Facebook Messenger'}</span>
            </button>
            ${
              conn.fb_connected
                ? `<button type="button" class="btn btn-outline-danger btn-sm js-disconnect-fb-conn" title="Desconectar página" ${disabledAttr}>
                    ${svgIcon('close', 14)}
                  </button>`
                : ''
            }
          </div>
        </div>

        <!-- INSTAGRAM DIRECT -->
        <div class="crm-widget" style="border-top:3px solid #ec4899;display:flex;flex-direction:column;justify-content:space-between;gap:1rem;">
          <div style="display:flex;flex-direction:column;gap:0.85rem;">
            <div style="display:flex;align-items:center;justify-content:space-between;">
              <div style="display:flex;align-items:center;gap:0.55rem;">
                <span style="width:36px;height:36px;border-radius:10px;background:linear-gradient(135deg,#f59e0b,#ec4899,#8b5cf6);color:#fff;display:inline-flex;align-items:center;justify-content:center;">
                  ${svgIcon('instagram', 18)}
                </span>
                <div>
                  <h4 style="font-size:1rem;">Instagram Direct</h4>
                  <span style="font-size:0.73rem;color:var(--text-muted);">DMs, Historias y Reels</span>
                </div>
              </div>
              <span class="micro-perm-pill ${conn.ig_connected ? 'on' : 'off'}">
                <span class="status-dot"></span>
                <span>${conn.ig_connected ? 'Conectado' : 'Sin activar'}</span>
              </span>
            </div>

            <div class="form-group">
              <label class="form-label" for="conn-ig-username">Usuario de Instagram Profesional</label>
              <input type="text" id="conn-ig-username" class="form-control" placeholder="@tuempresa" value="${conn.ig_username || ''}" ${disabledAttr} />
            </div>

            <div class="form-group">
              <label class="form-label" for="conn-ig-id">Instagram Business Account ID</label>
              <input type="text" id="conn-ig-id" class="form-control" placeholder="17841..." value="${conn.ig_account_id || ''}" ${disabledAttr} />
            </div>

            <div class="form-group">
              <label class="form-label" for="conn-ig-token">Token de Mensajería Instagram</label>
              <input type="password" id="conn-ig-token" class="form-control" placeholder="Token de Instagram Graph API" value="${conn.ig_access_token || ''}" ${disabledAttr} />
            </div>

            <label style="display:flex;align-items:center;gap:0.55rem;font-size:0.82rem;font-weight:600;cursor:pointer;">
              <input type="checkbox" id="conn-ig-stories" switch ${conn.ig_sync_stories ? 'checked' : ''} ${disabledAttr} />
              <span>Sincronizar menciones en Historias y mensajes directos</span>
            </label>
          </div>

          <div style="display:flex;gap:0.45rem;">
            <button type="button" class="btn ${conn.ig_connected ? 'btn-secondary' : 'btn-primary'} btn-sm js-verify-ig-conn" style="flex:1;" ${disabledAttr}>
              ${svgIcon('instagram', 14)}
              <span>${conn.ig_connected ? 'Reconectar / Verificar Instagram' : 'Conectar Instagram Direct'}</span>
            </button>
            ${
              conn.ig_connected
                ? `<button type="button" class="btn btn-outline-danger btn-sm js-disconnect-ig-conn" title="Desconectar Instagram" ${disabledAttr}>
                    ${svgIcon('close', 14)}
                  </button>`
                : ''
            }
          </div>
        </div>

        <!-- TIKTOK BUSINESS MESSAGING -->
        <div class="crm-widget" style="border-top:3px solid #14b8a6;display:flex;flex-direction:column;justify-content:space-between;gap:1rem;">
          <div style="display:flex;flex-direction:column;gap:0.85rem;">
            <div style="display:flex;align-items:center;justify-content:space-between;">
              <div style="display:flex;align-items:center;gap:0.55rem;">
                <span style="width:36px;height:36px;border-radius:10px;background:#0f172a;color:#fff;display:inline-flex;align-items:center;justify-content:center;border:1px solid var(--widget-border);">
                  ${svgIcon('tiktok', 18)}
                </span>
                <div>
                  <h4 style="font-size:1rem;">TikTok Business</h4>
                  <span style="font-size:0.73rem;color:var(--text-muted);">Bandeja de Entrada y TikTok Leads</span>
                </div>
              </div>
              <span class="micro-perm-pill ${conn.tt_connected ? 'on' : 'off'}">
                <span class="status-dot"></span>
                <span>${conn.tt_connected ? 'Conectado' : 'Sin activar'}</span>
              </span>
            </div>

            <div class="form-group">
              <label class="form-label" for="conn-tt-handle">Cuenta Oficial de TikTok</label>
              <input type="text" id="conn-tt-handle" class="form-control" placeholder="@tunegocio" value="${conn.tt_account_handle || ''}" ${disabledAttr} />
            </div>

            <div class="form-group">
              <label class="form-label" for="conn-tt-key">TikTok App / Client Key</label>
              <input type="text" id="conn-tt-key" class="form-control" placeholder="Client Key" value="${conn.tt_client_key || ''}" ${disabledAttr} />
            </div>

            <div class="form-group">
              <label class="form-label" for="conn-tt-token">Token de Acceso TikTok Business</label>
              <input type="password" id="conn-tt-token" class="form-control" placeholder="Access Token de TikTok" value="${conn.tt_access_token || ''}" ${disabledAttr} />
            </div>

            <label style="display:flex;align-items:center;gap:0.55rem;font-size:0.82rem;font-weight:600;cursor:pointer;">
              <input type="checkbox" id="conn-tt-leads" switch ${conn.tt_sync_leads ? 'checked' : ''} ${disabledAttr} />
              <span>Recibir mensajes directos y formularios de TikTok Ads</span>
            </label>
          </div>

          <div style="display:flex;gap:0.45rem;">
            <button type="button" class="btn ${conn.tt_connected ? 'btn-secondary' : 'btn-primary'} btn-sm js-verify-tt-conn" style="flex:1;" ${disabledAttr}>
              ${svgIcon('tiktok', 14)}
              <span>${conn.tt_connected ? 'Reconectar / Verificar TikTok' : 'Conectar TikTok Business'}</span>
            </button>
            ${
              conn.tt_connected
                ? `<button type="button" class="btn btn-outline-danger btn-sm js-disconnect-tt-conn" title="Desconectar TikTok" ${disabledAttr}>
                    ${svgIcon('close', 14)}
                  </button>`
                : ''
            }
          </div>
        </div>
      </div>

      <!-- Almacenamiento Multimedia en la Nube (Cloudflare R2 - S3 Compatible) -->
      <div class="crm-widget" style="padding:1.35rem;border-radius:var(--radius-xl);display:flex;flex-direction:column;gap:1rem;">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:0.75rem;flex-wrap:wrap;">
          <div style="display:flex;align-items:center;gap:0.7rem;">
            <div style="width:42px;height:42px;border-radius:14px;background:color-mix(in srgb, #f38020 14%, transparent);color:#f38020;display:flex;align-items:center;justify-content:center;flex-shrink:0;">
              ${svgIcon('uploadCloud', 20)}
            </div>
            <div>
              <h3 style="margin:0;font-size:1rem;font-weight:700;">Almacenamiento Multimedia — Cloudflare R2</h3>
              <p class="text-muted" style="margin:0.15rem 0 0;font-size:0.8rem;">
                Guarda fotos, videos, notas de voz, documentos y avatares fuera de PostgreSQL con $0 en ancho de banda (egress). Si se deja vacío, usa almacenamiento local <code>/uploads</code>.
              </p>
            </div>
          </div>
          <span class="badge ${conn.r2_account_id && conn.r2_bucket_name && conn.r2_access_key_id ? 'badge-success' : 'badge-neutral'}">
            ${conn.r2_account_id && conn.r2_bucket_name && conn.r2_access_key_id ? 'R2 Configurado' : 'Fallback Local (/uploads)'}
          </span>
        </div>

        <div class="crm-grid-2" style="gap:0.85rem;">
          <div>
            <label class="form-label" for="conn-r2-account-id">Cloudflare Account ID</label>
            <input type="text" id="conn-r2-account-id" class="form-control" placeholder="Ej. 8f3a1c2d4e5b6a7c8d9e0f1a2b3c4d5e" value="${conn.r2_account_id || ''}" ${disabledAttr} />
          </div>
          <div>
            <label class="form-label" for="conn-r2-bucket">Nombre del Bucket R2</label>
            <input type="text" id="conn-r2-bucket" class="form-control" placeholder="Ej. crm-cliente-media" value="${conn.r2_bucket_name || ''}" ${disabledAttr} />
          </div>
          <div>
            <label class="form-label" for="conn-r2-access-key">Access Key ID (API Token R2)</label>
            <input type="text" id="conn-r2-access-key" class="form-control" placeholder="Access Key ID de R2" value="${conn.r2_access_key_id || ''}" ${disabledAttr} />
          </div>
          <div>
            <label class="form-label" for="conn-r2-secret-key">Secret Access Key</label>
            <input type="password" id="conn-r2-secret-key" class="form-control" placeholder="Secret Access Key de R2" value="${conn.r2_secret_access_key || ''}" ${disabledAttr} />
          </div>
        </div>

        <div style="display:flex;align-items:flex-end;gap:0.75rem;flex-wrap:wrap;">
          <div style="flex:1;min-width:240px;">
            <label class="form-label" for="conn-r2-public-url">Dominio Público CDN (Opcional)</label>
            <input type="url" id="conn-r2-public-url" class="form-control" placeholder="https://media.tudominio.com (si se omite, el CRM sirve los archivos por proxy /api/media/r2/)" value="${conn.r2_public_url || ''}" ${disabledAttr} />
          </div>
          <button type="button" class="btn btn-secondary btn-sm" id="btn-test-r2-conn" style="height:40px;padding:0 1rem;border-radius:12px;" ${disabledAttr}>
            ${svgIcon('check', 15)}
            <span>Probar Conexión R2</span>
          </button>
        </div>
      </div>

      <!-- Motor de Inteligencia Artificial (Multi-Proveedor LLM — Exclusivo Modo Dios) -->
      <div class="crm-widget" style="display:flex;flex-direction:column;gap:0.9rem;border-radius:var(--radius-xl);">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:0.75rem;flex-wrap:wrap;">
          <div style="display:flex;align-items:center;gap:0.65rem;">
            <span class="wa-mode-icon" style="background:color-mix(in srgb, var(--widget-accent) 16%, transparent);color:var(--widget-accent);">
              ${svgIcon('sparkles', 20)}
            </span>
            <div>
              <strong style="font-size:0.98rem;">Motor de Inteligencia Artificial (Bot Conversacional + RAG)</strong>
              <p class="text-muted" style="font-size:0.78rem;margin:0;">
                Conecta Google Gemini, OpenAI o cualquier proveedor compatible (Groq, OpenRouter, Ollama) para respuestas conversacionales con Base de Conocimientos.
              </p>
            </div>
          </div>
          <label style="display:flex;align-items:center;gap:0.5rem;cursor:pointer;">
            <input type="checkbox" id="conn-ai-enabled" ${conn.ai_enabled ? 'checked' : ''} ${disabledAttr} />
            <span class="badge ${conn.ai_enabled && conn.ai_api_key ? 'badge-success' : 'badge-neutral'}">
              ${conn.ai_enabled && conn.ai_api_key ? 'IA Activa' : 'Inactiva'}
            </span>
          </label>
        </div>

        <div class="crm-grid-2" style="gap:0.85rem;">
          <div>
            <label class="form-label" for="conn-ai-provider">Proveedor de IA</label>
            <select id="conn-ai-provider" class="form-control" ${disabledAttr}>
              <option value="gemini" ${(conn.ai_provider || 'gemini') === 'gemini' ? 'selected' : ''}>Google Gemini (Recomendado)</option>
              <option value="openai" ${conn.ai_provider === 'openai' ? 'selected' : ''}>OpenAI (GPT-4o / GPT-4o-mini)</option>
              <option value="openai_compatible" ${conn.ai_provider === 'openai_compatible' ? 'selected' : ''}>Compatible OpenAI (Groq / OpenRouter / Ollama)</option>
            </select>
          </div>
          <div>
            <label class="form-label" for="conn-ai-api-key">API Key del Proveedor IA</label>
            <input type="password" id="conn-ai-api-key" class="form-control" placeholder="AIza... / sk-..." value="${conn.ai_api_key || ''}" ${disabledAttr} />
          </div>
          <div>
            <label class="form-label" for="conn-ai-model">Modelo Conversacional (Chat)</label>
            <input type="text" id="conn-ai-model" list="conn-ai-model-presets" class="form-control" placeholder="gemini-3.5-flash-lite o gpt-4o-mini" value="${conn.ai_model || 'gemini-3.5-flash-lite'}" ${disabledAttr} />
            <datalist id="conn-ai-model-presets">
              <option value="gemini-3.5-flash-lite"></option>
              <option value="gemini-3.5-flash"></option>
              <option value="gemini-3.5-pro"></option>
              <option value="gpt-4o-mini"></option>
              <option value="gpt-4o"></option>
            </datalist>
            <small class="text-muted" style="font-size:0.71rem;display:block;margin-top:0.2rem;">
              ID técnico sin espacios (ej. <code>gemini-3.5-flash-lite</code> o <code>gpt-4o-mini</code>). No pongas el nombre de la API Key.
            </small>
          </div>
          <div>
            <label class="form-label" for="conn-ai-embedding-model">Modelo de Embeddings (Base de Conocimientos)</label>
            <input type="text" id="conn-ai-embedding-model" class="form-control" placeholder="gemini-embedding-001 o text-embedding-3-small" value="${conn.ai_embedding_model || 'gemini-embedding-001'}" ${disabledAttr} />
          </div>
          <div>
            <label class="form-label" for="conn-ai-base-url">Base URL (Solo si usas Compatible OpenAI)</label>
            <input type="url" id="conn-ai-base-url" class="form-control" placeholder="https://api.groq.com/openai/v1 o https://openrouter.ai/api/v1" value="${conn.ai_base_url || ''}" ${disabledAttr} />
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:0.65rem;">
            <div>
              <label class="form-label" for="conn-ai-temperature">Temperatura (0 - 1.5)</label>
              <input type="number" id="conn-ai-temperature" class="form-control" min="0" max="1.5" step="0.05" value="${conn.ai_temperature ?? 0.4}" ${disabledAttr} />
            </div>
            <div>
              <label class="form-label" for="conn-ai-max-tokens">Máx. Tokens Respuesta</label>
              <input type="number" id="conn-ai-max-tokens" class="form-control" min="64" max="4096" step="32" value="${conn.ai_max_tokens ?? 600}" ${disabledAttr} />
            </div>
          </div>
        </div>

        <div style="display:flex;align-items:center;justify-content:space-between;gap:0.75rem;flex-wrap:wrap;">
          <small class="text-muted" style="font-size:0.76rem;">
            Exclusivo de Modo Dios: las credenciales IA nunca se exponen a agentes ni supervisores.
          </small>
          <button type="button" class="btn btn-secondary btn-sm" id="btn-test-ai-conn" style="height:38px;padding:0 1rem;border-radius:12px;" ${disabledAttr}>
            ${svgIcon('sparkles', 15)}
            <span>Probar Conexión IA</span>
          </button>
        </div>
      </div>

      <div style="display:flex;justify-content:flex-end;">
        <button type="button" class="btn btn-primary crm-mobile-btn-full" id="btn-save-all-connections" ${disabledAttr}>
          ${svgIcon('save', 16)}
          <span>Guardar Configuración de Conexiones</span>
        </button>
      </div>
    </div>
  `;
}

// ============================================================================
// ENLACE DE EVENTOS PARA BANDEJA DE MENSAJES Y CONEXIONES
// ============================================================================
export function scrollLatestChatMessageIntoView(): void {
  if (!CSS.supports('scroll-initial-target', 'nearest')) {
    const target = document.querySelector('.chat-msg-bubble.latest-target');
    if (target) {
      target.scrollIntoView({ behavior: 'instant' as ScrollBehavior, block: 'end' });
    }
  } else {
    const scroller = document.getElementById('chat-messages-scroller');
    if (scroller) {
      scroller.scrollTop = scroller.scrollHeight;
    }
  }
}

let activeQrPollTimer: number | null = null;
let activeInboxPollTimer: number | null = null;
let activeInboxEventSource: EventSource | null = null;
let activeQrEventSource: EventSource | null = null;
let activeVisibilityHandler: (() => void) | null = null;

function clearLiveTimers() {
  if (activeQrPollTimer !== null) {
    window.clearInterval(activeQrPollTimer);
    activeQrPollTimer = null;
  }
  if (activeInboxPollTimer !== null) {
    window.clearInterval(activeInboxPollTimer);
    activeInboxPollTimer = null;
  }
  if (activeInboxEventSource !== null) {
    activeInboxEventSource.close();
    activeInboxEventSource = null;
  }
  if (activeQrEventSource !== null) {
    activeQrEventSource.close();
    activeQrEventSource = null;
  }
  if (activeVisibilityHandler !== null) {
    document.removeEventListener('visibilitychange', activeVisibilityHandler);
    activeVisibilityHandler = null;
  }
}

export const conversationMessagesCache = new Map<number, OmnichannelMessage[]>();
let maxKnownMessageId = 0;

export function playNotificationSound(): void {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    // Doble tono nítido tipo WhatsApp / Mac
    const osc1 = ctx.createOscillator();
    const gain1 = ctx.createGain();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(880, now); // A5
    gain1.gain.setValueAtTime(0.2, now);
    gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    osc1.connect(gain1);
    gain1.connect(ctx.destination);
    osc1.start(now);
    osc1.stop(now + 0.14);

    const osc2 = ctx.createOscillator();
    const gain2 = ctx.createGain();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(1174.66, now + 0.1); // D6
    gain2.gain.setValueAtTime(0.25, now + 0.1);
    gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
    osc2.connect(gain2);
    gain2.connect(ctx.destination);
    osc2.start(now + 0.1);
    osc2.stop(now + 0.35);
  } catch {
    // Si el navegador bloquea el audio antes del primer gesto
  }
}

export function triggerNewMessageNotification(sender: string, body: string): void {
  playNotificationSound();
  if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
    try {
      const activeSettings = getActiveSettings();
      const notifIcon = activeSettings?.favicon_url || activeSettings?.pwa_logo_url || '/favicon.ico';
      new Notification(`Mensaje de ${sender}`, {
        body: body || 'Archivo multimedia o nota de voz recibida.',
        icon: notifIcon,
        badge: notifIcon,
        tag: 'crm-whatsapp-msg',
      });
    } catch {
      // Ignorar restricciones en WebView
    }
  }
}

export function openMediaLightboxModal(opts: {
  mediaType: 'image' | 'video' | 'document';
  mediaUrl: string;
  mediaTitle: string;
}): void {
  document.getElementById('chat-media-viewer-modal')?.remove();

  const modal = document.createElement('div');
  modal.id = 'chat-media-viewer-modal';
  modal.className = 'chat-media-lightbox-overlay';

  let contentHtml = '';
  if (opts.mediaType === 'image') {
    contentHtml = `
      <img src="${opts.mediaUrl}" alt="${escapeHtml(opts.mediaTitle)}" id="lightbox-main-img" class="lightbox-main-img" />
    `;
  } else if (opts.mediaType === 'video') {
    contentHtml = `
      <div class="modern-video-theater-wrapper">
        <video src="${opts.mediaUrl}" autoplay playsinline class="lightbox-main-video js-theater-video" id="theater-video-element"></video>
        <div class="theater-video-controls" id="theater-video-controls">
          <button type="button" class="theater-ctrl-btn js-theater-play-pause" title="Play / Pausa (Espacio)">
            ${svgIcon('pause', 18)}
          </button>
          <div class="theater-progress-wrapper js-theater-scrub" title="Avanzar / Retroceder">
            <div class="theater-progress-bar">
              <div class="theater-progress-fill js-theater-progress-fill" style="width: 0%;"></div>
            </div>
          </div>
          <span class="theater-time-display js-theater-time">0:00 / 0:00</span>
          <button type="button" class="theater-speed-btn js-theater-speed" title="Velocidad (1x, 1.25x, 1.5x, 2x)">1x</button>
          <button type="button" class="theater-ctrl-btn js-theater-mute" title="Silenciar / Activar sonido (M)">
            ${svgIcon('volume2', 17)}
          </button>
          <button type="button" class="theater-ctrl-btn js-theater-fullscreen" title="Pantalla Completa (F)">
            ${svgIcon('maximize', 17)}
          </button>
        </div>
      </div>
    `;
  } else {
    contentHtml = `
      <iframe src="${opts.mediaUrl}" class="lightbox-main-iframe" title="${escapeHtml(opts.mediaTitle)}"></iframe>
    `;
  }

  modal.innerHTML = `
    <header class="lightbox-header">
      <div class="lightbox-title-box">
        <strong class="lightbox-filename">${escapeHtml(opts.mediaTitle || 'Archivo Adjunto')}</strong>
        <span class="lightbox-filetype">${opts.mediaType.toUpperCase()}</span>
      </div>
      <div class="lightbox-actions-box">
        ${
          opts.mediaType === 'image'
            ? `
          <button type="button" class="lightbox-btn" id="lightbox-zoom-in" title="Acercar (+)">
            ${svgIcon('plus', 16)}
          </button>
          <button type="button" class="lightbox-btn" id="lightbox-zoom-out" title="Alejar (-)">
            ${svgIcon('minus', 16)}
          </button>
          <button type="button" class="lightbox-btn" id="lightbox-zoom-reset" title="Restablecer (100%)">
            1x
          </button>
        `
            : ''
        }
        <a href="${opts.mediaUrl}" download="${escapeHtml(opts.mediaTitle || 'archivo')}" class="lightbox-btn" title="Descargar archivo" target="_blank" rel="noopener">
          ${svgIcon('download', 16)}
        </a>
        <button type="button" class="lightbox-btn lightbox-btn-close" id="lightbox-btn-close" title="Cerrar visor (Esc)">
          ${svgIcon('close', 18)}
        </button>
      </div>
    </header>
    <div class="lightbox-content-body">
      ${contentHtml}
    </div>
  `;

  document.body.appendChild(modal);

  const closeViewer = () => modal.remove();
  modal.querySelector('#lightbox-btn-close')?.addEventListener('click', closeViewer);
  modal.addEventListener('click', (e) => {
    if (e.target === modal || (e.target as HTMLElement).classList.contains('lightbox-content-body')) {
      closeViewer();
    }
  });

  if (opts.mediaType === 'image') {
    let currentZoom = 1;
    const imgEl = modal.querySelector('#lightbox-main-img') as HTMLImageElement | null;
    modal.querySelector('#lightbox-zoom-in')?.addEventListener('click', () => {
      currentZoom = Math.min(3, currentZoom + 0.3);
      if (imgEl) imgEl.style.transform = `scale(${currentZoom})`;
    });
    modal.querySelector('#lightbox-zoom-out')?.addEventListener('click', () => {
      currentZoom = Math.max(0.4, currentZoom - 0.3);
      if (imgEl) imgEl.style.transform = `scale(${currentZoom})`;
    });
    modal.querySelector('#lightbox-zoom-reset')?.addEventListener('click', () => {
      currentZoom = 1;
      if (imgEl) imgEl.style.transform = 'scale(1)';
    });
  }

  if (opts.mediaType === 'video') {
    const videoEl = modal.querySelector<HTMLVideoElement>('.js-theater-video');
    const playPauseBtn = modal.querySelector<HTMLButtonElement>('.js-theater-play-pause');
    const progressFill = modal.querySelector<HTMLElement>('.js-theater-progress-fill');
    const progressTrack = modal.querySelector<HTMLElement>('.js-theater-scrub');
    const timeDisplay = modal.querySelector<HTMLElement>('.js-theater-time');
    const speedBtn = modal.querySelector<HTMLButtonElement>('.js-theater-speed');
    const muteBtn = modal.querySelector<HTMLButtonElement>('.js-theater-mute');
    const fsBtn = modal.querySelector<HTMLButtonElement>('.js-theater-fullscreen');

    if (videoEl) {
      const formatSecs = (sec: number) => {
        if (isNaN(sec) || !isFinite(sec)) return '0:00';
        const m = Math.floor(sec / 60);
        const s = Math.floor(sec % 60);
      return `${m}:${s < 10 ? '0' : ''}${s}`;
      };

      const updateTimes = () => {
        if (timeDisplay) {
          timeDisplay.textContent = `${formatSecs(videoEl.currentTime)} / ${formatSecs(videoEl.duration || 0)}`;
        }
        if (progressFill && videoEl.duration) {
          const pct = Math.min(100, (videoEl.currentTime / videoEl.duration) * 100);
          progressFill.style.width = `${pct}%`;
        }
      };

      videoEl.addEventListener('timeupdate', updateTimes);
      videoEl.addEventListener('loadedmetadata', updateTimes);

      const togglePlay = () => {
        if (videoEl.paused) {
          videoEl.play().catch(() => {});
          if (playPauseBtn) playPauseBtn.innerHTML = svgIcon('pause', 18);
        } else {
          videoEl.pause();
          if (playPauseBtn) playPauseBtn.innerHTML = svgIcon('play', 18);
        }
      };

      playPauseBtn?.addEventListener('click', togglePlay);
      videoEl.addEventListener('click', togglePlay);

      videoEl.addEventListener('ended', () => {
        if (playPauseBtn) playPauseBtn.innerHTML = svgIcon('play', 18);
      });

      if (progressTrack) {
        const handleSeek = (e: MouseEvent) => {
          const rect = progressTrack.getBoundingClientRect();
          const clickX = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
          const seekPct = clickX / rect.width;
          if (videoEl.duration) {
            videoEl.currentTime = seekPct * videoEl.duration;
            updateTimes();
          }
        };
        progressTrack.addEventListener('click', handleSeek);
      }

      const speeds = [1, 1.25, 1.5, 2];
      let speedIdx = 0;
      speedBtn?.addEventListener('click', () => {
        speedIdx = (speedIdx + 1) % speeds.length;
        const s = speeds[speedIdx];
        videoEl.playbackRate = s;
        if (speedBtn) speedBtn.textContent = `${s}x`;
      });

      muteBtn?.addEventListener('click', () => {
        videoEl.muted = !videoEl.muted;
        if (muteBtn) {
          muteBtn.innerHTML = videoEl.muted ? svgIcon('volumeX', 17) : svgIcon('volume2', 17);
        }
      });

      fsBtn?.addEventListener('click', () => {
        if (!document.fullscreenElement) {
          modal.querySelector('.modern-video-theater-wrapper')?.requestFullscreen().catch(() => {});
        } else {
          document.exitFullscreen().catch(() => {});
        }
      });

      const handleKeydown = (e: KeyboardEvent) => {
        if (e.key === ' ' || e.code === 'Space') {
          e.preventDefault();
          togglePlay();
        } else if (e.key === 'ArrowRight') {
          videoEl.currentTime = Math.min(videoEl.duration || 0, videoEl.currentTime + 5);
        } else if (e.key === 'ArrowLeft') {
          videoEl.currentTime = Math.max(0, videoEl.currentTime - 5);
        } else if (e.key === 'm' || e.key === 'M') {
          videoEl.muted = !videoEl.muted;
          if (muteBtn) {
            muteBtn.innerHTML = videoEl.muted ? svgIcon('volumeX', 17) : svgIcon('volume2', 17);
          }
        } else if (e.key === 'f' || e.key === 'F') {
          fsBtn?.click();
        }
      };
      window.addEventListener('keydown', handleKeydown);

      const closeBtn = modal.querySelector('#lightbox-btn-close');
      closeBtn?.addEventListener('click', () => {
        window.removeEventListener('keydown', handleKeydown);
      });
    }
  }
}

function bindSwipeToReplyEvents(
  container: HTMLElement,
  onReply: (item: { id: number; sender: string; body: string; media_type?: string; media_url?: string }) => void
): void {
  const rows = container.querySelectorAll<HTMLElement>('.chat-msg-row');
  rows.forEach((row) => {
    let touchStartX = 0;
    let touchStartY = 0;
    let isHorizontalSwipe = false;
    let currentDeltaX = 0;
    const targetBubble = row.querySelector<HTMLElement>(
      '.chat-msg-bubble, .wa-standalone-audio-card, .wa-standalone-image-card, .wa-standalone-video-card'
    );
    if (!targetBubble) return;

    row.addEventListener(
      'touchstart',
      (e: TouchEvent) => {
        if (e.touches.length !== 1) return;
        touchStartX = e.touches[0].clientX;
        touchStartY = e.touches[0].clientY;
        isHorizontalSwipe = false;
        currentDeltaX = 0;
        targetBubble.style.transition = 'none';
      },
      { passive: true }
    );

    row.addEventListener(
      'touchmove',
      (e: TouchEvent) => {
        if (e.touches.length !== 1) return;
        const deltaX = e.touches[0].clientX - touchStartX;
        const deltaY = e.touches[0].clientY - touchStartY;

        if (!isHorizontalSwipe && Math.abs(deltaX) > 10 && Math.abs(deltaX) > Math.abs(deltaY) * 1.2) {
          isHorizontalSwipe = true;
        }

        if (isHorizontalSwipe) {
          const clamped = Math.sign(deltaX) * Math.min(80, Math.pow(Math.abs(deltaX), 0.85) * 2.2);
          currentDeltaX = deltaX;
          targetBubble.style.transform = `translateX(${clamped}px)`;
          row.classList.toggle('swipe-active', Math.abs(clamped) > 35);
        }
      },
      { passive: true }
    );

    row.addEventListener(
      'touchend',
      () => {
        if (isHorizontalSwipe) {
          targetBubble.style.transition = 'transform 0.25s cubic-bezier(0.2, 0.9, 0.3, 1)';
          targetBubble.style.transform = 'translateX(0)';
          row.classList.remove('swipe-active');

          if (Math.abs(currentDeltaX) > 55) {
            const id = Number(row.getAttribute('data-id') || 0);
            const sender = row.getAttribute('data-sender') || 'Mensaje';
            const body = row.getAttribute('data-body') || '';
            const media_type = row.getAttribute('data-media-type') || 'none';
            const media_url = row.getAttribute('data-media-url') || '';
            if (id) {
              if (navigator.vibrate) navigator.vibrate(35);
              onReply({ id, sender, body, media_type, media_url });
            }
          }
        }
      },
      { passive: true }
    );
  });
}

export function openForwardMessageModal(callbacks: {
  messageId: number;
  body: string;
  sender: string;
  mediaType: string;
  mediaUrl: string;
  mediaFilename: string;
  sub: OmnichannelSubState;
  apiFetch: <T = any>(url: string, options?: RequestInit) => Promise<T>;
  refreshInbox: () => Promise<void>;
}): void {
  const { messageId, body, mediaType, mediaUrl, mediaFilename, sub, apiFetch, refreshInbox } = callbacks;
  document.getElementById('crm-forward-modal-overlay')?.remove();

  const selectedIds = new Set<number>();
  let searchQuery = '';

  const modal = document.createElement('div');
  modal.id = 'crm-forward-modal-overlay';
  modal.className = 'system-confirm-overlay';

  // Contenido de la vista previa del mensaje que se va a reenviar
  let previewContentHtml = '';
  if (mediaType === 'image' && mediaUrl) {
    previewContentHtml = `
      <img src="${mediaUrl}" style="width:42px;height:42px;border-radius:6px;object-fit:cover;flex-shrink:0;box-shadow:0 1px 4px rgba(0,0,0,0.15);" alt="" />
      <div style="flex:1;min-width:0;font-size:0.8rem;color:var(--text-primary);">
        <strong style="display:flex;align-items:center;gap:0.3rem;color:var(--widget-accent);">${svgIcon('image', 12)} Foto</strong>
        <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;display:block;opacity:0.85;">${escapeHtml(body || 'Foto de WhatsApp')}</span>
      </div>
    `;
  } else if (mediaType === 'video') {
    previewContentHtml = `
      <div style="width:42px;height:42px;border-radius:6px;background:#000;display:flex;align-items:center;justify-content:center;color:#fff;flex-shrink:0;">
        ${svgIcon('play', 18)}
      </div>
      <div style="flex:1;min-width:0;font-size:0.8rem;color:var(--text-primary);">
        <strong style="display:flex;align-items:center;gap:0.3rem;color:var(--widget-accent);">${svgIcon('video', 12)} Video</strong>
        <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;display:block;opacity:0.85;">${escapeHtml(body || 'Video')}</span>
      </div>
    `;
  } else if (mediaType === 'audio') {
    previewContentHtml = `
      <div style="width:42px;height:42px;border-radius:6px;background:rgba(16,185,129,0.15);color:#10b981;display:flex;align-items:center;justify-content:center;flex-shrink:0;">
        ${svgIcon('mic', 18)}
      </div>
      <div style="flex:1;min-width:0;font-size:0.8rem;color:var(--text-primary);">
        <strong style="display:block;color:#10b981;">Nota de voz</strong>
        <span style="opacity:0.85;">Audio de WhatsApp</span>
      </div>
    `;
  } else if (mediaType === 'document') {
    previewContentHtml = `
      <div style="width:42px;height:42px;border-radius:6px;background:rgba(59,130,246,0.15);color:#3b82f6;display:flex;align-items:center;justify-content:center;flex-shrink:0;">
        ${svgIcon('fileText', 18)}
      </div>
      <div style="flex:1;min-width:0;font-size:0.8rem;color:var(--text-primary);">
        <strong style="display:block;color:#3b82f6;">Documento</strong>
        <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;display:block;opacity:0.85;">${escapeHtml(mediaFilename || 'Archivo adjunto')}</span>
      </div>
    `;
  } else {
    previewContentHtml = `
      <div style="flex:1;min-width:0;font-size:0.82rem;color:var(--text-primary);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;line-height:1.35;">
        ${escapeHtml(body)}
      </div>
    `;
  }

  modal.innerHTML = `
    <div class="forward-modal-card">
      <div style="display:flex;align-items:center;justify-content:space-between;padding:0.85rem 1rem;border-bottom:1px solid var(--widget-border);">
        <div style="display:flex;align-items:center;gap:0.5rem;">
          <span style="color:var(--widget-accent);display:inline-flex;">${svgIcon('cornerUpRight', 18)}</span>
          <h3 style="margin:0;font-size:1.05rem;font-weight:700;color:var(--text-primary);">Reenviar mensaje</h3>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" id="btn-close-forward-modal" style="padding:0.25rem 0.5rem;" title="Cerrar">
          ${svgIcon('close', 15)}
        </button>
      </div>

      <div class="forward-modal-preview">
        ${previewContentHtml}
      </div>

      <div class="forward-modal-search-box">
        <div style="position:relative;">
          <input
            type="text"
            id="forward-search-input"
            class="form-input"
            placeholder="Buscar chat o contacto..."
            style="width:100%;padding-left:2rem;height:38px;font-size:0.85rem;"
          />
          <span style="position:absolute;left:0.65rem;top:50%;transform:translateY(-50%);color:var(--text-muted);pointer-events:none;">
            ${svgIcon('search', 14)}
          </span>
        </div>
      </div>

      <div class="forward-modal-list" id="forward-contacts-container"></div>

      <div style="display:flex;align-items:center;justify-content:space-between;padding:0.75rem 1rem;border-top:1px solid var(--widget-border);background:var(--widget-bg);">
        <span id="forward-selected-count" style="font-size:0.78rem;color:var(--text-muted);">0 chats seleccionados</span>
        <div style="display:flex;align-items:center;gap:0.5rem;">
          <button type="button" class="btn btn-secondary btn-sm" id="btn-cancel-forward">Cancelar</button>
          <button type="button" class="btn btn-primary btn-sm" id="btn-confirm-forward" disabled style="display:inline-flex;align-items:center;gap:0.4rem;">
            ${svgIcon('cornerUpRight', 14)}
            <span id="forward-confirm-text">Reenviar</span>
          </button>
        </div>
      </div>
    </div>
  `;

  document.body.appendChild(modal);

  const container = modal.querySelector('#forward-contacts-container') as HTMLElement;
  const searchInput = modal.querySelector('#forward-search-input') as HTMLInputElement;
  const confirmBtn = modal.querySelector('#btn-confirm-forward') as HTMLButtonElement;
  const confirmText = modal.querySelector('#forward-confirm-text') as HTMLElement;
  const countLabel = modal.querySelector('#forward-selected-count') as HTMLElement;

  const renderContactList = () => {
    const q = searchQuery.toLowerCase().trim();
    const filtered = sub.conversations.filter((c) => {
      if (!q) return true;
      return (
        c.contact_name.toLowerCase().includes(q) ||
        c.contact_handle.toLowerCase().includes(q)
      );
    });

    if (filtered.length === 0) {
      container.innerHTML = `
        <div style="padding:2rem 1rem;text-align:center;color:var(--text-muted);font-size:0.85rem;">
          No se encontraron contactos para reenviar.
        </div>
      `;
      return;
    }

    container.innerHTML = filtered
      .map((c) => {
        const isChecked = selectedIds.has(c.id);
        const initials = c.contact_name ? c.contact_name.slice(0, 2).toUpperCase() : 'WA';
      return `
          <div class="forward-contact-item ${isChecked ? 'is-selected' : ''}" data-conv-id="${c.id}">
            <input type="checkbox" class="forward-contact-checkbox" ${isChecked ? 'checked' : ''} tabindex="-1" />
            <div class="avatar-circle-sm" style="width:34px;height:34px;font-size:0.75rem;flex-shrink:0;">
              ${initials}
            </div>
            <div style="flex:1;min-width:0;">
              <strong style="font-size:0.85rem;color:var(--text-primary);display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                ${escapeHtml(c.contact_name)}
              </strong>
              <span style="font-size:0.72rem;color:var(--text-muted);display:block;">
                ${escapeHtml(c.contact_handle)}
              </span>
            </div>
            <span class="tag-pill-minimal" style="font-size:0.68rem;text-transform:capitalize;">
              ${c.channel}
            </span>
          </div>
        `;
      })
      .join('');

    container.querySelectorAll('.forward-contact-item').forEach((item) => {
      item.addEventListener('click', () => {
        const convId = Number(item.getAttribute('data-conv-id'));
        if (!convId) return;

        if (selectedIds.has(convId)) {
          selectedIds.delete(convId);
        } else {
          selectedIds.add(convId);
        }
        updateControls();
        renderContactList();
      });
    });
  };

  const updateControls = () => {
    const total = selectedIds.size;
    countLabel.textContent = `${total} chat${total === 1 ? '' : 's'} seleccionado${total === 1 ? '' : 's'}`;
    if (total === 0) {
      confirmBtn.disabled = true;
      confirmText.textContent = 'Reenviar';
    } else if (total === 1) {
      confirmBtn.disabled = false;
      confirmText.textContent = 'Reenviar a 1 chat';
    } else {
      confirmBtn.disabled = false;
      confirmText.textContent = `Reenviar a ${total} chats`;
    }
  };

  searchInput?.addEventListener('input', () => {
    searchQuery = searchInput.value;
    renderContactList();
  });

  const closeModal = () => modal.remove();
  modal.querySelector('#btn-close-forward-modal')?.addEventListener('click', closeModal);
  modal.querySelector('#btn-cancel-forward')?.addEventListener('click', closeModal);
  modal.addEventListener('click', (e) => {
    if (e.target === modal) closeModal();
  });

  confirmBtn.addEventListener('click', async () => {
    if (selectedIds.size === 0) return;
    confirmBtn.disabled = true;
    confirmBtn.innerHTML = `<div class="wa-media-loading-spinner" style="width:14px;height:14px;border-width:2px;"></div> <span>Reenviando...</span>`;

    try {
      await apiFetch(`/api/inbox/messages/${messageId}/forward`, {
        method: 'POST',
        body: JSON.stringify({
          target_conversation_ids: Array.from(selectedIds),
        }),
      });
      showSystemToast('Mensaje reenviado', `El mensaje fue reenviado a ${selectedIds.size} chat(s) con éxito.`, 'success');
      closeModal();
      await refreshInbox();
    } catch (err: any) {
      showSystemToast('Error al reenviar', err.message || 'No se pudo reenviar el mensaje', 'danger');
      confirmBtn.disabled = false;
      updateControls();
    }
  });

  renderContactList();
  setTimeout(() => searchInput?.focus(), 80);
}

export function openNewContactModal(callbacks: {
  sub: OmnichannelSubState;
  apiFetch: <T = any>(url: string, options?: RequestInit) => Promise<T>;
  refreshInbox: () => Promise<void>;
  rerender: () => void;
}): void {
  const { sub, apiFetch, refreshInbox } = callbacks;
  document.getElementById('inbox-new-contact-modal')?.remove();

  const modal = document.createElement('div');
  modal.id = 'inbox-new-contact-modal';
  modal.className = 'system-confirm-overlay';
  modal.innerHTML = `
    <div class="system-confirm-card" style="max-width:440px;text-align:left;">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:1rem;">
        <h3 style="margin:0;font-size:1.1rem;font-weight:700;display:flex;align-items:center;gap:0.5rem;color:var(--text-primary);">
          <span style="color:#10b981;display:inline-flex;">${svgIcon('messageSquare', 20)}</span>
          <span>Iniciar Nueva Conversación</span>
        </h3>
        <button type="button" class="btn btn-secondary btn-sm" id="btn-close-new-contact-modal" style="padding:0.25rem 0.5rem;" title="Cerrar">
          ${svgIcon('close', 15)}
        </button>
      </div>

      <form id="form-new-contact" style="display:flex;flex-direction:column;gap:0.95rem;">
        <div class="form-group" style="display:flex;flex-direction:column;gap:0.35rem;">
          <label class="form-label" for="new-contact-name" style="font-weight:600;font-size:0.86rem;color:var(--text-primary);">Nombre del Contacto o Cliente *</label>
          <input type="text" id="new-contact-name" class="form-control" placeholder="Ej. Juan Pérez" required autocomplete="off" />
        </div>

        <div class="form-group" style="display:flex;flex-direction:column;gap:0.35rem;">
          <label class="form-label" for="new-contact-phone" style="font-weight:600;font-size:0.86rem;color:var(--text-primary);">Número de WhatsApp / Teléfono *</label>
          <input type="tel" id="new-contact-phone" class="form-control" placeholder="Ej. +51 987 654 321" required autocomplete="off" />
          <span class="form-hint" style="font-size:0.75rem;color:var(--text-muted);margin-top:0.2rem;">Escriba el número con código de país (ej. +51 para Perú o +54 para Argentina).</span>
        </div>

        <div style="display:flex;justify-content:flex-end;gap:0.6rem;margin-top:0.6rem;">
          <button type="button" class="btn btn-secondary btn-sm" id="btn-cancel-new-contact">Cancelar</button>
          <button type="submit" class="btn btn-primary btn-sm" id="btn-submit-new-contact">
            ${svgIcon('send', 14)}
            <span>Comenzar Chat</span>
          </button>
        </div>
      </form>
    </div>
  `;

  document.body.appendChild(modal);

  const handleKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      closeModal();
    }
  };
  window.addEventListener('keydown', handleKeyDown);

  const closeModal = () => {
    window.removeEventListener('keydown', handleKeyDown);
    modal.remove();
  };
  modal.querySelector('#btn-close-new-contact-modal')?.addEventListener('click', closeModal);
  modal.querySelector('#btn-cancel-new-contact')?.addEventListener('click', closeModal);
  modal.addEventListener('click', (e) => {
    if (e.target === modal) closeModal();
  });

  const form = modal.querySelector('#form-new-contact') as HTMLFormElement;
  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const nameInput = modal.querySelector('#new-contact-name') as HTMLInputElement;
    const phoneInput = modal.querySelector('#new-contact-phone') as HTMLInputElement;
    const submitBtn = modal.querySelector('#btn-submit-new-contact') as HTMLButtonElement;

    const contactName = nameInput.value.trim();
    const contactPhone = phoneInput.value.trim();
    if (!contactName || !contactPhone) return;

    try {
      submitBtn.disabled = true;
      submitBtn.textContent = 'Iniciando chat...';
      const res = await apiFetch<{ id: number; alreadyExists?: boolean; success?: boolean }>('/api/inbox/conversations', {
        method: 'POST',
        body: JSON.stringify({
          contact_name: contactName,
          contact_handle: contactPhone,
          channel: 'whatsapp',
        }),
      });

      closeModal();
      sub.selectedConversationId = res.id;
      await refreshInbox();
      showSystemToast('Chat Abierto', `Conversación lista con ${contactName}.`, 'success');
    } catch (err) {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Comenzar Chat';
      showSystemToast('Error al iniciar chat', (err as Error).message, 'danger');
    }
  });

  setTimeout(() => {
    (modal.querySelector('#new-contact-name') as HTMLInputElement)?.focus();
  }, 50);
}

// Estado y Reproductor Global Persistente para Notas de Voz de WhatsApp
interface NexusGlobalAudioState {
  audio: HTMLAudioElement;
  currentSrc: string | null;
  currentMessageId: number | null;
  conversationId: number | null;
  senderName: string;
  playbackRate: number;
}

const globalAudioState: NexusGlobalAudioState =
  ((window as any).__nexusGlobalAudio =
    (window as any).__nexusGlobalAudio || {
      audio: new Audio(),
      currentSrc: null,
      currentMessageId: null,
      conversationId: null,
      senderName: '',
      playbackRate: 1,
    });

function formatAudioTime(sec: number): string {
  if (isNaN(sec) || !isFinite(sec)) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

function setupGlobalAudioListeners(): void {
  if ((window as any).__nexusGlobalAudioInitialized) return;
  (window as any).__nexusGlobalAudioInitialized = true;

  const updateUI = () => {
    const audio = globalAudioState.audio;
    const isPlaying = !audio.paused && !audio.ended;
    const dur = audio.duration || 0;
    const cur = audio.currentTime || 0;
    const pct = dur > 0 ? (cur / dur) * 100 : 0;

    // 1. Sincronizar la burbuja de audio en el chat si está en pantalla
    if (globalAudioState.currentMessageId) {
      const bubble = document.querySelector(
        `.chat-msg-row[data-id="${globalAudioState.currentMessageId}"] .wa-audio-bubble`
      );
      if (bubble) {
        const toggleBtn = bubble.querySelector<HTMLButtonElement>('.js-wa-audio-toggle');
        const fill = bubble.querySelector<HTMLElement>('.js-wa-audio-fill');
        const timeLabel = bubble.querySelector<HTMLElement>('.js-wa-audio-time');
        const speedBtn = bubble.querySelector<HTMLButtonElement>('.js-wa-audio-speed');

        if (toggleBtn) {
          toggleBtn.innerHTML = isPlaying ? svgIcon('pause', 16) : svgIcon('play', 16);
        }
        if (fill) fill.style.width = `${pct}%`;
        if (timeLabel) timeLabel.textContent = isPlaying || cur > 0 ? formatAudioTime(cur) : formatAudioTime(dur);
        if (speedBtn) speedBtn.textContent = `${globalAudioState.playbackRate}x`;

        if (isPlaying) {
          bubble.classList.add('playing');
        } else {
          bubble.classList.remove('playing');
        }
      }
    }

    // 2. Sincronizar el reproductor flotante inferior
    const floatingBar = document.getElementById('nexus-floating-audio-bar');
    if (floatingBar) {
      const currentSelectedConvId = (window as any).__nexusCurrentSubState?.selectedConversationId;
      const isOutsideConv = currentSelectedConvId !== globalAudioState.conversationId;
      const bubbleExists = globalAudioState.currentMessageId
        ? Boolean(document.querySelector(`.chat-msg-row[data-id="${globalAudioState.currentMessageId}"]`))
        : false;

      // Se muestra flotante si hay audio activo Y (se cambió de chat O la burbuja no está en el DOM actual)
      const shouldShowFloating = Boolean(globalAudioState.currentSrc) && (isOutsideConv || !bubbleExists);
      if (shouldShowFloating) {
        floatingBar.style.display = 'flex';
        const floatPlayBtn = floatingBar.querySelector<HTMLButtonElement>('.js-floating-audio-toggle');
        const floatSender = floatingBar.querySelector<HTMLElement>('.js-floating-audio-sender');
        const floatFill = floatingBar.querySelector<HTMLElement>('.js-floating-audio-fill');
        const floatTime = floatingBar.querySelector<HTMLElement>('.js-floating-audio-time');
        const floatSpeed = floatingBar.querySelector<HTMLButtonElement>('.js-floating-audio-speed');

        if (floatPlayBtn) {
          floatPlayBtn.innerHTML = isPlaying ? svgIcon('pause', 18) : svgIcon('play', 18);
        }
        if (floatSender) {
          floatSender.innerHTML = `${svgIcon('mic', 13)} <span>${escapeHtml(globalAudioState.senderName || 'Nota de voz')}</span>`;
        }
        if (floatFill) floatFill.style.width = `${pct}%`;
        if (floatTime) floatTime.textContent = `${formatAudioTime(cur)} / ${formatAudioTime(dur)}`;
        if (floatSpeed) floatSpeed.textContent = `${globalAudioState.playbackRate}x`;
      } else {
        floatingBar.style.display = 'none';
      }
    }
  };

  const a = globalAudioState.audio;
  a.addEventListener('timeupdate', updateUI);
  a.addEventListener('play', updateUI);
  a.addEventListener('pause', updateUI);
  a.addEventListener('ended', () => {
    updateUI();
    const floatingBar = document.getElementById('nexus-floating-audio-bar');
    if (floatingBar) floatingBar.style.display = 'none';
    globalAudioState.currentSrc = null;
    globalAudioState.currentMessageId = null;
  });
  a.addEventListener('loadedmetadata', updateUI);
}

function ensureFloatingAudioBar(callbacks: {
  sub: OmnichannelSubState;
  rerender: () => void;
}): void {
  (window as any).__nexusCurrentSubState = callbacks.sub;
  (window as any).__nexusCurrentRerender = callbacks.rerender;
  setupGlobalAudioListeners();

  let bar = document.getElementById('nexus-floating-audio-bar');
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'nexus-floating-audio-bar';
    bar.className = 'nexus-floating-audio-bar';
    bar.style.display = 'none';
    bar.innerHTML = `
      <button type="button" class="nexus-floating-audio-play-btn js-floating-audio-toggle" title="Reproducir / Pausar">
        ${svgIcon('play', 18)}
      </button>
      <div class="nexus-floating-audio-info">
        <div class="nexus-floating-audio-sender js-floating-audio-sender" style="cursor:pointer;" title="Haga clic para ir a esta conversación">
          ${svgIcon('mic', 13)} <span>Nota de voz</span>
        </div>
        <div class="nexus-floating-audio-track js-floating-audio-track">
          <div class="nexus-floating-audio-fill js-floating-audio-fill"></div>
        </div>
        <div class="nexus-floating-audio-meta">
          <span class="js-floating-audio-time">0:00 / 0:00</span>
          <button type="button" class="nexus-floating-audio-speed js-floating-audio-speed" title="Velocidad (1x, 1.5x, 2x)">1x</button>
        </div>
      </div>
      <button type="button" class="nexus-floating-audio-close js-floating-audio-close" title="Cerrar reproductor">
        ${svgIcon('close', 16)}
      </button>
    `;
    document.body.appendChild(bar);

    bar.querySelector('.js-floating-audio-toggle')?.addEventListener('click', (e) => {
      e.stopPropagation();
      const a = globalAudioState.audio;
      if (a.paused) {
        a.play().catch(() => {});
      } else {
        a.pause();
      }
    });

    bar.querySelector('.js-floating-audio-track')?.addEventListener('click', (e: any) => {
      e.stopPropagation();
      const track = bar?.querySelector('.js-floating-audio-track') as HTMLElement;
      if (!track) return;
      const rect = track.getBoundingClientRect();
      const clickX = e.clientX - rect.left;
      const pct = Math.max(0, Math.min(1, clickX / rect.width));
      if (globalAudioState.audio.duration) {
        globalAudioState.audio.currentTime = pct * globalAudioState.audio.duration;
      }
    });

    bar.querySelector('.js-floating-audio-speed')?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (globalAudioState.playbackRate === 1) {
        globalAudioState.playbackRate = 1.5;
      } else if (globalAudioState.playbackRate === 1.5) {
        globalAudioState.playbackRate = 2;
      } else {
        globalAudioState.playbackRate = 1;
      }
      globalAudioState.audio.playbackRate = globalAudioState.playbackRate;
      const btn = bar?.querySelector('.js-floating-audio-speed');
      if (btn) btn.textContent = `${globalAudioState.playbackRate}x`;
    });

    bar.querySelector('.js-floating-audio-close')?.addEventListener('click', (e) => {
      e.stopPropagation();
      globalAudioState.audio.pause();
      globalAudioState.currentSrc = null;
      globalAudioState.currentMessageId = null;
      if (bar) bar.style.display = 'none';
    });

    bar.querySelector('.js-floating-audio-sender')?.addEventListener('click', (e) => {
      e.stopPropagation();
      const subState = (window as any).__nexusCurrentSubState as OmnichannelSubState | undefined;
      const rerenderFn = (window as any).__nexusCurrentRerender as (() => void) | undefined;
      if (globalAudioState.conversationId && subState && rerenderFn) {
        if (subState.selectedConversationId !== globalAudioState.conversationId) {
          subState.selectedConversationId = globalAudioState.conversationId;
          rerenderFn();
        }
      }
    });
  }
}

function initWhatsAppAudioPlayers(
  container: HTMLElement | Document = document,
  sub?: OmnichannelSubState
): void {
  setupGlobalAudioListeners();

  const bubbles = container.querySelectorAll<HTMLElement>('.wa-audio-bubble');
  bubbles.forEach((bubble) => {
    const row = bubble.closest('.chat-msg-row') as HTMLElement | null;
    const msgId = row ? Number(row.getAttribute('data-id')) : 0;
    const sender = row?.getAttribute('data-sender') || 'Nota de voz';
    const audioSrc = bubble.getAttribute('data-audio-src') || row?.getAttribute('data-media-url') || '';

    const playBtn = bubble.querySelector<HTMLButtonElement>('.js-wa-audio-toggle');
    const fill = bubble.querySelector<HTMLElement>('.js-wa-audio-fill');
    const track = bubble.querySelector<HTMLElement>('.js-wa-audio-track');
    const timeLabel = bubble.querySelector<HTMLElement>('.js-wa-audio-time');
    const speedBtn = bubble.querySelector<HTMLButtonElement>('.js-wa-audio-speed');

    if (!playBtn || !audioSrc) return;

    // Sincronizar estado visual si coincide con el audio global actualmente cargado
    if (globalAudioState.currentMessageId === msgId && globalAudioState.currentSrc === audioSrc) {
      const a = globalAudioState.audio;
      const isPlaying = !a.paused && !a.ended;
      playBtn.innerHTML = isPlaying ? svgIcon('pause', 16) : svgIcon('play', 16);
      if (isPlaying) bubble.classList.add('playing');
      const dur = a.duration || 0;
      const cur = a.currentTime || 0;
      const pct = dur > 0 ? (cur / dur) * 100 : 0;
      if (fill) fill.style.width = `${pct}%`;
      if (timeLabel) timeLabel.textContent = isPlaying || cur > 0 ? formatAudioTime(cur) : formatAudioTime(dur);
      if (speedBtn) speedBtn.textContent = `${globalAudioState.playbackRate}x`;
    }

    playBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const a = globalAudioState.audio;
      if (globalAudioState.currentSrc === audioSrc) {
        if (a.paused) {
          a.play().catch(() => {});
        } else {
          a.pause();
        }
      } else {
        a.pause();
        globalAudioState.currentSrc = audioSrc;
        globalAudioState.currentMessageId = msgId;
        globalAudioState.conversationId = sub?.selectedConversationId || null;
        globalAudioState.senderName = sender;
        a.src = audioSrc;
        a.playbackRate = globalAudioState.playbackRate;
        a.play().catch(() => {});
      }
    });

    track?.addEventListener('click', (e: MouseEvent) => {
      e.stopPropagation();
      const a = globalAudioState.audio;
      if (globalAudioState.currentSrc !== audioSrc) {
        a.pause();
        globalAudioState.currentSrc = audioSrc;
        globalAudioState.currentMessageId = msgId;
        globalAudioState.conversationId = sub?.selectedConversationId || null;
        globalAudioState.senderName = sender;
        a.src = audioSrc;
        a.playbackRate = globalAudioState.playbackRate;
      }
      const rect = track.getBoundingClientRect();
      const clickX = e.clientX - rect.left;
      const pct = Math.max(0, Math.min(1, clickX / rect.width));
      if (a.duration) {
        a.currentTime = pct * a.duration;
      }
      if (a.paused) {
        a.play().catch(() => {});
      }
    });

    speedBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (globalAudioState.playbackRate === 1) {
        globalAudioState.playbackRate = 1.5;
      } else if (globalAudioState.playbackRate === 1.5) {
        globalAudioState.playbackRate = 2;
      } else {
        globalAudioState.playbackRate = 1;
      }
      globalAudioState.audio.playbackRate = globalAudioState.playbackRate;
      speedBtn.textContent = `${globalAudioState.playbackRate}x`;
    });
  });
}

export function openEditMessageModal(options: {
  messageId: number;
  currentBody: string;
  sub: OmnichannelSubState;
  apiFetch: <T = any>(url: string, options?: RequestInit) => Promise<T>;
  refreshInbox: () => Promise<void>;
}): void {
  const { messageId, currentBody, apiFetch, refreshInbox } = options;
  document.getElementById('inbox-edit-msg-modal')?.remove();

  const modal = document.createElement('div');
  modal.id = 'inbox-edit-msg-modal';
  modal.className = 'system-confirm-overlay';
  modal.innerHTML = `
    <div class="system-confirm-card" style="max-width:480px;text-align:left;">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:1rem;">
        <h3 style="margin:0;font-size:1.1rem;font-weight:700;display:flex;align-items:center;gap:0.5rem;color:var(--text-primary);">
          <span style="color:#10b981;display:inline-flex;">${svgIcon('edit', 18)}</span>
          <span>Editar Mensaje</span>
        </h3>
        <button type="button" class="btn btn-secondary btn-sm" id="btn-close-edit-modal" style="padding:0.25rem 0.5rem;" title="Cerrar">
          ${svgIcon('close', 15)}
        </button>
      </div>

      <form id="form-edit-message" style="display:flex;flex-direction:column;gap:0.95rem;">
        <div class="form-group" style="display:flex;flex-direction:column;gap:0.35rem;">
          <label class="form-label" for="edit-message-text" style="font-weight:600;font-size:0.86rem;color:var(--text-primary);">Contenido del Mensaje</label>
          <textarea id="edit-message-text" class="form-control" rows="4" style="resize:vertical;font-size:0.92rem;line-height:1.45;" required>${escapeHtml(currentBody)}</textarea>
          <span class="form-hint" style="font-size:0.75rem;color:var(--text-muted);">Al guardar, el mensaje mostrará el distintivo "(editado)" junto a la hora.</span>
        </div>

        <div style="display:flex;justify-content:flex-end;gap:0.6rem;margin-top:0.4rem;">
          <button type="button" class="btn btn-secondary btn-sm" id="btn-cancel-edit">Cancelar</button>
          <button type="submit" class="btn btn-primary btn-sm" id="btn-submit-edit">
            ${svgIcon('check', 14)}
            <span>Guardar Cambios</span>
          </button>
        </div>
      </form>
    </div>
  `;

  document.body.appendChild(modal);

  const textarea = modal.querySelector('#edit-message-text') as HTMLTextAreaElement;
  setTimeout(() => {
    if (textarea) {
      textarea.focus();
      textarea.setSelectionRange(textarea.value.length, textarea.value.length);
    }
  }, 60);

  const closeModal = () => modal.remove();
  modal.querySelector('#btn-close-edit-modal')?.addEventListener('click', closeModal);
  modal.querySelector('#btn-cancel-edit')?.addEventListener('click', closeModal);
  modal.addEventListener('click', (e) => {
    if (e.target === modal) closeModal();
  });

  const form = modal.querySelector('#form-edit-message') as HTMLFormElement;
  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const newBody = textarea.value.trim();
    if (!newBody) return;

    const submitBtn = modal.querySelector('#btn-submit-edit') as HTMLButtonElement;
    submitBtn.disabled = true;
    submitBtn.textContent = 'Guardando...';

    try {
      await apiFetch(`/api/inbox/messages/${messageId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ body: newBody }),
      });
      closeModal();
      await refreshInbox();
      showSystemToast('Mensaje editado', 'El mensaje fue actualizado correctamente.', 'success');
    } catch (err: any) {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Guardar Cambios';
      showSystemToast('Error al editar', err.message || 'No se pudo editar el mensaje', 'danger');
    }
  });
}

export function bindOmnichannelInboxEvents(callbacks: {
  sub: OmnichannelSubState;
  apiFetch: <T = any>(url: string, options?: RequestInit) => Promise<T>;
  refreshInbox: () => Promise<void>;
  goToConnectionsTab: () => void;
  rerender: () => void;
}): void {
  const { sub, apiFetch, refreshInbox, goToConnectionsTab, rerender } = callbacks;

  clearLiveTimers();
  scrollLatestChatMessageIntoView();
  ensureFloatingAudioBar({ sub, rerender });
  initWhatsAppAudioPlayers(document, sub);

  if (sub.selectedConversationId && sub.messages && sub.messages.length > 0) {
    conversationMessagesCache.set(sub.selectedConversationId, sub.messages);
  }

  // Botón para volver a la lista en responsive móvil estilo WhatsApp
  document.querySelectorAll('.js-chat-back-to-list').forEach((btn) => {
    btn.addEventListener('click', () => {
      sub.selectedConversationId = null;
      rerender();
    });
  });

  const applyQuickReplyToComposer = (qr: QuickReplyItem) => {
    const composer = document.getElementById('chat-composer-input') as HTMLTextAreaElement | null;
    const popover = document.getElementById('slash-command-popover') as HTMLElement | null;
    if (popover) popover.style.display = 'none';

    if (qr.media_type && qr.media_type !== 'none' && qr.media_url) {
      sub.pendingAttachment = {
        media_type: qr.media_type,
        media_url: qr.media_url,
        media_filename: qr.media_filename || `${qr.shortcut}`,
        media_mimetype: qr.media_mimetype || 'application/octet-stream',
      };
      rerender();
      const updatedInput = document.getElementById('chat-composer-input') as HTMLTextAreaElement | null;
      if (updatedInput) {
        updatedInput.value = qr.body;
        updatedInput.focus();
      }
    } else {
      if (composer) {
        composer.value = qr.body;
        composer.focus();
      }
    }
  };

  // Motor en Tiempo Real (SSE) + Sincronización Incremental + Respaldo cada 30s
  if (maxKnownMessageId === 0 && sub.messages.length > 0) {
    maxKnownMessageId = sub.messages.reduce((max, m) => Math.max(max, m.id), 0);
  }

  const preserveFocusRerender = () => {
    const activeEl = document.activeElement;
    const isTyping =
      activeEl &&
      (activeEl.id === 'inbox-search-input' ||
        activeEl.id === 'chat-composer-input' ||
        activeEl.id === 'new-conv-note-input');
    const wasFocused = activeEl?.id === 'chat-composer-input';
    const draft =
      (document.getElementById('chat-composer-input') as HTMLTextAreaElement | null)?.value || '';
    const selStart =
      (document.getElementById('chat-composer-input') as HTMLTextAreaElement | null)?.selectionStart ??
      draft.length;
    const selEnd =
      (document.getElementById('chat-composer-input') as HTMLTextAreaElement | null)?.selectionEnd ??
      draft.length;

    rerender();

    const newComposer = document.getElementById('chat-composer-input') as HTMLTextAreaElement | null;
    if (newComposer) {
      if (draft) newComposer.value = draft;
      if (wasFocused || isTyping) {
        newComposer.focus();
        try {
          newComposer.setSelectionRange(selStart, selEnd);
        } catch {}
      }
    }
  };

  const patchConversationItemInDom = (conv: OmnichannelConversation) => {
    const listEl = document.getElementById('inbox-conversations-list');
    if (!listEl) return;
    const existingBtn = listEl.querySelector(`.js-select-conv[data-conv-id="${conv.id}"]`) as HTMLElement | null;
    if (!existingBtn) {
      preserveFocusRerender();
      return;
    }
    // Mover al tope de la lista y actualizar texto, hora y badge sin destruir el resto
    if (listEl.firstElementChild !== existingBtn) {
      listEl.prepend(existingBtn);
    }
    const timeEl = existingBtn.querySelector('span[style*="font-size:0.7rem"]');
    if (timeEl) timeEl.textContent = conv.last_message_time;
    const textEl = existingBtn.querySelector('p');
    if (textEl) textEl.textContent = conv.last_message_text;

    const metaRow = existingBtn.querySelector('.conv-tags-inline')?.parentElement;
    if (metaRow) {
      const oldBadge = metaRow.querySelector('.js-conv-unread-badge, span[style*="border-radius:99px"]');
      if (conv.unread_count > 0) {
        if (oldBadge) {
          oldBadge.textContent = String(conv.unread_count);
        } else {
          metaRow.insertAdjacentHTML(
            'beforeend',
            `<span class="js-conv-unread-badge" style="background:var(--btn-bg);color:var(--btn-text);font-size:0.66rem;font-weight:700;padding:0.06rem 0.42rem;border-radius:99px;flex:none;">${conv.unread_count}</span>`
          );
        }
      } else if (oldBadge) {
        oldBadge.remove();
      }
    }
  };

  const upsertLocalConversation = (incomingConv?: OmnichannelConversation | null, msg?: OmnichannelMessage) => {
    if (!incomingConv && !msg) return null;
    const targetId = incomingConv?.id || msg?.conversation_id;
    if (!targetId) return null;
    const idx = sub.conversations.findIndex((c) => c.id === targetId);
    let updatedConv: OmnichannelConversation;
    if (idx !== -1) {
      updatedConv = {
        ...sub.conversations[idx],
        ...(incomingConv || {}),
      };
      if (msg && !incomingConv) {
        updatedConv.last_message_text = msg.body;
        updatedConv.last_message_time = msg.time_label;
        if (msg.sender_type === 'contact' && sub.selectedConversationId !== targetId) {
          updatedConv.unread_count = (updatedConv.unread_count || 0) + 1;
        }
      }
      if (sub.selectedConversationId === targetId) {
        updatedConv.unread_count = 0;
      }
      sub.conversations.splice(idx, 1);
      sub.conversations.unshift(updatedConv);
    } else if (incomingConv) {
      updatedConv = {
        ...incomingConv,
        unread_count: sub.selectedConversationId === targetId ? 0 : incomingConv.unread_count,
      };
      sub.conversations.unshift(updatedConv);
    } else {
      return null;
    }
    return updatedConv;
  };

  const syncIncrementalChanges = async () => {
    if (!document.querySelector('.inbox-workspace-100vh')) return;
    try {
      const qs = new URLSearchParams();
      qs.set('since_message_id', String(maxKnownMessageId));
      if (sub.selectedConversationId) qs.set('active_conv_id', String(sub.selectedConversationId));
      const diff = await apiFetch<{
        conversations: OmnichannelConversation[];
        newMessages: OmnichannelMessage[];
      }>(`/api/inbox/changes?${qs.toString()}`);

      let changed = false;
      if (diff.conversations.length !== sub.conversations.length) {
        changed = true;
      } else {
        for (let i = 0; i < diff.conversations.length; i++) {
          const a = diff.conversations[i];
          const b = sub.conversations[i];
          if (
            !b ||
            a.id !== b.id ||
            a.last_message_text !== b.last_message_text ||
            a.last_message_time !== b.last_message_time ||
            a.unread_count !== b.unread_count ||
            a.bot_enabled !== b.bot_enabled
          ) {
            changed = true;
            break;
          }
        }
      }
      sub.conversations = diff.conversations;

      if (diff.newMessages.length > 0) {
        maxKnownMessageId = Math.max(
          maxKnownMessageId,
          diff.newMessages.reduce((m, x) => Math.max(m, x.id), 0)
        );
        const activeNew = sub.selectedConversationId
          ? diff.newMessages.filter((m) => m.conversation_id === sub.selectedConversationId)
          : [];
        if (activeNew.length > 0) {
          for (const m of activeNew) {
            if (!sub.messages.some((x) => x.id === m.id)) {
              sub.messages.push(m);
              changed = true;
            }
          }
          if (sub.selectedConversationId) {
            conversationMessagesCache.set(sub.selectedConversationId, [...sub.messages]);
          }
        }
        const contactMsgs = diff.newMessages.filter((m) => m.sender_type === 'contact');
        if (contactMsgs.length > 0) {
          const newest = contactMsgs[contactMsgs.length - 1];
          triggerNewMessageNotification(newest.sender_name, newest.body);
        }
      }

      if (changed) {
        preserveFocusRerender();
      }
    } catch {
      // Ignorar errores temporales de red
    }
  };

  const token = localStorage.getItem('nexus_crm_token');
  if (token && typeof EventSource !== 'undefined') {
    const sseUrl = `/api/inbox/events?token=${encodeURIComponent(token)}`;
    const es = new EventSource(sseUrl);
    activeInboxEventSource = es;
    let sseHasOpenedOnce = false;

    es.addEventListener('connected', () => {
      if (sseHasOpenedOnce) {
        syncIncrementalChanges();
      }
      sseHasOpenedOnce = true;
    });

    es.addEventListener('storage.updated', (ev: MessageEvent) => {
      try {
        const data = JSON.parse(ev.data);
        if (data?.storage) {
          window.dispatchEvent(new CustomEvent('crm:storage-updated', { detail: data.storage }));
        }
      } catch {
        // ignore
      }
    });

    es.addEventListener('message.new', (ev: MessageEvent) => {
      if (!document.querySelector('.inbox-workspace-100vh')) {
        clearLiveTimers();
        return;
      }
      try {
        const data = JSON.parse(ev.data) as {
          conversationId: number;
          message: OmnichannelMessage;
          conversation?: OmnichannelConversation | null;
        };
        const msg = data.message;
        if (!msg) return;

        maxKnownMessageId = Math.max(maxKnownMessageId, msg.id);
        const updatedConv = upsertLocalConversation(data.conversation, msg);
        if (updatedConv) {
          patchConversationItemInDom(updatedConv);
        }

        const isActiveConv = sub.selectedConversationId === msg.conversation_id;
        if (isActiveConv) {
          if (!sub.messages.some((m) => m.id === msg.id)) {
            sub.messages.push(msg);
            conversationMessagesCache.set(msg.conversation_id, [...sub.messages]);

            const scroller = document.getElementById('chat-messages-scroller');
            if (scroller) {
              const wasNearBottom =
                scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 160;
              scroller.querySelector('.latest-target')?.classList.remove('latest-target');
              scroller.insertAdjacentHTML(
                'beforeend',
                renderSingleMessageHtml(msg, true, sub.lastSentMessageId)
              );
              initWhatsAppAudioPlayers(scroller, sub);
              hydrateLinkPreviews().catch(() => {});
              if (wasNearBottom || msg.sender_type !== 'contact') {
                scroller.scrollTop = scroller.scrollHeight;
              }
            } else {
              preserveFocusRerender();
            }
          }
          if (msg.sender_type === 'contact') {
            if (document.visibilityState === 'hidden') {
              triggerNewMessageNotification(msg.sender_name, msg.body);
            }
            apiFetch(`/api/inbox/conversations/${msg.conversation_id}/read`, { method: 'POST' }).catch(() => {});
          }
        } else if (msg.sender_type === 'contact') {
          triggerNewMessageNotification(msg.sender_name, msg.body);
          showSystemToast(
            `Mensaje de ${msg.sender_name}`,
            msg.body || 'Nuevo archivo o nota de voz recibido.',
            'info'
          );
        }
      } catch {
        // Ignorar evento malformado
      }
    });

    es.addEventListener('message.status', (ev: MessageEvent) => {
      try {
        const data = JSON.parse(ev.data) as {
          messageId: number;
          conversationId: number;
          deliveryStatus?: 'sent' | 'delivered' | 'read';
          delivery_status?: 'sent' | 'delivered' | 'read';
        };
        const resolved = data.deliveryStatus || data.delivery_status;
        if (!resolved) return;
        const msg = sub.messages.find((m) => m.id === data.messageId);
        if (msg) {
          msg.delivery_status = resolved;
        }
        const cached = conversationMessagesCache.get(data.conversationId);
        if (cached) {
          const cm = cached.find((m) => m.id === data.messageId);
          if (cm) cm.delivery_status = resolved;
        }
        const checkEl = document.querySelector(`[data-delivery-checks="${data.messageId}"]`);
        if (checkEl) {
          checkEl.outerHTML = renderDeliveryChecks(resolved, data.messageId);
        }
      } catch {}
    });

    es.addEventListener('message.edited', (ev: MessageEvent) => {
      try {
        const data = JSON.parse(ev.data) as { conversationId: number; message: OmnichannelMessage };
        const idx = sub.messages.findIndex((m) => m.id === data.message.id);
        if (idx !== -1) {
          sub.messages[idx] = data.message;
          if (sub.selectedConversationId === data.conversationId) {
            conversationMessagesCache.set(data.conversationId, [...sub.messages]);
            preserveFocusRerender();
          }
        }
      } catch {}
    });

    es.addEventListener('message.deleted', (ev: MessageEvent) => {
      try {
        const data = JSON.parse(ev.data) as {
          conversationId: number;
          messageId: number;
          permanent: boolean;
        };
        if (data.permanent) {
          sub.messages = sub.messages.filter((m) => m.id !== data.messageId);
        } else {
          const m = sub.messages.find((x) => x.id === data.messageId);
          if (m) {
            m.is_deleted = true;
            m.body = '🚫 Este mensaje fue eliminado';
            m.media_type = 'none';
            m.media_url = '';
          }
        }
        if (sub.selectedConversationId === data.conversationId) {
          conversationMessagesCache.set(data.conversationId, [...sub.messages]);
          preserveFocusRerender();
        }
      } catch {}
    });

    es.addEventListener('conversation.update', (ev: MessageEvent) => {
      try {
        const data = JSON.parse(ev.data) as {
          conversationId?: number;
          unreadCount?: number;
          bot_enabled?: boolean;
          conversation?: OmnichannelConversation | null;
        };
        const targetId = data.conversationId || data.conversation?.id;
        if (!targetId) return;
        const conv = sub.conversations.find((c) => c.id === targetId);
        if (conv) {
          if (data.conversation) Object.assign(conv, data.conversation);
          if (data.unreadCount !== undefined) conv.unread_count = data.unreadCount;
          if (data.bot_enabled !== undefined) conv.bot_enabled = data.bot_enabled;
          patchConversationItemInDom(conv);

          // Actualizar botón Bot Activo / Bot Pausado en vivo sin parpadear
          if (data.bot_enabled !== undefined && sub.selectedConversationId === targetId) {
            const botBtn = document.getElementById('btn-toggle-conv-bot');
            if (botBtn) {
              const isOn = data.bot_enabled !== false;
              botBtn.setAttribute('data-bot-enabled', isOn ? '1' : '0');
              botBtn.classList.toggle('is-on', isOn);
              botBtn.classList.toggle('is-paused', !isOn);
              const lbl = botBtn.querySelector('.chat-btn-label-desktop');
              if (lbl) lbl.textContent = isOn ? 'Bot Activo' : 'Bot Pausado';
            }
          }
        } else if (data.conversation) {
          sub.conversations.unshift(data.conversation);
          preserveFocusRerender();
        }
      } catch {}
    });

    es.addEventListener('wa.sync', (ev: MessageEvent) => {
      try {
        const st = JSON.parse(ev.data) as WaSyncStatus;
        sub.waSync = st;
        const bannerEl = document.getElementById('wa-sync-banner');
        if (!bannerEl && st.active) {
          preserveFocusRerender();
        } else if (bannerEl && st.active) {
          const { pct, detail, title } = waSyncProgress(st);
          const titleEl = document.getElementById('wa-sync-title');
          const detailEl = document.getElementById('wa-sync-detail');
          const fillEl = document.getElementById('wa-sync-bar-fill');
          if (titleEl) titleEl.textContent = title;
          if (detailEl) detailEl.textContent = detail;
          if (fillEl) fillEl.style.width = `${pct}%`;
        }
      } catch {}
    });

    es.addEventListener('inbox.refresh', async () => {
      await refreshInbox();
    });

    // Respaldo de tiempo real: si SSE se desconecta momentáneamente detrás de un proxy, sincroniza cada 3.5s
    if (activeInboxPollTimer !== null) {
      window.clearInterval(activeInboxPollTimer);
    }
    activeInboxPollTimer = window.setInterval(() => {
      if (!document.querySelector('.inbox-workspace-100vh')) {
        clearLiveTimers();
        return;
      }
      if (!activeInboxEventSource || activeInboxEventSource.readyState !== EventSource.OPEN) {
        syncIncrementalChanges();
      }
    }, 3500);
  }

  activeVisibilityHandler = () => {
    if (document.visibilityState === 'visible') {
      syncIncrementalChanges();
    }
  };
  document.addEventListener('visibilitychange', activeVisibilityHandler);

  // Polling de respaldo ligero cada 30s (solo si la pestaña está visible)
  activeInboxPollTimer = window.setInterval(async () => {
    if (!document.querySelector('.inbox-workspace-100vh')) {
      clearLiveTimers();
      return;
    }
    if (document.visibilityState === 'hidden') return;
    await syncIncrementalChanges();
  }, 30000);

  // Menú Desplegable de Opciones en PC
  const pcDropdown = document.getElementById('inbox-pc-dropdown-menu');
  document.getElementById('btn-inbox-pc-menu')?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (pcDropdown) {
      pcDropdown.style.display = pcDropdown.style.display === 'flex' ? 'none' : 'flex';
    }
  });
  document.addEventListener('click', () => {
    if (pcDropdown) pcDropdown.style.display = 'none';
  });

  // Botón Flotante (FAB) y Bottom Sheet en Móvil
  const mobileSheet = document.getElementById('inbox-mobile-sheet-overlay');
  document.getElementById('btn-inbox-mobile-fab')?.addEventListener('click', () => {
    if (mobileSheet) mobileSheet.style.display = 'flex';
  });
  document.getElementById('btn-close-mobile-sheet')?.addEventListener('click', () => {
    if (mobileSheet) mobileSheet.style.display = 'none';
  });
  mobileSheet?.addEventListener('click', (e) => {
    if (e.target === mobileSheet) mobileSheet.style.display = 'none';
  });

  // 1. Opción Sincronizar WhatsApp (PC y Móvil)
  document.querySelectorAll('.js-opt-sync-wa').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (pcDropdown) pcDropdown.style.display = 'none';
      if (mobileSheet) mobileSheet.style.display = 'none';
      try {
        const res = await apiFetch<{
          synced: boolean;
          message: string;
        }>('/api/inbox/sync-whatsapp', { method: 'POST' });
        await refreshInbox();
        showSystemToast(
          res.synced ? 'Chats Sincronizados' : 'Estado de Sincronización',
          res.message,
          res.synced ? 'success' : 'info'
        );
      } catch (err) {
        showSystemToast('Error al sincronizar WhatsApp', (err as Error).message, 'danger');
      }
    });
  });

  // Opción Sincronizar Instagram Direct (PC y Móvil)
  document.querySelectorAll('.js-opt-sync-ig').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (pcDropdown) pcDropdown.style.display = 'none';
      if (mobileSheet) mobileSheet.style.display = 'none';
      try {
        const res = await apiFetch<{
          synced: boolean;
          syncedConversations: number;
          syncedMessages: number;
          message?: string;
          error?: string;
        }>('/api/inbox/sync-instagram', { method: 'POST' });
        await refreshInbox();
        showSystemToast(
          res.synced ? 'Instagram Sincronizado' : 'Aviso de Instagram Direct',
          res.message || (res.synced ? `Se sincronizaron ${res.syncedConversations} chats de Instagram.` : 'No se recibieron mensajes.'),
          res.synced ? 'success' : 'info'
        );
      } catch (err) {
        showSystemToast('Error al sincronizar Instagram', (err as Error).message, 'danger');
      }
    });
  });

  // Opción Sincronizar Todas las Redes (PC y Móvil)
  document.querySelectorAll('.js-opt-sync-all').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (pcDropdown) pcDropdown.style.display = 'none';
      if (mobileSheet) mobileSheet.style.display = 'none';
      try {
        await apiFetch('/api/inbox/sync-all', { method: 'POST' });
        await refreshInbox();
        showSystemToast(
          'Redes Sincronizadas',
          'Se sincronizaron todas las redes conectadas (WhatsApp, Instagram, Facebook).',
          'success'
        );
      } catch (err) {
        showSystemToast('Error al sincronizar redes', (err as Error).message, 'danger');
      }
    });
  });

  // Opción Sincronizar Facebook (PC y Móvil)
  document.querySelectorAll('.js-opt-sync-fb').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (pcDropdown) pcDropdown.style.display = 'none';
      if (mobileSheet) mobileSheet.style.display = 'none';
      try {
        const res = await apiFetch<{
          synced: boolean;
          syncedConversations: number;
          syncedMessages: number;
        }>('/api/inbox/sync-facebook', { method: 'POST' });
        await refreshInbox();
        showSystemToast(
          'Facebook Sincronizado',
          `Se descargaron ${res.syncedConversations} chats y ${res.syncedMessages} mensajes de tu página de Facebook.`,
          'success'
        );
      } catch (err) {
        showSystemToast('Error al sincronizar Facebook', (err as Error).message, 'danger');
      }
    });
  });

  // Botón para saltar a la pestaña de Conexiones
  document.querySelectorAll('.js-goto-connections').forEach((btn) => {
    btn.addEventListener('click', () => {
      goToConnectionsTab();
    });
  });

  // 2. Opción Respuestas Rápidas (PC y Móvil)
  document.querySelectorAll('.js-opt-quick-replies').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (pcDropdown) pcDropdown.style.display = 'none';
      if (mobileSheet) mobileSheet.style.display = 'none';
      openQuickRepliesManagerModal({ sub, apiFetch, refreshInbox, onSelect: applyQuickReplyToComposer });
    });
  });

  // 3. Opción Etiquetas (PC y Móvil)
  document.querySelectorAll('.js-opt-tags').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (pcDropdown) pcDropdown.style.display = 'none';
      if (mobileSheet) mobileSheet.style.display = 'none';
      openTagsManagerModal({ sub, apiFetch, refreshInbox });
    });
  });

  // 4. Opción Mensaje Masivo (PC y Móvil)
  const openBroadcastCampaignModal = async () => {
    const conn = sub.connections || ({} as any);
    if (conn?.wa_active_mode !== 'api') {
      const switchNow = await showSystemConfirmModal({
        title: 'Mensajes Masivos requiere WhatsApp Cloud API',
        description:
          'Actualmente WhatsApp está configurado en modo "Servidor QR Interno". ¿Desea ir a la pestaña Conexiones para activar el modo WhatsApp Cloud API oficial?',
        confirmLabel: 'Ir a Conexiones',
        cancelLabel: 'Cancelar',
      });
      if (switchNow) {
        goToConnectionsTab();
      }
      return;
    }

    const dialog = document.getElementById('global-form-dialog') as HTMLDialogElement | null;
    if (!dialog) return;

    dialog.innerHTML = `
      <form id="broadcast-modal-form" class="crm-form-modal-surface">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:1rem;">
          <div>
            <h3 id="form-dialog-title" style="font-size:1.18rem;display:flex;align-items:center;gap:0.5rem;">
              ${svgIcon('megaphone', 18)}
              <span>Campaña de Mensajes Masivos (WhatsApp Cloud API)</span>
            </h3>
            <p style="font-size:0.8rem;color:var(--text-muted);">
              Se enviará simultáneamente a todos los contactos de WhatsApp mediante su conexión oficial Cloud API.
            </p>
          </div>
          <button type="button" class="btn btn-secondary btn-sm" id="close-broadcast-modal">
            ${svgIcon('close', 16)}
          </button>
        </div>

        <div class="form-group" style="margin-bottom:1.25rem;">
          <label class="form-label" for="broadcast-message-text">Contenido de la Plantilla / Mensaje Masivo *</label>
          <textarea id="broadcast-message-text" class="form-control" rows="4" required>Hola, le saludamos desde nuestro canal oficial. Tenemos una promoción corporativa especial disponible esta semana para su empresa.</textarea>
        </div>

        <div style="display:flex;justify-content:flex-end;gap:0.65rem;">
          <button type="button" class="btn btn-secondary" id="cancel-broadcast-modal">Cancelar</button>
          <button type="submit" class="btn btn-primary">
            ${svgIcon('send', 15)}
            <span>Disparar Envío Masivo Ahora</span>
          </button>
        </div>
      </form>
    `;

    const close = () => dialog.close();
    dialog.querySelector('#close-broadcast-modal')?.addEventListener('click', close);
    dialog.querySelector('#cancel-broadcast-modal')?.addEventListener('click', close);

    dialog.querySelector('#broadcast-modal-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const text = (dialog.querySelector('#broadcast-message-text') as HTMLTextAreaElement).value.trim();
      try {
        const res = await apiFetch<{ sentCount: number }>('/api/inbox/whatsapp-broadcast', {
          method: 'POST',
          body: JSON.stringify({ messageText: text }),
        });
        close();
        await refreshInbox();
        showSystemToast(
          'Difusión enviada',
          `Mensaje masivo enviado a ${res.sentCount} contactos por WhatsApp Cloud API.`,
          'success'
        );
      } catch (err) {
        showSystemToast('Error en difusión masiva', (err as Error).message, 'danger');
      }
    });

    dialog.showModal();
  };

  document.querySelectorAll('.js-opt-broadcast').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (pcDropdown) pcDropdown.style.display = 'none';
      if (mobileSheet) mobileSheet.style.display = 'none';
      await openBroadcastCampaignModal();
    });
  });

  // Filtro por canal
  document.querySelectorAll('.js-filter-channel').forEach((btn) => {
    btn.addEventListener('click', () => {
      sub.channelFilter = (btn.getAttribute('data-channel') as any) || 'all';
      rerender();
    });
  });

  // Filtro por etiqueta minimalista
  document.querySelectorAll('.js-filter-tag').forEach((pill) => {
    pill.addEventListener('click', () => {
      const tag = pill.getAttribute('data-tag') || '';
      sub.tagFilter = sub.tagFilter === tag ? '' : tag;
      rerender();
    });
  });

  // Búsqueda
  const searchInput = document.getElementById('inbox-search-input') as HTMLInputElement | null;
  searchInput?.addEventListener('input', () => {
    sub.searchQuery = searchInput.value;
    rerender();
    const el = document.getElementById('inbox-search-input') as HTMLInputElement | null;
    if (el) {
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    }
  });

  // Seleccionar conversación con respuesta inmediata (0ms de latencia)
  document.querySelectorAll('.js-select-conv').forEach((btn) => {
    btn.addEventListener('click', () => {
      const convId = Number(btn.getAttribute('data-conv-id'));
      if (sub.selectedConversationId === convId) return;

      sub.selectedConversationId = convId;

      // Limpiar badge no leído de forma optimista en la memoria local
      const conv = sub.conversations.find((c) => c.id === convId);
      if (conv) conv.unread_count = 0;

      // Si ya tenemos los mensajes en caché, renderizar de inmediato (0ms)
      if (conversationMessagesCache.has(convId)) {
        sub.messages = conversationMessagesCache.get(convId)!;
        rerender();
      } else {
        // Renderizar inmediatamente la cabecera activa sin bloquear
        rerender();
        apiFetch<OmnichannelMessage[]>(`/api/inbox/conversations/${convId}/messages`)
          .then((msgs) => {
            conversationMessagesCache.set(convId, msgs);
            if (sub.selectedConversationId === convId) {
              sub.messages = msgs;
              rerender();
            }
          })
          .catch(() => {});
      }

      // Marcar como leído en segundo plano de manera no bloqueante
      apiFetch(`/api/inbox/conversations/${convId}/read`, { method: 'POST' }).catch(() => {});
    });

    // Menú contextual con clic derecho sobre cada chat (Archivar, Cerrar, Asignar con submenú, Eliminar)
    btn.addEventListener('contextmenu', (ev) => {
      const mouseEv = ev as MouseEvent;
      mouseEv.preventDefault();
      mouseEv.stopPropagation();

      const convId = Number(btn.getAttribute('data-conv-id'));
      const conv = sub.conversations.find((c) => c.id === convId);
      if (!conv) return;

      document.getElementById('m3-conv-context-menu')?.remove();
      const menu = document.createElement('div');
      menu.id = 'm3-conv-context-menu';
      menu.className = 'm3-conv-context-menu';
      menu.innerHTML = `
        <button type="button" class="m3-ctx-item" id="ctx-archive-conv">
          ${svgIcon('folder', 15)}
          <span>${conv.is_archived ? 'Desarchivar chat' : 'Archivar chat'}</span>
        </button>
        <button type="button" class="m3-ctx-item" id="ctx-close-conv">
          ${svgIcon(conv.is_closed ? 'refresh' : 'checkCircle', 15)}
          <span>${conv.is_closed ? 'Reabrir chat' : 'Cerrar chat'}</span>
        </button>
        <div class="m3-ctx-submenu-parent" id="ctx-assign-parent">
          <button type="button" class="m3-ctx-item">
            ${svgIcon('user', 15)}
            <span style="flex:1;">Asignar a</span>
            ${svgIcon('chevronRight', 13)}
          </button>
          <div class="m3-ctx-submenu" id="ctx-assign-submenu">
            <button type="button" class="m3-ctx-sub-item js-ctx-assign-user ${!conv.assigned_user_id ? 'active' : ''}" data-user-id="">
              <span class="m3-ctx-check">${!conv.assigned_user_id ? svgIcon('check', 13) : ''}</span>
              <span>Sin agente asignado</span>
            </button>
            ${sub.users
              .map(
                (u) => `
              <button type="button" class="m3-ctx-sub-item js-ctx-assign-user ${Number(conv.assigned_user_id) === Number(u.id) ? 'active' : ''}" data-user-id="${u.id}">
                <span class="m3-ctx-check">${Number(conv.assigned_user_id) === Number(u.id) ? svgIcon('check', 13) : ''}</span>
                <span>${escapeHtml(u.full_name)}</span>
              </button>
            `
              )
              .join('')}
          </div>
        </div>
        <div class="m3-ctx-divider"></div>
        <button type="button" class="m3-ctx-item is-danger" id="ctx-delete-conv">
          ${svgIcon('trash', 15)}
          <span>Eliminar chat</span>
        </button>
      `;

      document.body.appendChild(menu);
      const rect = menu.getBoundingClientRect();
      const left = Math.min(mouseEv.clientX, window.innerWidth - rect.width - 12);
      const top = Math.min(mouseEv.clientY, window.innerHeight - rect.height - 12);
      menu.style.left = `${Math.max(8, left)}px`;
      menu.style.top = `${Math.max(8, top)}px`;

      // Si el submenú se sale por la derecha, abrirlo a la izquierda
      const subEl = menu.querySelector('#ctx-assign-submenu') as HTMLElement | null;
      if (subEl && left + rect.width + 210 > window.innerWidth) {
        subEl.classList.add('open-left');
      }

      const closeCtx = () => {
        menu.remove();
        document.removeEventListener('click', outsideHandler);
      };
      const outsideHandler = (e: MouseEvent) => {
        if (!menu.contains(e.target as Node)) closeCtx();
      };
      setTimeout(() => document.addEventListener('click', outsideHandler), 0);

      menu.querySelector('#ctx-archive-conv')?.addEventListener('click', async () => {
        closeCtx();
        try {
          const res = await apiFetch<{ conversation: OmnichannelConversation }>(
            `/api/inbox/conversations/${conv.id}/archive`,
            { method: 'POST' }
          );
          if (res?.conversation) {
            const idx = sub.conversations.findIndex((c) => c.id === conv.id);
            if (idx >= 0) sub.conversations[idx] = { ...sub.conversations[idx], ...res.conversation };
            if (res.conversation.is_archived && sub.selectedConversationId === conv.id) {
              sub.selectedConversationId = null;
            }
          }
          showSystemToast(
            res?.conversation?.is_archived ? 'Chat archivado' : 'Chat desarchivado',
            'Estado de la conversación actualizado.',
            'info'
          );
          rerender();
        } catch (err: any) {
          showSystemToast('Error', err.message, 'danger');
        }
      });

      menu.querySelector('#ctx-close-conv')?.addEventListener('click', async () => {
        closeCtx();
        try {
          const res = await apiFetch<{ conversation: OmnichannelConversation }>(
            `/api/inbox/conversations/${conv.id}/close`,
            { method: 'POST' }
          );
          if (res?.conversation) {
            const idx = sub.conversations.findIndex((c) => c.id === conv.id);
            if (idx >= 0) sub.conversations[idx] = { ...sub.conversations[idx], ...res.conversation };
          }
          showSystemToast(
            res?.conversation?.is_closed ? 'Chat cerrado' : 'Chat reabierto',
            'El estado del chat fue actualizado.',
            'info'
          );
          rerender();
        } catch (err: any) {
          showSystemToast('Error', err.message, 'danger');
        }
      });

      menu.querySelectorAll('.js-ctx-assign-user').forEach((uBtn) => {
        uBtn.addEventListener('click', async () => {
          const rawUid = uBtn.getAttribute('data-user-id') || '';
          const assigned_user_id = rawUid ? Number(rawUid) : null;
          closeCtx();
          try {
            await apiFetch(`/api/inbox/conversations/${conv.id}/tags`, {
              method: 'PUT',
              body: JSON.stringify({ assigned_user_id }),
            });
            conv.assigned_user_id = assigned_user_id;
            showSystemToast('Agente asignado', 'La asignación del chat se actualizó correctamente.', 'success');
            rerender();
          } catch (err: any) {
            showSystemToast('Error al asignar', err.message, 'danger');
          }
        });
      });

      menu.querySelector('#ctx-delete-conv')?.addEventListener('click', async () => {
        closeCtx();
        const confirmed = await showSystemConfirmModal({
          title: '¿Eliminar conversación?',
          description: `Se eliminará permanentemente el chat con ${conv.contact_name} y todo su historial.`,
          confirmLabel: 'Sí, eliminar',
          cancelLabel: 'Cancelar',
          danger: true,
        });
        if (!confirmed) return;
        try {
          await apiFetch(`/api/inbox/conversations/${conv.id}`, { method: 'DELETE' });
          sub.conversations = sub.conversations.filter((c) => c.id !== conv.id);
          if (sub.selectedConversationId === conv.id) sub.selectedConversationId = null;
          showSystemToast('Chat eliminado', 'La conversación fue eliminada.', 'info');
          rerender();
        } catch (err: any) {
          showSystemToast('Error al eliminar', err.message, 'danger');
        }
      });
    });
  });

  // Aplicar clase para evitar re-animar todo el offcanvas al cambiar de pestaña
  const drawerEl = document.querySelector('.chat-side-drawer.m3-offcanvas') as HTMLElement | null;
  if (drawerEl && (window as any).__skipDrawerEnterAnim) {
    drawerEl.classList.add('no-enter-anim');
  }
  (window as any).__skipDrawerEnterAnim = false;

  // Abrir / Cerrar Offcanvas M3 de Detalles del Chat (Perfil, Galería, Próximamente)
  document.getElementById('btn-toggle-chat-details')?.addEventListener('click', () => {
    (window as any).__skipDrawerEnterAnim = false;
    sub.sideDrawerTab = sub.sideDrawerTab === 'none' ? 'profile' : 'none';
    rerender();
  });

  // Control explícito Bot Activo / Bot Pausado (Handoff Humano) con actualización inmediata
  document.getElementById('btn-toggle-conv-bot')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget as HTMLButtonElement;
    const convId = Number(btn.getAttribute('data-conv-id'));
    const currentlyEnabled = btn.getAttribute('data-bot-enabled') === '1';
    const nextEnabled = !currentlyEnabled;
    btn.disabled = true;
    try {
      const res = await apiFetch<{ ok: boolean; bot_enabled: boolean; conversation?: OmnichannelConversation }>(
        `/api/inbox/conversations/${convId}/bot-toggle`,
        {
          method: 'PUT',
          body: JSON.stringify({ bot_enabled: nextEnabled }),
        }
      );
      const targetConv = sub.conversations.find((c) => c.id === convId);
      if (targetConv) {
        if (res.conversation) Object.assign(targetConv, res.conversation);
        targetConv.bot_enabled = res.bot_enabled;
      }
      rerender();
      showSystemToast(
        nextEnabled ? 'Bot Reactivado' : 'Control Humano Activo',
        nextEnabled
          ? 'El Bot CRM volverá a responder automáticamente en este chat.'
          : 'El Bot fue pausado para que atiendas personalmente.',
        nextEnabled ? 'success' : 'info'
      );
    } catch (err) {
      btn.disabled = false;
      showSystemToast('Error cambiando estado del Bot', (err as Error).message, 'danger');
    }
  });

  // Creación rápida de Ticket desde el Inbox con tarjeta embebida (Modal Global del Sistema)
  document.getElementById('btn-quick-create-ticket')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget as HTMLButtonElement;
    const convId = Number(btn.getAttribute('data-conv-id'));
    const conv = sub.conversations.find((c) => c.id === convId);
    if (!conv) return;
    const form = await showSystemFormModal({
      title: `Crear Ticket — ${conv.contact_name}`,
      subtitle: 'El ticket aparecerá como tarjeta embebida dentro del hilo del chat',
      icon: 'ticket',
      confirmLabel: 'Crear Ticket',
      fields: [
        {
          name: 'subject',
          label: 'Asunto del ticket',
          value: conv.last_message_text ? conv.last_message_text.slice(0, 70) : `Soporte - ${conv.contact_name}`,
          required: true,
        },
        {
          name: 'priority',
          label: 'Prioridad',
          type: 'select',
          value: 'medium',
          options: [
            { value: 'low', label: 'Baja' },
            { value: 'medium', label: 'Media' },
            { value: 'high', label: 'Alta' },
            { value: 'critical', label: 'Crítica' },
          ],
        },
        { name: 'category', label: 'Categoría', value: 'Soporte' },
        { name: 'description', label: 'Descripción', type: 'textarea', value: conv.last_message_text || '' },
      ],
    });
    if (!form || !form.subject) return;
    try {
      await apiFetch('/api/tickets', {
        method: 'POST',
        body: JSON.stringify({
          subject: form.subject,
          description: form.description || '',
          category: form.category || 'Soporte',
          priority: form.priority || 'medium',
          source_channel: conv.channel,
          conversation_id: conv.id,
        }),
      });
      showSystemToast('Ticket Creado', `Se creó el ticket "${form.subject}" y se vinculó al chat.`, 'success');
      await refreshInbox();
    } catch (err) {
      showSystemToast('Error al crear ticket', (err as Error).message, 'danger');
    }
  });

  document.querySelectorAll('.js-open-profile-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      (window as any).__skipDrawerEnterAnim = sub.sideDrawerTab !== 'none';
      sub.sideDrawerTab = 'profile';
      rerender();
    });
  });

  document.querySelectorAll('.js-switch-drawer-tab').forEach((tabBtn) => {
    tabBtn.addEventListener('click', () => {
      const targetTab = tabBtn.getAttribute('data-tab') as 'profile' | 'gallery' | 'soon' | null;
      if (!targetTab || sub.sideDrawerTab === targetTab) return;
      (window as any).__skipDrawerEnterAnim = true;
      sub.sideDrawerTab = targetTab;
      rerender();
    });
  });

  document.querySelectorAll('.js-gallery-filter').forEach((filterBtn) => {
    filterBtn.addEventListener('click', () => {
      const f = filterBtn.getAttribute('data-filter') as 'all' | 'image' | 'video' | 'document' | null;
      if (!f) return;
      (window as any).__skipDrawerEnterAnim = true;
      sub.galleryFilter = f;
      rerender();
    });
  });

  document.getElementById('btn-close-side-drawer')?.addEventListener('click', () => {
    sub.sideDrawerTab = 'none';
    rerender();
  });

  document.getElementById('chat-side-drawer-backdrop')?.addEventListener('click', () => {
    sub.sideDrawerTab = 'none';
    rerender();
  });

  document.getElementById('btn-drawer-open-tag-crud')?.addEventListener('click', () => {
    openTagsManagerModal({ sub, apiFetch, refreshInbox });
  });

  // Subir / cambiar foto del contacto en el Offcanvas (Pestaña Perfil)
  const profileAvatarInput = document.getElementById('profile-avatar-file-input') as HTMLInputElement | null;
  profileAvatarInput?.addEventListener('change', async () => {
    const file = profileAvatarInput.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await readLocalFileAsDataUrl(file);
      const hiddenInput = document.getElementById('profile-avatar-url-hidden') as HTMLInputElement | null;
      if (hiddenInput) hiddenInput.value = dataUrl;
      const circle = document.querySelector('.m3-profile-avatar-circle');
      if (circle) {
        circle.innerHTML = `<img src="${dataUrl}" alt="Avatar" id="profile-avatar-preview-img" />`;
      }
    } catch (err: any) {
      showSystemToast('Error con la foto', err.message || 'No se pudo cargar la imagen', 'danger');
    }
  });

  // Guardar contacto (nombre, teléfono/handle y foto)
  document.getElementById('form-save-contact-profile')?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const conv = sub.conversations.find((c) => c.id === sub.selectedConversationId);
    if (!conv) return;
    const nameInput = document.getElementById('profile-contact-name') as HTMLInputElement | null;
    const handleInput = document.getElementById('profile-contact-handle') as HTMLInputElement | null;
    const avatarInput = document.getElementById('profile-avatar-url-hidden') as HTMLInputElement | null;
    const contact_name = nameInput?.value.trim() || '';
    if (!contact_name) return;

    try {
      const res = await apiFetch<{ conversation: OmnichannelConversation }>(
        `/api/inbox/conversations/${conv.id}/profile`,
        {
          method: 'PUT',
          body: JSON.stringify({
            contact_name,
            contact_handle: handleInput?.value.trim() || conv.contact_handle,
            avatar_url: avatarInput?.value || conv.avatar_url || '',
          }),
        }
      );
      if (res?.conversation) {
        const idx = sub.conversations.findIndex((c) => c.id === conv.id);
        if (idx >= 0) sub.conversations[idx] = { ...sub.conversations[idx], ...res.conversation };
      }
      showSystemToast('Contacto guardado', 'El perfil del contacto se actualizó correctamente.', 'success');
      rerender();
    } catch (err: any) {
      showSystemToast('Error guardando contacto', err.message, 'danger');
    }
  });

  // Reacciones rápidas en burbujas (abrir selector y alternar reacción)
  document.querySelectorAll('.js-open-react-picker').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const msgId = btn.getAttribute('data-id');
      document.querySelectorAll('.m3-react-popover.open').forEach((p) => {
        if (p.getAttribute('data-react-menu') !== msgId) p.classList.remove('open');
      });
      const menu = document.querySelector(`.m3-react-popover[data-react-menu="${msgId}"]`);
      menu?.classList.toggle('open');
    });
  });

  document.querySelectorAll('.js-toggle-reaction').forEach((btn) => {
    btn.addEventListener('click', async (ev) => {
      ev.stopPropagation();
      const msgId = Number(btn.getAttribute('data-id'));
      const emoji = btn.getAttribute('data-emoji') || '';
      if (!msgId || !emoji) return;
      try {
        const res = await apiFetch<{ message: OmnichannelMessage }>(
          `/api/inbox/messages/${msgId}/react`,
          {
            method: 'POST',
            body: JSON.stringify({ emoji }),
          }
        );
        if (res?.message) {
          const idx = sub.messages.findIndex((m) => m.id === msgId);
          if (idx >= 0) sub.messages[idx] = { ...sub.messages[idx], ...res.message };
        }
        rerender();
      } catch (err: any) {
        showSystemToast('Error al reaccionar', err.message, 'danger');
      }
    });
  });

  // Fijar / desfijar mensaje en el chat
  document.querySelectorAll('.js-pin-msg').forEach((btn) => {
    btn.addEventListener('click', async (ev) => {
      ev.stopPropagation();
      const msgId = Number(btn.getAttribute('data-id'));
      if (!msgId) return;
      try {
        const res = await apiFetch<{ message: OmnichannelMessage }>(
          `/api/inbox/messages/${msgId}/pin`,
          { method: 'POST' }
        );
        if (res?.message) {
          const idx = sub.messages.findIndex((m) => m.id === msgId);
          if (idx >= 0) sub.messages[idx] = { ...sub.messages[idx], ...res.message };
          showSystemToast(
            res.message.is_pinned ? 'Mensaje fijado' : 'Mensaje desfijado',
            res.message.is_pinned
              ? 'El mensaje quedó fijado en la parte superior del chat.'
              : 'Se quitó el fijado del mensaje.',
            'info'
          );
        }
        rerender();
      } catch (err: any) {
        showSystemToast('Error al fijar mensaje', err.message, 'danger');
      }
    });
  });

  // Asignar / quitar etiqueta a la conversación activa
  const activeConv =
    sub.conversations.find((c) => c.id === sub.selectedConversationId) || sub.conversations[0];

  document.querySelectorAll('.js-toggle-conv-tag').forEach((pill) => {
    pill.addEventListener('click', async () => {
      if (!activeConv) return;
      const tagName = pill.getAttribute('data-tag-name') || '';
      if (!tagName) return;

      const currentTags = parseTagsJson(activeConv.tags_json);
      const exists = currentTags.some((t) => t.toLowerCase() === tagName.toLowerCase());
      const nextTags = exists
        ? currentTags.filter((t) => t.toLowerCase() !== tagName.toLowerCase())
        : [...currentTags, tagName];

      try {
        await apiFetch(`/api/inbox/conversations/${activeConv.id}/tags`, {
          method: 'PUT',
          body: JSON.stringify({
            tags: nextTags,
            assigned_user_id: activeConv.assigned_user_id,
          }),
        });
        await refreshInbox();
      } catch (err) {
        showSystemToast('Error actualizando etiquetas', (err as Error).message, 'danger');
      }
    });
  });

  // Asignar agente responsable al chat activo
  const assignedSelect = document.getElementById(
    'conv-assigned-user-select'
  ) as HTMLSelectElement | null;
  assignedSelect?.addEventListener('change', async () => {
    if (!activeConv) return;
    const assigned_user_id = assignedSelect.value ? Number(assignedSelect.value) : null;
    try {
      await apiFetch(`/api/inbox/conversations/${activeConv.id}/tags`, {
        method: 'PUT',
        body: JSON.stringify({
          tags: parseTagsJson(activeConv.tags_json),
          assigned_user_id,
        }),
      });
      await refreshInbox();
      showSystemToast('Responsable actualizado', 'Se actualizó la asignación del chat.', 'success');
    } catch (err) {
      showSystemToast('Error asignando usuario', (err as Error).message, 'danger');
    }
  });

  // Gestionar etiquetas de un Usuario del equipo
  document.querySelectorAll('.js-manage-user-tags').forEach((btn) => {
    btn.addEventListener('click', () => {
      const userId = Number(btn.getAttribute('data-user-id'));
      const targetUser = sub.users.find((u) => u.id === userId);
      if (!targetUser) return;

      const dialog = document.getElementById('global-form-dialog') as HTMLDialogElement | null;
      if (!dialog) return;

      let currentUserTags = parseTagsJson(targetUser.tags_json);

      const renderUserTagsDialog = () => {
        dialog.innerHTML = `
          <div class="crm-form-modal-surface" style="max-width:480px;">
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:0.85rem;">
              <div>
                <h3 style="font-size:1.05rem;">Etiquetas de ${targetUser.full_name}</h3>
                <p style="font-size:0.78rem;color:var(--text-muted);">Toque las etiquetas para asignarlas o quitarlas de este usuario.</p>
              </div>
              <button type="button" class="btn btn-secondary btn-sm" id="close-user-tags-modal">
                ${svgIcon('close', 15)}
              </button>
            </div>
            <div style="display:flex;flex-wrap:wrap;gap:0.45rem;padding:0.85rem;border-radius:0.75rem;background:var(--surface-subtle);border:1px solid var(--widget-border);margin-bottom:1rem;">
              ${sub.tags
                .map((t) => {
                  const active = currentUserTags.some(
                    (ut) => ut.toLowerCase() === t.name.toLowerCase()
                  );
                  return renderMinimalTagPill(
                    t.name,
                    sub.tags,
                    `interactive ${active ? 'active-filter' : ''} js-pick-user-tag`,
                    `data-tag-name="${t.name}"`
                  );
                })
                .join('')}
            </div>
            <div style="display:flex;justify-content:flex-end;gap:0.5rem;">
              <button type="button" class="btn btn-secondary btn-sm" id="cancel-user-tags-modal">Cerrar</button>
              <button type="button" class="btn btn-primary btn-sm" id="save-user-tags-modal">
                ${svgIcon('save', 14)}
                <span>Guardar Etiquetas de Usuario</span>
              </button>
            </div>
          </div>
        `;

        dialog.querySelector('#close-user-tags-modal')?.addEventListener('click', () => dialog.close());
        dialog.querySelector('#cancel-user-tags-modal')?.addEventListener('click', () => dialog.close());

        dialog.querySelectorAll('.js-pick-user-tag').forEach((pill) => {
          pill.addEventListener('click', () => {
            const tName = pill.getAttribute('data-tag-name') || '';
            const exists = currentUserTags.some((x) => x.toLowerCase() === tName.toLowerCase());
            currentUserTags = exists
              ? currentUserTags.filter((x) => x.toLowerCase() !== tName.toLowerCase())
              : [...currentUserTags, tName];
            renderUserTagsDialog();
          });
        });

        dialog.querySelector('#save-user-tags-modal')?.addEventListener('click', async () => {
          try {
            await apiFetch(`/api/users/${targetUser.id}/tags`, {
              method: 'PUT',
              body: JSON.stringify({ tags: currentUserTags }),
            });
            dialog.close();
            await refreshInbox();
            showSystemToast(
              'Etiquetas de Usuario Guardadas',
              `Se actualizaron las etiquetas de ${targetUser.full_name}.`,
              'success'
            );
          } catch (err) {
            showSystemToast('Error guardando etiquetas', (err as Error).message, 'danger');
          }
        });
      };

      renderUserTagsDialog();
      dialog.showModal();
    });
  });

  // Eventos de Notas Aparte del Cliente (`conversation_notes`)
  document.getElementById('form-add-conv-note')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!activeConv) return;
    const noteInput = document.getElementById('new-conv-note-input') as HTMLTextAreaElement | null;
    if (!noteInput || !noteInput.value.trim()) return;

    try {
      await apiFetch(`/api/inbox/conversations/${activeConv.id}/notes`, {
        method: 'POST',
        body: JSON.stringify({ content: noteInput.value.trim() }),
      });
      noteInput.value = '';
      await refreshInbox();
      showSystemToast('Nota guardada', 'La nota interna fue añadida a este cliente.', 'success');
    } catch (err) {
      showSystemToast('Error guardando nota', (err as Error).message, 'danger');
    }
  });

  document.querySelectorAll('.js-edit-conv-note').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const noteId = Number(btn.getAttribute('data-note-id'));
      const note = sub.notes.find((n) => n.id === noteId);
      if (!note) return;

      const dialog = document.getElementById('global-form-dialog') as HTMLDialogElement | null;
      if (!dialog) return;

      dialog.innerHTML = `
        <form id="edit-note-modal-form" class="crm-form-modal-surface" style="max-width:460px;">
          <h3 style="font-size:1.05rem;margin-bottom:0.75rem;">Editar Nota Interna</h3>
          <textarea id="edit-note-textarea" class="form-control" rows="4" required>${note.content}</textarea>
          <div style="display:flex;justify-content:flex-end;gap:0.5rem;margin-top:0.85rem;">
            <button type="button" class="btn btn-secondary btn-sm" id="cancel-edit-note">Cancelar</button>
            <button type="submit" class="btn btn-primary btn-sm">Guardar Cambios</button>
          </div>
        </form>
      `;
      dialog.querySelector('#cancel-edit-note')?.addEventListener('click', () => dialog.close());
      dialog.querySelector('#edit-note-modal-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const content = (dialog.querySelector('#edit-note-textarea') as HTMLTextAreaElement).value.trim();
        await apiFetch(`/api/inbox/notes/${note.id}`, {
          method: 'PUT',
          body: JSON.stringify({ content }),
        });
        dialog.close();
        await refreshInbox();
      });
      dialog.showModal();
    });
  });

  document.querySelectorAll('.js-delete-conv-note').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const noteId = Number(btn.getAttribute('data-note-id'));
      try {
        await apiFetch(`/api/inbox/notes/${noteId}`, { method: 'DELETE' });
        await refreshInbox();
      } catch (err) {
        showSystemToast('Error eliminando nota', (err as Error).message, 'danger');
      }
    });
  });

  // ==========================================================================
  // COMPOSITOR CON ADJUNTOS DIRECTOS Y COMANDOS SLASH (/) PARA RESPUESTAS RÁPIDAS
  // ==========================================================================
  const composerTextarea = document.getElementById('chat-composer-input') as HTMLTextAreaElement | null;
  const formatBubble = document.getElementById('m3-format-bubble') as HTMLElement | null;

  const updateFormatBubbleVisibility = () => {
    if (!composerTextarea || !formatBubble) return;
    const start = composerTextarea.selectionStart || 0;
    const end = composerTextarea.selectionEnd || 0;
    const hasSelection = end > start && composerTextarea.value.slice(start, end).trim().length > 0;
    formatBubble.style.display = hasSelection ? 'inline-flex' : 'none';
  };

  composerTextarea?.addEventListener('mouseup', updateFormatBubbleVisibility);
  composerTextarea?.addEventListener('keyup', updateFormatBubbleVisibility);
  composerTextarea?.addEventListener('select', updateFormatBubbleVisibility);
  composerTextarea?.addEventListener('blur', () => {
    setTimeout(() => {
      if (document.activeElement?.closest('#m3-format-bubble')) return;
      if (formatBubble) formatBubble.style.display = 'none';
    }, 140);
  });

  document.querySelectorAll('.js-apply-text-fmt').forEach((btn) => {
    btn.addEventListener('mousedown', (ev) => ev.preventDefault());
    btn.addEventListener('click', () => {
      if (!composerTextarea) return;
      const fmt = btn.getAttribute('data-fmt');
      const start = composerTextarea.selectionStart || 0;
      const end = composerTextarea.selectionEnd || 0;
      const selected = composerTextarea.value.slice(start, end);
      if (!selected) return;

      let wrapped = selected;
      if (fmt === 'bold') {
        wrapped = `*${selected}*`;
      } else if (fmt === 'italic') {
        wrapped = `_${selected}_`;
      } else if (fmt === 'strike') {
        wrapped = `~${selected}~`;
      } else if (fmt === 'code') {
        wrapped = selected.includes('\n') ? `\`\`\`\n${selected}\n\`\`\`` : `\`${selected}\``;
      } else if (fmt === 'list') {
        wrapped = selected
          .split('\n')
          .map((line) => (line.startsWith('- ') ? line.slice(2) : `- ${line}`))
          .join('\n');
      } else if (fmt === 'paragraph') {
        wrapped = selected
          .split('\n')
          .map((line) => (line.startsWith('> ') ? line.slice(2) : `> ${line}`))
          .join('\n');
      }

      composerTextarea.value =
        composerTextarea.value.slice(0, start) + wrapped + composerTextarea.value.slice(end);
      composerTextarea.focus();
      composerTextarea.selectionStart = start;
      composerTextarea.selectionEnd = start + wrapped.length;
      composerTextarea.dispatchEvent(new Event('input', { bubbles: true }));
      if (formatBubble) formatBubble.style.display = 'none';
    });
  });
  const composerForm = document.getElementById('chat-composer-form') as HTMLFormElement | null;
  const slashPopover = document.getElementById('slash-command-popover') as HTMLElement | null;
  const slashList = document.getElementById('slash-command-list') as HTMLElement | null;
  const directFileInput = document.getElementById('chat-direct-file-input') as HTMLInputElement | null;

  const attachMenu = document.getElementById('m3-attach-card-menu') as HTMLElement | null;
  const emojiPopover = document.getElementById('m3-ios-emoji-popover') as HTMLElement | null;
  const emojiBody = document.getElementById('m3-ios-emoji-body') as HTMLElement | null;

  document.getElementById('btn-attach-media-file')?.addEventListener('click', (ev) => {
    ev.stopPropagation();
    if (emojiPopover) emojiPopover.style.display = 'none';
    if (attachMenu) {
      attachMenu.style.display = attachMenu.style.display === 'none' ? 'grid' : 'none';
    }
  });

  // Opciones del menú desplegable tipo Card (Cámara, Imagen/Video, Documento, Ubicación)
  document.querySelector('.js-attach-opt-media')?.addEventListener('click', () => {
    if (attachMenu) attachMenu.style.display = 'none';
    if (directFileInput) {
      directFileInput.accept = 'image/*,video/*';
      directFileInput.click();
    }
  });

  document.querySelector('.js-attach-opt-doc')?.addEventListener('click', () => {
    if (attachMenu) attachMenu.style.display = 'none';
    if (directFileInput) {
      directFileInput.accept = '.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.zip,.rar,.csv';
      directFileInput.click();
    }
  });

  // Modal de Cámara con detalles en vivo
  document.querySelector('.js-attach-opt-camera')?.addEventListener('click', async () => {
    if (attachMenu) attachMenu.style.display = 'none';
    const conv = sub.conversations.find((c) => c.id === sub.selectedConversationId);
    if (!conv) return;

    document.getElementById('m3-camera-modal')?.remove();
    const modal = document.createElement('div');
    modal.id = 'm3-camera-modal';
    modal.className = 'm3-modal-overlay';
    modal.innerHTML = `
      <div class="m3-modal-card m3-camera-modal-card">
        <div class="m3-modal-header">
          <div style="display:flex;align-items:center;gap:0.5rem;">
            <span class="m3-modal-icon-badge">${svgIcon('camera', 17)}</span>
            <div>
              <strong style="font-size:0.95rem;display:block;">Cámara en vivo</strong>
              <span id="m3-cam-details-label" style="font-size:0.72rem;color:var(--text-muted);">Iniciando sensor de cámara...</span>
            </div>
          </div>
          <button type="button" class="m3-icon-close-btn" id="m3-cam-close">${svgIcon('close', 16)}</button>
        </div>
        <div class="m3-camera-viewport">
          <video id="m3-cam-video" autoplay playsinline muted></video>
          <img id="m3-cam-preview-img" style="display:none;" alt="Foto capturada" />
          <canvas id="m3-cam-canvas" style="display:none;"></canvas>
        </div>
        <div class="m3-camera-specs-bar" id="m3-cam-specs-bar">
          <span class="m3-cam-spec-pill" id="m3-cam-res-pill">Resolución: --</span>
          <span class="m3-cam-spec-pill" id="m3-cam-facing-pill">Modo: Frontal / Web</span>
        </div>
        <div class="m3-camera-footer" id="m3-cam-footer-live">
          <button type="button" class="btn btn-secondary btn-sm" id="m3-cam-switch" title="Cambiar cámara">
            ${svgIcon('rotateCw', 15)}
            <span>Voltear</span>
          </button>
          <button type="button" class="btn btn-primary" id="m3-cam-capture">
            ${svgIcon('camera', 16)}
            <span>Tomar foto</span>
          </button>
        </div>
        <div class="m3-camera-footer" id="m3-cam-footer-captured" style="display:none;">
          <button type="button" class="btn btn-secondary" id="m3-cam-retake">
            ${svgIcon('undo', 15)}
            <span>Retomar</span>
          </button>
          <button type="button" class="btn btn-primary" id="m3-cam-send">
            ${svgIcon('send', 15)}
            <span>Enviar foto</span>
          </button>
        </div>
      </div>
    `;
    document.body.appendChild(modal);

    let stream: MediaStream | null = null;
    let facingMode: 'user' | 'environment' = 'environment';
    let capturedDataUrl = '';
    const videoEl = document.getElementById('m3-cam-video') as HTMLVideoElement;
    const previewImg = document.getElementById('m3-cam-preview-img') as HTMLImageElement;
    const canvasEl = document.getElementById('m3-cam-canvas') as HTMLCanvasElement;
    const detailsEl = document.getElementById('m3-cam-details-label') as HTMLElement;
    const resPill = document.getElementById('m3-cam-res-pill') as HTMLElement;
    const facingPill = document.getElementById('m3-cam-facing-pill') as HTMLElement;
    const footerLive = document.getElementById('m3-cam-footer-live') as HTMLElement;
    const footerCaptured = document.getElementById('m3-cam-footer-captured') as HTMLElement;

    const stopStream = () => {
      stream?.getTracks().forEach((t) => t.stop());
      stream = null;
    };

    const startCamera = async () => {
      stopStream();
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: facingMode }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
        videoEl.srcObject = stream;
        const track = stream.getVideoTracks()[0];
        const settings = track?.getSettings?.() || {};
        detailsEl.textContent = track?.label || 'Cámara activa';
        resPill.textContent = `Resolución: ${settings.width || 1280}×${settings.height || 720}`;
        facingPill.textContent = `Cámara: ${facingMode === 'environment' ? 'Trasera' : 'Frontal'}`;
      } catch (err: any) {
        detailsEl.textContent = 'No se pudo acceder a la cámara';
        resPill.textContent = 'Permiso denegado o sin cámara';
        showSystemToast('Cámara no disponible', err?.message || 'Verifica los permisos de cámara del navegador.', 'warning');
      }
    };

    startCamera();

    const closeModal = () => {
      stopStream();
      modal.remove();
    };
    document.getElementById('m3-cam-close')?.addEventListener('click', closeModal);
    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeModal();
    });

    document.getElementById('m3-cam-switch')?.addEventListener('click', () => {
      facingMode = facingMode === 'environment' ? 'user' : 'environment';
      startCamera();
    });

    document.getElementById('m3-cam-capture')?.addEventListener('click', () => {
      if (!videoEl.videoWidth) return;
      canvasEl.width = videoEl.videoWidth;
      canvasEl.height = videoEl.videoHeight;
      const ctx = canvasEl.getContext('2d');
      ctx?.drawImage(videoEl, 0, 0, canvasEl.width, canvasEl.height);
      capturedDataUrl = canvasEl.toDataURL('image/jpeg', 0.9);
      previewImg.src = capturedDataUrl;
      videoEl.style.display = 'none';
      previewImg.style.display = 'block';
      footerLive.style.display = 'none';
      footerCaptured.style.display = 'flex';
      resPill.textContent = `Captura: ${canvasEl.width}×${canvasEl.height} · JPEG`;
    });

    document.getElementById('m3-cam-retake')?.addEventListener('click', () => {
      capturedDataUrl = '';
      previewImg.style.display = 'none';
      videoEl.style.display = 'block';
      footerCaptured.style.display = 'none';
      footerLive.style.display = 'flex';
    });

    document.getElementById('m3-cam-send')?.addEventListener('click', async () => {
      if (!capturedDataUrl) return;
      try {
        const res = await apiFetch<{ success: boolean; message?: OmnichannelMessage }>(
          `/api/inbox/conversations/${conv.id}/messages`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              body: '',
              sender: 'agent',
              media_type: 'image',
              media_url: capturedDataUrl,
              media_filename: `camara_${Date.now()}.jpg`,
              media_mimetype: 'image/jpeg',
            }),
          }
        );
        if (res?.message?.id) sub.lastSentMessageId = res.message.id;
        closeModal();
        await refreshInbox();
      } catch (err: any) {
        showSystemToast('Error enviando foto', err.message, 'danger');
      }
    });
  });

  // Modal de Ubicación (GPS o coordenadas/enlace)
  document.querySelector('.js-attach-opt-location')?.addEventListener('click', () => {
    if (attachMenu) attachMenu.style.display = 'none';
    const conv = sub.conversations.find((c) => c.id === sub.selectedConversationId);
    if (!conv) return;

    document.getElementById('m3-location-modal')?.remove();
    const modal = document.createElement('div');
    modal.id = 'm3-location-modal';
    modal.className = 'm3-modal-overlay';
    modal.innerHTML = `
      <form class="m3-modal-card" id="m3-location-form" style="max-width:420px;">
        <div class="m3-modal-header">
          <div style="display:flex;align-items:center;gap:0.5rem;">
            <span class="m3-modal-icon-badge" style="background:rgba(239,68,68,0.12);color:#ef4444;">${svgIcon('mapPin', 17)}</span>
            <div>
              <strong style="font-size:0.95rem;display:block;">Enviar ubicación</strong>
              <span style="font-size:0.72rem;color:var(--text-muted);">Se mostrará como tarjeta interactiva en el chat</span>
            </div>
          </div>
          <button type="button" class="m3-icon-close-btn" id="m3-loc-close">${svgIcon('close', 16)}</button>
        </div>
        <div style="padding:1rem;display:flex;flex-direction:column;gap:0.75rem;">
          <button type="button" class="btn btn-secondary btn-sm" id="m3-loc-detect-gps">
            ${svgIcon('mapPin', 14)}
            <span>Detectar mi ubicación actual (GPS)</span>
          </button>
          <div class="m3-field-group">
            <label class="m3-field-label" for="m3-loc-coords-input">Coordenadas o enlace de Google Maps</label>
            <input type="text" id="m3-loc-coords-input" class="form-control m3-input" placeholder="-12.0464, -77.0428 o https://maps.google.com/..." required />
          </div>
          <div class="m3-field-group">
            <label class="m3-field-label" for="m3-loc-note-input">Referencia o dirección (opcional)</label>
            <input type="text" id="m3-loc-note-input" class="form-control m3-input" placeholder="Ej. Oficina Central, Av. Principal 123" />
          </div>
        </div>
        <div class="m3-camera-footer">
          <button type="button" class="btn btn-secondary" id="m3-loc-cancel">Cancelar</button>
          <button type="submit" class="btn btn-primary">
            ${svgIcon('send', 15)}
            <span>Enviar ubicación</span>
          </button>
        </div>
      </form>
    `;
    document.body.appendChild(modal);

    const coordsInput = document.getElementById('m3-loc-coords-input') as HTMLInputElement;
    const noteInput = document.getElementById('m3-loc-note-input') as HTMLInputElement;
    const closeLoc = () => modal.remove();
    document.getElementById('m3-loc-close')?.addEventListener('click', closeLoc);
    document.getElementById('m3-loc-cancel')?.addEventListener('click', closeLoc);
    modal.addEventListener('click', (e) => { if (e.target === modal) closeLoc(); });

    document.getElementById('m3-loc-detect-gps')?.addEventListener('click', () => {
      if (!navigator.geolocation) {
        showSystemToast('GPS no disponible', 'Tu navegador no soporta geolocalización.', 'warning');
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          coordsInput.value = `${pos.coords.latitude.toFixed(6)}, ${pos.coords.longitude.toFixed(6)}`;
        },
        (err) => {
          showSystemToast('Ubicación no obtenida', err.message, 'warning');
        }
      );
    });

    document.getElementById('m3-location-form')?.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const rawCoords = coordsInput.value.trim();
      if (!rawCoords) return;
      const note = noteInput.value.trim();
      const mapText = rawCoords.startsWith('http')
        ? `${note ? `${note}\n` : ''}${rawCoords}`
        : `${note ? `${note}\n` : ''}https://www.google.com/maps?q=${encodeURIComponent(rawCoords)}`;
      try {
        const res = await apiFetch<{ success: boolean; message?: OmnichannelMessage }>(
          `/api/inbox/conversations/${conv.id}/messages`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ body: mapText, sender: 'agent' }),
          }
        );
        if (res?.message?.id) sub.lastSentMessageId = res.message.id;
        closeLoc();
        await refreshInbox();
      } catch (err: any) {
        showSystemToast('Error enviando ubicación', err.message, 'danger');
      }
    });
  });

  // Galería de Emoticones estilo iOS (Apple Emoji CDN + fallback) y Stickers
  const emojiToAppleHex = (emoji: string): string => {
    const cps: string[] = [];
    for (const ch of emoji) {
      const cp = ch.codePointAt(0);
      if (cp && cp !== 0xfe0f) cps.push(cp.toString(16));
    }
    return cps.join('-');
  };

  const IOS_EMOJI_GROUPS: Array<{ label: string; emojis: string[] }> = [
    {
      label: 'Frecuentes',
      emojis: ['😀', '😂', '🥹', '😍', '🥰', '😎', '🤩', '🥳', '🙏', '👍', '❤️', '🔥', '✨', '🎉', '👏', '💯', '🤝', '🚀', '✅', '💬', '🙌'],
    },
    {
      label: 'Caritas',
      emojis: ['😊', '😁', '😅', '🤣', '😉', '😌', '🤗', '🤔', '🤨', '😐', '😮', '😢', '😭', '😤', '🤯', '😴', '😇', '🙃', '😜', '🤓', '🥺'],
    },
    {
      label: 'Gestos',
      emojis: ['👋', '👌', '✌️', '🤞', '🤟', '🤙', '💪', '👀', '🫶', '👏', '🙌', '🤲', '✍️', '🙏'],
    },
    {
      label: 'Corazones y Símbolos',
      emojis: ['❤️', '🧡', '💛', '💚', '💙', '💜', '🖤', '🤍', '💖', '💝', '⭐', '🌟', '⚡', '💥'],
    },
    {
      label: 'Negocios y Envíos',
      emojis: ['💼', '📦', '🚚', '📍', '📞', '💳', '🧾', '📊', '📈', '💎', '🛍️', '🎁', '🕒', '📌'],
    },
  ];

  const CRM_STICKERS: Array<{ id: string; label: string; svg: string }> = [
    {
      id: 'gracias',
      label: '¡Gracias!',
      svg: `<svg xmlns="http://www.w3.org/2000/svg" width="180" height="180" viewBox="0 0 180 180"><rect width="180" height="180" rx="36" fill="#EEF2FF"/><circle cx="90" cy="74" r="34" fill="#3B66F5"/><path d="M76 74l10 10 20-22" stroke="#fff" stroke-width="7" stroke-linecap="round" stroke-linejoin="round" fill="none"/><text x="90" y="142" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="800" font-size="24" fill="#1E293B">¡GRACIAS!</text></svg>`,
    },
    {
      id: 'hola',
      label: '¡Hola!',
      svg: `<svg xmlns="http://www.w3.org/2000/svg" width="180" height="180" viewBox="0 0 180 180"><rect width="180" height="180" rx="36" fill="#ECFDF5"/><circle cx="90" cy="72" r="34" fill="#10B981"/><text x="90" y="84" text-anchor="middle" font-size="34">👋</text><text x="90" y="142" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="800" font-size="24" fill="#065F46">¡HOLA!</text></svg>`,
    },
    {
      id: 'enviado',
      label: '¡En camino!',
      svg: `<svg xmlns="http://www.w3.org/2000/svg" width="180" height="180" viewBox="0 0 180 180"><rect width="180" height="180" rx="36" fill="#FFF7ED"/><circle cx="90" cy="72" r="34" fill="#F97316"/><text x="90" y="84" text-anchor="middle" font-size="34">🚀</text><text x="90" y="142" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="800" font-size="22" fill="#9A3412">¡EN CAMINO!</text></svg>`,
    },
    {
      id: 'ok',
      label: '¡Perfecto!',
      svg: `<svg xmlns="http://www.w3.org/2000/svg" width="180" height="180" viewBox="0 0 180 180"><rect width="180" height="180" rx="36" fill="#F5F3FF"/><circle cx="90" cy="72" r="34" fill="#8B5CF6"/><text x="90" y="84" text-anchor="middle" font-size="34">👍</text><text x="90" y="142" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="800" font-size="22" fill="#5B21B6">¡PERFECTO!</text></svg>`,
    },
  ];

  let activePickerTab: 'emojis' | 'stickers' = 'emojis';
  const renderIosEmojiPickerContent = () => {
    if (!emojiBody) return;
    if (activePickerTab === 'emojis') {
      emojiBody.innerHTML = IOS_EMOJI_GROUPS.map(
        (g) => `
          <div class="m3-ios-cat-block">
            <span class="m3-ios-cat-label">${g.label}</span>
            <div class="m3-ios-emoji-grid">
              ${g.emojis
                .map((em) => {
                  const hex = emojiToAppleHex(em);
                  const imgUrl = `https://cdn.jsdelivr.net/npm/emoji-datasource-apple@15.1.2/img/apple/64/${hex}.png`;
      return `<button type="button" class="m3-ios-emoji-btn js-insert-ios-emoji" data-emoji="${em}" title="${em}"><img src="${imgUrl}" alt="${em}" loading="lazy" onerror="this.replaceWith(document.createTextNode('${em}'))" /></button>`;
                })
                .join('')}
            </div>
          </div>
        `
      ).join('');
      emojiBody.querySelectorAll('.js-insert-ios-emoji').forEach((btn) => {
        btn.addEventListener('click', () => {
          const em = btn.getAttribute('data-emoji') || '';
          if (!composerTextarea || !em) return;
          const start = composerTextarea.selectionStart || composerTextarea.value.length;
          const end = composerTextarea.selectionEnd || composerTextarea.value.length;
          composerTextarea.value =
            composerTextarea.value.slice(0, start) + em + composerTextarea.value.slice(end);
          composerTextarea.focus();
          composerTextarea.selectionStart = composerTextarea.selectionEnd = start + em.length;
          composerTextarea.dispatchEvent(new Event('input', { bubbles: true }));
        });
      });
    } else {
      emojiBody.innerHTML = `
        <div class="m3-ios-stickers-grid">
          ${CRM_STICKERS.map((st) => {
            const dataUri = `data:image/svg+xml;utf8,${encodeURIComponent(st.svg)}`;
      return `
              <button type="button" class="m3-ios-sticker-btn js-send-crm-sticker" data-sticker-uri="${dataUri}" title="Enviar sticker ${st.label}">
                <img src="${dataUri}" alt="${st.label}" />
              </button>
            `;
          }).join('')}
        </div>
      `;
      emojiBody.querySelectorAll('.js-send-crm-sticker').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const uri = btn.getAttribute('data-sticker-uri') || '';
          const conv = sub.conversations.find((c) => c.id === sub.selectedConversationId);
          if (!uri || !conv) return;
          if (emojiPopover) emojiPopover.style.display = 'none';
          try {
            const res = await apiFetch<{ success: boolean; message?: OmnichannelMessage }>(
              `/api/inbox/conversations/${conv.id}/messages`,
              {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  body: '',
                  sender: 'agent',
                  media_type: 'sticker',
                  media_url: uri,
                  media_filename: 'sticker.svg',
                  media_mimetype: 'image/svg+xml',
                }),
              }
            );
            if (res?.message?.id) sub.lastSentMessageId = res.message.id;
            await refreshInbox();
          } catch (err: any) {
            showSystemToast('Error enviando sticker', err.message, 'danger');
          }
        });
      });
    }
  };

  document.getElementById('btn-composer-emoji-picker')?.addEventListener('click', (ev) => {
    ev.stopPropagation();
    if (attachMenu) attachMenu.style.display = 'none';
    if (!emojiPopover) return;
    const isHidden = emojiPopover.style.display === 'none';
    emojiPopover.style.display = isHidden ? 'flex' : 'none';
    if (isHidden) renderIosEmojiPickerContent();
  });

  document.querySelectorAll('.js-ios-picker-tab').forEach((tab) => {
    tab.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const t = tab.getAttribute('data-picker-tab') as 'emojis' | 'stickers' | null;
      if (!t) return;
      activePickerTab = t;
      document.querySelectorAll('.js-ios-picker-tab').forEach((b) =>
        b.classList.toggle('active', b === tab)
      );
      renderIosEmojiPickerContent();
    });
  });

  document.addEventListener('click', (ev) => {
    const target = ev.target as HTMLElement | null;
    if (attachMenu && attachMenu.style.display !== 'none' && !target?.closest('#m3-attach-card-menu') && !target?.closest('#btn-attach-media-file')) {
      attachMenu.style.display = 'none';
    }
    if (emojiPopover && emojiPopover.style.display !== 'none' && !target?.closest('#m3-ios-emoji-popover') && !target?.closest('#btn-composer-emoji-picker')) {
      emojiPopover.style.display = 'none';
    }
  });

  directFileInput?.addEventListener('change', async () => {
    const file = directFileInput.files?.[0];
    if (!file) return;

    if (file.type.startsWith('image/')) {
      const activeConv = sub.conversations.find((c) => c.id === sub.selectedConversationId);
      openWhatsAppPhotoEditor({
        imageFile: file,
        onSend: async (result) => {
          if (!activeConv) return;
          const replyId = sub.replyingTo?.id || null;
          const replySender = sub.replyingTo?.sender || '';
          const replyBody = sub.replyingTo?.body || '';
          const replyMediaUrl = sub.replyingTo?.media_url || '';
          const replyMediaType = sub.replyingTo?.media_type || 'none';
          sub.replyingTo = null;

          try {
            const res = await apiFetch<{ success: boolean; message?: OmnichannelMessage }>(
              `/api/inbox/conversations/${activeConv.id}/messages`,
              {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  body: result.caption || '',
                  sender: 'agent',
                  media_type: 'image',
                  media_url: result.dataUrl,
                  media_filename: result.filename,
                  media_mimetype: 'image/jpeg',
                  reply_to_id: replyId,
                  reply_to_sender: replySender,
                  reply_to_body: replyBody,
                  reply_to_media_url: replyMediaUrl,
                  reply_to_media_type: replyMediaType,
                }),
              }
            );
            if (res?.message?.id) {
              sub.lastSentMessageId = res.message.id;
            }
            await refreshInbox();

            if (sub.lastSentMessageId) {
              const sentRow = document.querySelector(`.chat-msg-row[data-id="${sub.lastSentMessageId}"]`) as HTMLElement | null;
              if (sentRow) {
                sentRow.scrollIntoView({ behavior: 'smooth', block: 'end' });
                sentRow.classList.add('chat-msg-highlight-pulse');
                setTimeout(() => {
                  sentRow.classList.remove('chat-msg-highlight-pulse');
                  if (sub.lastSentMessageId === res?.message?.id) {
                    sub.lastSentMessageId = null;
                  }
                }, 2600);
              }
            }
          } catch (err) {
            showSystemToast('Error enviando imagen', (err as Error).message, 'danger');
          } finally {
            const inputAfter = document.getElementById('chat-composer-input') as HTMLTextAreaElement | null;
            inputAfter?.focus();
          }
        },
      });
      directFileInput.value = '';
      return;
    }

    try {
      const dataUrl = await readLocalFileAsDataUrl(file);
      sub.pendingAttachment = {
        media_type: detectMediaTypeFromMime(file.type),
        media_url: dataUrl,
        media_filename: file.name,
        media_mimetype: file.type || 'application/octet-stream',
      };
      rerender();
      const inputAfter = document.getElementById('chat-composer-input') as HTMLTextAreaElement | null;
      inputAfter?.focus();
    } catch (err) {
      showSystemToast('Error adjuntando archivo', (err as Error).message, 'danger');
    }
  });

  document.getElementById('btn-clear-pending-media')?.addEventListener('click', () => {
    sub.pendingAttachment = null;
    rerender();
  });

  document.getElementById('btn-popover-manage-qr')?.addEventListener('click', () => {
    openQuickRepliesManagerModal({ sub, apiFetch, refreshInbox, onSelect: applyQuickReplyToComposer });
  });

  let selectedQrIndex = 0;

  const updateSlashMenu = () => {
    if (!composerTextarea || !slashPopover || !slashList) return;
    const raw = composerTextarea.value;
    const trimmed = raw.trim();
    if (!trimmed.startsWith('/')) {
      slashPopover.style.display = 'none';
      return;
    }

    const query = trimmed.slice(1).trim().toLowerCase();
    const matches = sub.quickReplies.filter(
      (q) =>
        q.shortcut.toLowerCase().includes(query) ||
        q.title.toLowerCase().includes(query) ||
        q.body.toLowerCase().includes(query)
    );

    if (matches.length === 0) {
      slashList.innerHTML = `
        <div style="padding:0.85rem 1rem;font-size:0.8rem;color:var(--text-muted);display:flex;align-items:center;justify-content:space-between;gap:0.5rem;">
          <span>No hay respuestas automáticas con "<strong>/${query}</strong>".</span>
          <button type="button" class="btn btn-secondary btn-sm" id="btn-quick-create-qr" style="padding:0.2rem 0.5rem;font-size:0.72rem;">
            ${svgIcon('plus', 11)}
            <span>Crear nueva</span>
          </button>
        </div>
      `;
      slashList.querySelector('#btn-quick-create-qr')?.addEventListener('click', () => {
        openQuickRepliesManagerModal({ sub, apiFetch, refreshInbox, onSelect: applyQuickReplyToComposer });
      });
      slashPopover.style.display = 'flex';
      return;
    }

    selectedQrIndex = 0;
    slashList.innerHTML = matches
      .map(
        (qr, idx) => `
        <button type="button" class="slash-command-item ${idx === 0 ? 'active' : ''} js-pick-slash-qr" data-qr-id="${qr.id}" data-index="${idx}">
          <div style="min-width:0;flex:1;">
            <div style="display:flex;align-items:center;gap:0.45rem;">
              <span class="slash-shortcut-code">/${qr.shortcut}</span>
              <strong style="font-size:0.82rem;">${qr.title}</strong>
              ${
                qr.media_type && qr.media_type !== 'none'
                  ? `<span class="tag-pill-minimal" style="--tag-color:var(--widget-accent);">
                      ${svgIcon(mediaTypeIcon(qr.media_type), 10)}
                      <span>${mediaTypeLabel(qr.media_type)}</span>
                    </span>`
                  : ''
              }
            </div>
            <div style="font-size:0.75rem;color:var(--text-secondary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:0.15rem;">
              ${qr.body}
            </div>
          </div>
          <span style="font-size:0.7rem;color:var(--text-muted);flex:none;">Usar ↵</span>
        </button>
      `
      )
      .join('');

    slashPopover.style.display = 'flex';

    slashList.querySelectorAll('.js-pick-slash-qr').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = Number(btn.getAttribute('data-qr-id'));
        const found = sub.quickReplies.find((q) => q.id === id);
        if (found) applyQuickReplyToComposer(found);
      });
    });
  };

  document.getElementById('btn-trigger-slash-menu')?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!composerTextarea) return;
    if (slashPopover && slashPopover.style.display === 'flex') {
      slashPopover.style.display = 'none';
      return;
    }
    if (!composerTextarea.value.trim().startsWith('/')) {
      composerTextarea.value = '/';
    }
    composerTextarea.focus();
    updateSlashMenu();
  });

  const updateChatActionButtonState = () => {
    const actionBtn = document.getElementById('btn-chat-action') as HTMLButtonElement | null;
    const sendIcon = actionBtn?.querySelector('.chat-action-icon-send') as HTMLElement | null;
    const micIcon = actionBtn?.querySelector('.chat-action-icon-mic') as HTMLElement | null;
    const hasText = Boolean(composerTextarea?.value.trim());
    const hasAttachment = Boolean(sub.pendingAttachment);
    const shouldSend = hasText || hasAttachment;

    if (actionBtn && sendIcon && micIcon) {
      if (shouldSend) {
        actionBtn.classList.remove('is-mic');
        actionBtn.classList.add('is-send');
        actionBtn.title = 'Enviar mensaje';
        sendIcon.style.display = 'inline-flex';
        micIcon.style.display = 'none';
      } else {
        actionBtn.classList.remove('is-send');
        actionBtn.classList.add('is-mic');
        actionBtn.title = 'Grabar nota de voz';
        sendIcon.style.display = 'none';
        micIcon.style.display = 'inline-flex';
      }
    }
  };

  let activeMediaRecorder: MediaRecorder | null = null;
  let recordedAudioChunks: Blob[] = [];
  let isRecordingAudio = false;
  let recordingTimerInterval: number | null = null;
  let recordingSecondsCount = 0;

  const handleVoiceRecording = async () => {
    const actionBtn = document.getElementById('btn-chat-action');
    const composerFormEl = document.getElementById('chat-composer-form') as HTMLElement | null;
    const composerArea = document.querySelector('.chat-composer-area');
    if (!actionBtn || !composerFormEl || !composerArea) return;

    if (isRecordingAudio) {
      if (activeMediaRecorder && activeMediaRecorder.state !== 'inactive') {
        activeMediaRecorder.stop();
      }
      return;
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      showSystemToast('Audio no soportado', 'Su navegador no soporta grabación directa de audio.', 'info');
      return;
    }

    let sendImmediatelyOnStop = false;

    const restoreComposerInitialState = () => {
      document.getElementById('m3-voice-recorder-card')?.remove();
      composerFormEl.style.display = 'flex';
    };

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      activeMediaRecorder = new MediaRecorder(stream);
      recordedAudioChunks = [];
      recordingSecondsCount = 0;
      isRecordingAudio = true;

      composerFormEl.style.display = 'none';
      document.getElementById('m3-voice-recorder-card')?.remove();

      const recorderCard = document.createElement('div');
      recorderCard.id = 'm3-voice-recorder-card';
      recorderCard.className = 'm3-voice-recorder-card';
      recorderCard.innerHTML = `
        <button type="button" class="m3-vr-icon-btn is-danger" id="btn-vr-cancel" title="Eliminar y volver">
          ${svgIcon('trash', 17)}
        </button>
        <div class="m3-vr-center">
          <span class="recording-pulse-dot"></span>
          <strong class="m3-vr-timer" id="recording-timer-text">0:00</strong>
          <div class="m3-vr-live-wave" aria-hidden="true">
            <span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span>
          </div>
        </div>
        <div class="m3-vr-right-actions">
          <button type="button" class="m3-vr-icon-btn is-stop" id="btn-vr-stop-preview" title="Detener para escuchar antes de enviar">
            ${svgIcon('square', 15)}
          </button>
          <button type="button" class="chat-action-btn" id="btn-vr-send-direct" title="Enviar nota de voz">
            ${svgIcon('send', 17)}
          </button>
        </div>
      `;
      composerArea.appendChild(recorderCard);

      recordingTimerInterval = window.setInterval(() => {
        recordingSecondsCount++;
        const m = Math.floor(recordingSecondsCount / 60);
        const s = recordingSecondsCount % 60;
        const timerText = document.getElementById('recording-timer-text');
        if (timerText) timerText.textContent = `${m}:${s < 10 ? '0' : ''}${s}`;
      }, 1000);

      recorderCard.querySelector('#btn-vr-cancel')?.addEventListener('click', (ev) => {
        ev.stopPropagation();
        cleanupRecording(true);
        stream.getTracks().forEach((track) => track.stop());
        if (activeMediaRecorder && activeMediaRecorder.state !== 'inactive') {
          activeMediaRecorder.onstop = null;
          activeMediaRecorder.stop();
        }
        restoreComposerInitialState();
      });

      recorderCard.querySelector('#btn-vr-stop-preview')?.addEventListener('click', (ev) => {
        ev.stopPropagation();
        sendImmediatelyOnStop = false;
        if (activeMediaRecorder && activeMediaRecorder.state !== 'inactive') {
          activeMediaRecorder.stop();
        }
      });

      recorderCard.querySelector('#btn-vr-send-direct')?.addEventListener('click', (ev) => {
        ev.stopPropagation();
        sendImmediatelyOnStop = true;
        if (activeMediaRecorder && activeMediaRecorder.state !== 'inactive') {
          activeMediaRecorder.stop();
        }
      });

      activeMediaRecorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) {
          recordedAudioChunks.push(ev.data);
        }
      };

      activeMediaRecorder.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop());
        const durationSec = recordingSecondsCount;
        cleanupRecording(false);
        if (recordedAudioChunks.length === 0) {
          restoreComposerInitialState();
          return;
        }

        const audioBlob = new Blob(recordedAudioChunks, { type: 'audio/ogg; codecs=opus' });
        const reader = new FileReader();
        reader.onload = async () => {
          const dataUrl = String(reader.result);

          const sendAudioNow = async () => {
            const conv = sub.conversations.find((c) => c.id === sub.selectedConversationId);
            if (!conv) return;
            try {
              const res = await apiFetch<{ success: boolean; message?: OmnichannelMessage }>(
                `/api/inbox/conversations/${conv.id}/messages`,
                {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    body: '',
                    sender: 'agent',
                    media_type: 'audio',
                    media_url: dataUrl,
                    media_filename: `nota_voz_${Date.now()}.ogg`,
                    media_mimetype: 'audio/ogg',
                  }),
                }
              );
              if (res?.message?.id) sub.lastSentMessageId = res.message.id;
              restoreComposerInitialState();
              await refreshInbox();
            } catch (err: any) {
              showSystemToast('Error enviando audio', err.message, 'danger');
            }
          };

          if (sendImmediatelyOnStop) {
            await sendAudioNow();
            return;
          }

          // Mostrar estado de vista previa para escuchar o eliminar antes de enviar
          const m = Math.floor(durationSec / 60);
          const s = durationSec % 60;
          const durStr = `${m}:${s < 10 ? '0' : ''}${s}`;

          recorderCard.classList.add('is-preview');
          recorderCard.innerHTML = `
            <button type="button" class="m3-vr-icon-btn is-danger" id="btn-vr-discard" title="Eliminar audio y volver">
              ${svgIcon('trash', 17)}
            </button>
            <div class="m3-vr-preview-player">
              <button type="button" class="m3-vr-play-btn" id="btn-vr-play-toggle" title="Escuchar antes de enviar">
                ${svgIcon('play', 15)}
              </button>
              <div class="m3-vr-progress-track">
                <div class="m3-vr-progress-fill" id="vr-preview-fill" style="width:0%;"></div>
              </div>
              <span class="m3-vr-timer" id="vr-preview-time">${durStr}</span>
              <audio id="vr-preview-audio" src="${dataUrl}" preload="metadata"></audio>
            </div>
            <button type="button" class="chat-action-btn" id="btn-vr-send-final" title="Enviar nota de voz">
              ${svgIcon('send', 17)}
            </button>
          `;

          const audioEl = recorderCard.querySelector('#vr-preview-audio') as HTMLAudioElement | null;
          const playBtn = recorderCard.querySelector('#btn-vr-play-toggle') as HTMLElement | null;
          const fillEl = recorderCard.querySelector('#vr-preview-fill') as HTMLElement | null;
          const timeEl = recorderCard.querySelector('#vr-preview-time') as HTMLElement | null;

          playBtn?.addEventListener('click', () => {
            if (!audioEl) return;
            if (audioEl.paused) {
              audioEl.play().catch(() => {});
              playBtn.innerHTML = svgIcon('pause', 15);
            } else {
              audioEl.pause();
              playBtn.innerHTML = svgIcon('play', 15);
            }
          });

          audioEl?.addEventListener('timeupdate', () => {
            if (!audioEl.duration || !isFinite(audioEl.duration)) return;
            const pct = Math.min(100, (audioEl.currentTime / audioEl.duration) * 100);
            if (fillEl) fillEl.style.width = `${pct}%`;
            if (timeEl) {
              const cur = Math.floor(audioEl.currentTime);
              const cm = Math.floor(cur / 60);
              const cs = cur % 60;
              timeEl.textContent = `${cm}:${cs < 10 ? '0' : ''}${cs}`;
            }
          });

          audioEl?.addEventListener('ended', () => {
            if (playBtn) playBtn.innerHTML = svgIcon('play', 15);
            if (fillEl) fillEl.style.width = '0%';
            if (timeEl) timeEl.textContent = durStr;
          });

          recorderCard.querySelector('#btn-vr-discard')?.addEventListener('click', () => {
            audioEl?.pause();
            recordedAudioChunks = [];
            restoreComposerInitialState();
          });

          recorderCard.querySelector('#btn-vr-send-final')?.addEventListener('click', async () => {
            audioEl?.pause();
            await sendAudioNow();
          });
        };
        reader.readAsDataURL(audioBlob);
      };

      activeMediaRecorder.start();
    } catch {
      isRecordingAudio = false;
      restoreComposerInitialState();
      showSystemToast('Permiso de Micrófono', 'Se requiere acceso al micrófono para grabar notas de voz.', 'info');
    }
  };

  const cleanupRecording = (cancelled: boolean) => {
    isRecordingAudio = false;
    if (recordingTimerInterval !== null) {
      window.clearInterval(recordingTimerInterval);
      recordingTimerInterval = null;
    }
    const actionBtn = document.getElementById('btn-chat-action');
    actionBtn?.classList.remove('is-recording');
    if (cancelled) {
      recordedAudioChunks = [];
    }
  };

  // ==========================================================================
  // VISTA PREVIA EN VIVO DE OPEN GRAPH (URL PREVIEWS) EN EL COMPOSITOR
  // ==========================================================================
  const previewBox = document.getElementById('composer-link-preview-box');
  let activePreviewUrl = '';
  let dismissedPreviewUrl = '';
  let previewDebounceTimer: any = null;

  const renderComposerPreviewCard = (data: any, domain: string, url: string) => {
    if (!previewBox) return;
    const title = data.title || domain;
    const desc = data.description || '';
    const imgUrl = data.image || '';
    const faviconUrl = data.favicon || `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=128`;

    previewBox.style.display = 'block';
    previewBox.innerHTML = `
      <div class="composer-link-preview-bar">
        ${
          imgUrl
            ? `
          <div class="composer-link-preview-thumb-box">
            <img src="${imgUrl}" alt="" class="composer-link-preview-thumb" onerror="this.src='${faviconUrl}'; this.style.objectFit='contain'; this.style.padding='8px';" />
          </div>
        `
            : `
          <div class="composer-link-preview-favicon-box">
            <img src="${faviconUrl}" alt="" class="composer-link-preview-favicon" />
          </div>
        `
        }
        <div class="composer-link-preview-content">
          <div class="composer-link-preview-header">
            <span class="composer-link-preview-badge">${svgIcon('externalLink', 11)} ${escapeHtml(data.domain || domain)}</span>
          </div>
          <strong class="composer-link-preview-title">${escapeHtml(title)}</strong>
          ${desc ? `<p class="composer-link-preview-desc">${escapeHtml(desc)}</p>` : ''}
        </div>
        <button type="button" class="composer-link-preview-close js-dismiss-link-preview" title="Quitar vista previa">
          ${svgIcon('close', 14)}
        </button>
      </div>
    `;

    previewBox.querySelector('.js-dismiss-link-preview')?.addEventListener('click', (e) => {
      e.stopPropagation();
      dismissedPreviewUrl = url;
      activePreviewUrl = '';
      previewBox.style.display = 'none';
      previewBox.innerHTML = '';
      composerTextarea?.focus();
    });
  };

  const updateComposerLinkPreview = () => {
    if (!previewBox || !composerTextarea) return;
    const text = composerTextarea.value || '';
    const urls = extractUrlsFromText(text);

    if (urls.length === 0) {
      activePreviewUrl = '';
      previewBox.style.display = 'none';
      previewBox.innerHTML = '';
      return;
    }

    const targetUrl = urls[0];
    if (targetUrl === dismissedPreviewUrl) {
      previewBox.style.display = 'none';
      return;
    }

    if (targetUrl === activePreviewUrl && previewBox.innerHTML) {
      previewBox.style.display = 'block';
      return;
    }

    activePreviewUrl = targetUrl;
    let domain = targetUrl;
    try {
      domain = new URL(targetUrl).hostname.replace(/^www\./, '');
    } catch {}

    // Si ya está en caché del cliente, renderizarlo de inmediato
    const cached = linkPreviewClientCache.get(targetUrl);
    if (cached) {
      renderComposerPreviewCard(cached, domain, targetUrl);
      return;
    }

    // Mostrar estado de carga elegante
    previewBox.style.display = 'block';
    previewBox.innerHTML = `
      <div class="composer-link-preview-bar is-loading">
        <div class="composer-link-preview-spinner-box">
          <div class="wa-media-loading-spinner" style="width:18px;height:18px;border-width:2px;"></div>
        </div>
        <div class="composer-link-preview-content">
          <div class="composer-link-preview-header">
            <span class="composer-link-preview-badge">${svgIcon('externalLink', 11)} ${escapeHtml(domain)}</span>
          </div>
          <div class="composer-link-preview-loading-text">Obteniendo información del enlace...</div>
        </div>
        <button type="button" class="composer-link-preview-close js-dismiss-link-preview" title="Quitar vista previa">
          ${svgIcon('close', 14)}
        </button>
      </div>
    `;

    previewBox.querySelector('.js-dismiss-link-preview')?.addEventListener('click', (e) => {
      e.stopPropagation();
      dismissedPreviewUrl = targetUrl;
      activePreviewUrl = '';
      previewBox.style.display = 'none';
      previewBox.innerHTML = '';
      composerTextarea?.focus();
    });

    // Petición al endpoint
    const lpToken = localStorage.getItem('nexus_crm_token') || '';
    fetch(`/api/link-preview?url=${encodeURIComponent(targetUrl)}`, {
      headers: lpToken ? { Authorization: `Bearer ${lpToken}` } : {},
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (activePreviewUrl !== targetUrl) return;
        if (data && !data.error) {
          linkPreviewClientCache.set(targetUrl, data);
          renderComposerPreviewCard(data, domain, targetUrl);
        }
      })
      .catch(() => {
        // Fallback silencioso
      });
  };

  composerTextarea?.addEventListener('input', () => {
    updateSlashMenu();
    updateChatActionButtonState();
    if (composerTextarea) {
      composerTextarea.style.height = 'auto';
      composerTextarea.style.height = `${Math.min(composerTextarea.scrollHeight, 120)}px`;
    }
    clearTimeout(previewDebounceTimer);
    previewDebounceTimer = setTimeout(updateComposerLinkPreview, 320);
  });

  if (composerTextarea?.value.trim()) {
    updateComposerLinkPreview();
  }

  document.addEventListener('click', (e) => {
    if (!slashPopover || slashPopover.style.display === 'none') return;
    const target = e.target as HTMLElement;
    if (
      !slashPopover.contains(target) &&
      target.id !== 'btn-trigger-slash-menu' &&
      target !== composerTextarea
    ) {
      slashPopover.style.display = 'none';
    }
  });

  composerTextarea?.addEventListener('keydown', (event: KeyboardEvent) => {
    if (slashPopover && slashPopover.style.display !== 'none') {
      const items = Array.from(slashList?.querySelectorAll<HTMLElement>('.slash-command-item') || []);
      if (event.key === 'Escape') {
        slashPopover.style.display = 'none';
        return;
      }
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        if (items.length > 0) {
          items[selectedQrIndex]?.classList.remove('active');
          selectedQrIndex = (selectedQrIndex + 1) % items.length;
          items[selectedQrIndex]?.classList.add('active');
          items[selectedQrIndex]?.scrollIntoView({ block: 'nearest' });
        }
        return;
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        if (items.length > 0) {
          items[selectedQrIndex]?.classList.remove('active');
          selectedQrIndex = (selectedQrIndex - 1 + items.length) % items.length;
          items[selectedQrIndex]?.classList.add('active');
          items[selectedQrIndex]?.scrollIntoView({ block: 'nearest' });
        }
        return;
      }
      if (event.key === 'Tab' || (event.key === 'Enter' && !event.shiftKey)) {
        event.preventDefault();
        const activeItem = items[selectedQrIndex] || items[0];
        if (activeItem) {
          const id = Number(activeItem.getAttribute('data-qr-id'));
          const found = sub.quickReplies.find((q) => q.id === id);
          if (found) {
            applyQuickReplyToComposer(found);
            return;
          }
        }
      }
    }

    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      if (event.isComposing || event.keyCode === 229) {
        return;
      }
      composerForm?.requestSubmit();
    }
  });

  // Soporte directo para Pegar con Ctrl + V (Imágenes, capturas de pantalla y archivos)
  const handleClipboardPaste = async (e: ClipboardEvent) => {
    const items = e.clipboardData?.items;
    if (!items || items.length === 0) return;

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.type.indexOf('image') !== -1 || (item.kind === 'file' && item.type.startsWith('image/'))) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          try {
            const dataUrl = await readLocalFileAsDataUrl(file);
            sub.pendingAttachment = {
              media_type: 'image',
              media_url: dataUrl,
              media_filename: file.name || `captura_${Date.now()}.png`,
              media_mimetype: file.type || 'image/png',
            };
            rerender();
            const inputAfter = document.getElementById('chat-composer-input') as HTMLTextAreaElement | null;
            inputAfter?.focus();
            showSystemToast('Imagen pegada (Ctrl + V)', 'Captura adjuntada lista para enviar.', 'info');
          } catch (err) {
            showSystemToast('Error al procesar imagen pegada', (err as Error).message, 'danger');
          }
          return;
        }
      }
    }
    // Si se pegó texto, actualizar la vista previa de enlace inmediatamente
    setTimeout(updateComposerLinkPreview, 80);
  };

  composerTextarea?.addEventListener('paste', handleClipboardPaste);

  composerForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!activeConv) return;

    activePreviewUrl = '';
    dismissedPreviewUrl = '';
    if (previewBox) {
      previewBox.style.display = 'none';
      previewBox.innerHTML = '';
    }

    const actionBtn = document.getElementById('btn-chat-action');
    const isMic = actionBtn?.classList.contains('is-mic');

    if (isMic && !sub.pendingAttachment && !composerTextarea?.value.trim()) {
      handleVoiceRecording();
      return;
    }

    const bodyText = composerTextarea?.value.trim() || '';
    const attachment = sub.pendingAttachment;

    if (!bodyText && !attachment) {
      composerTextarea?.focus();
      return;
    }

    if (composerTextarea) {
      composerTextarea.value = '';
      composerTextarea.style.height = 'auto';
      composerTextarea.focus(); // Mantener seleccionado de inmediato
    }
    sub.pendingAttachment = null;
    if (slashPopover) slashPopover.style.display = 'none';
    updateChatActionButtonState();

    const replyId = sub.replyingTo?.id || null;
    const replySender = sub.replyingTo?.sender || '';
    const replyBody = sub.replyingTo?.body || '';
    const replyMediaUrl = sub.replyingTo?.media_url || '';
    const replyMediaType = sub.replyingTo?.media_type || 'none';
    sub.replyingTo = null;

    try {
      const res = await apiFetch<{ success: boolean; message?: OmnichannelMessage }>(
        `/api/inbox/conversations/${activeConv.id}/messages`,
        {
          method: 'POST',
          body: JSON.stringify({
            body: bodyText,
            media_type: attachment?.media_type || 'none',
            media_url: attachment?.media_url || '',
            media_filename: attachment?.media_filename || '',
            media_mimetype: attachment?.media_mimetype || '',
            reply_to_id: replyId,
            reply_to_sender: replySender,
            reply_to_body: replyBody,
            reply_to_media_url: replyMediaUrl,
            reply_to_media_type: replyMediaType,
          }),
        }
      );
      if (res?.message?.id) {
        sub.lastSentMessageId = res.message.id;
      }
      await refreshInbox();

      if (sub.lastSentMessageId) {
        const sentRow = document.querySelector(`.chat-msg-row[data-id="${sub.lastSentMessageId}"]`) as HTMLElement | null;
        if (sentRow) {
          sentRow.scrollIntoView({ behavior: 'smooth', block: 'end' });
          sentRow.classList.add('chat-msg-highlight-pulse');
          setTimeout(() => {
            sentRow.classList.remove('chat-msg-highlight-pulse');
            if (sub.lastSentMessageId === res?.message?.id) {
              sub.lastSentMessageId = null;
            }
          }, 2600);
        }
      }
    } catch (err) {
      showSystemToast('Error al enviar mensaje', (err as Error).message, 'danger');
    } finally {
      // Reenfocar SIEMPRE el campo de mensaje para continuar escribiendo sin necesidad de hacer clic
      const inputAfter = document.getElementById('chat-composer-input') as HTMLTextAreaElement | null;
      inputAfter?.focus();
    }
  });

  // Eventos para Respuestas Rápidas a Mensajes (Botón Citar / Responder)
  document.querySelectorAll<HTMLButtonElement>('.js-reply-msg').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const id = Number(btn.getAttribute('data-id'));
      const sender = btn.getAttribute('data-sender') || 'Contacto';
      const body = btn.getAttribute('data-body') || '';
      const media_type = btn.getAttribute('data-media-type') || 'none';
      const media_url = btn.getAttribute('data-media-url') || '';
      if (!id) return;
      sub.replyingTo = { id, sender, body, media_type, media_url };
      rerender();
      const inputAfter = document.getElementById('chat-composer-input') as HTMLTextAreaElement | null;
      inputAfter?.focus();
    });
  });

  // Doble clic en cualquier fila de mensaje para responder rápidamente (estilo WhatsApp / Telegram)
  document.querySelectorAll<HTMLElement>('.chat-msg-row').forEach((row) => {
    row.addEventListener('dblclick', (e) => {
      e.stopPropagation();
      const id = Number(row.getAttribute('data-id'));
      const sender = row.getAttribute('data-sender') || 'Contacto';
      const body = row.getAttribute('data-body') || '';
      const media_type = row.getAttribute('data-media-type') || 'none';
      const media_url = row.getAttribute('data-media-url') || '';
      if (!id) return;
      sub.replyingTo = { id, sender, body, media_type, media_url };
      rerender();
      const inputAfter = document.getElementById('chat-composer-input') as HTMLTextAreaElement | null;
      inputAfter?.focus();
    });
  });

  // Salto interactivo al hacer clic en un mensaje citado (.chat-quoted-box / .js-jump-to-reply) con resaltado visual
  document.querySelectorAll<HTMLElement>('.js-jump-to-reply').forEach((box) => {
    box.addEventListener('click', (e) => {
      e.stopPropagation();
      const targetId = box.getAttribute('data-target-id');
      if (!targetId) return;
      const targetRow = document.querySelector(`.chat-msg-row[data-id="${targetId}"]`) as HTMLElement | null;
      if (targetRow) {
        targetRow.scrollIntoView({ behavior: 'smooth', block: 'center' });
        targetRow.classList.remove('chat-msg-highlight-pulse');
        void targetRow.offsetWidth; // retrigger reflow
        targetRow.classList.add('chat-msg-highlight-pulse');
        setTimeout(() => {
          targetRow.classList.remove('chat-msg-highlight-pulse');
        }, 2600);
      } else {
        showSystemToast('Mensaje citado', 'El mensaje original se encuentra en el historial anterior.', 'info');
      }
    });
  });

  // Evento para Reenviar Mensaje a otro chat / contacto
  document.querySelectorAll<HTMLButtonElement>('.js-forward-msg').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const messageId = Number(btn.getAttribute('data-id'));
      const sender = btn.getAttribute('data-sender') || '';
      const body = btn.getAttribute('data-body') || '';
      const mediaType = btn.getAttribute('data-media-type') || 'none';
      const mediaUrl = btn.getAttribute('data-media-url') || '';
      const mediaFilename = btn.getAttribute('data-media-filename') || '';
      if (!messageId) return;

      openForwardMessageModal({
        messageId,
        sender,
        body,
        mediaType,
        mediaUrl,
        mediaFilename,
        sub,
        apiFetch,
        refreshInbox,
      });
    });
  });

  // Menú Contextual (Click Derecho) en mensajes de chat (Copiar, Responder, Reenviar, Editar, Eliminar)
  const chatMessagesScroller = document.getElementById('chat-messages-scroller');
  if (chatMessagesScroller) {
    chatMessagesScroller.addEventListener('contextmenu', (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      const row = target?.closest('.chat-msg-row') as HTMLElement | null;
      if (!row) return;

      e.preventDefault();
      e.stopPropagation();

      document.querySelectorAll('.chat-msg-context-menu').forEach((el) => el.remove());

      const msgId = Number(row.getAttribute('data-id'));
      const sender = row.getAttribute('data-sender') || '';
      const body = row.getAttribute('data-body') || '';
      const mediaType = row.getAttribute('data-media-type') || 'none';
      const mediaUrl = row.getAttribute('data-media-url') || '';
      const mediaFilename = row.getAttribute('data-media-filename') || '';
      const isIncoming = row.getAttribute('data-is-incoming') === 'true';
      const isDeleted = row.getAttribute('data-is-deleted') === 'true';

      if (!msgId || isDeleted) return;

      const menu = document.createElement('div');
      menu.className = 'chat-msg-context-menu';

      const canEdit = !isIncoming && !isDeleted && (mediaType === 'none' || Boolean(body));

      menu.innerHTML = `
        <button type="button" class="chat-context-menu-item js-ctx-copy">
          ${svgIcon('copy', 14)}
          <span>Copiar mensaje</span>
        </button>
        <button type="button" class="chat-context-menu-item js-ctx-reply">
          ${svgIcon('cornerUpLeft', 14)}
          <span>Responder</span>
        </button>
        <button type="button" class="chat-context-menu-item js-ctx-forward">
          ${svgIcon('forward', 14)}
          <span>Reenviar</span>
        </button>
        ${
          canEdit
            ? `
          <button type="button" class="chat-context-menu-item js-ctx-edit">
            ${svgIcon('edit', 14)}
            <span>Editar mensaje</span>
          </button>
        `
            : ''
        }
        <div class="chat-context-menu-divider"></div>
        <button type="button" class="chat-context-menu-item danger js-ctx-delete">
          ${svgIcon('trash', 14)}
          <span>Eliminar mensaje</span>
        </button>
      `;

      document.body.appendChild(menu);

      const menuWidth = 195;
      const menuHeight = canEdit ? 210 : 170;
      let posX = e.clientX;
      let posY = e.clientY;

      if (posX + menuWidth > window.innerWidth) {
        posX = window.innerWidth - menuWidth - 12;
      }
      if (posY + menuHeight > window.innerHeight) {
        posY = window.innerHeight - menuHeight - 12;
      }

      menu.style.left = `${Math.max(10, posX)}px`;
      menu.style.top = `${Math.max(10, posY)}px`;

      const removeMenu = () => {
        menu.remove();
        document.removeEventListener('click', onDocClick);
        document.removeEventListener('keydown', onKey);
      };

      const onDocClick = (evt: MouseEvent) => {
        if (!menu.contains(evt.target as Node)) {
          removeMenu();
        }
      };

      const onKey = (evt: KeyboardEvent) => {
        if (evt.key === 'Escape') removeMenu();
      };

      setTimeout(() => {
        document.addEventListener('click', onDocClick);
        document.addEventListener('keydown', onKey);
      }, 10);

      menu.querySelector('.js-ctx-copy')?.addEventListener('click', async () => {
        removeMenu();
        const textToCopy = body || mediaUrl;
        if (textToCopy) {
          try {
            await navigator.clipboard.writeText(textToCopy);
            showSystemToast('Copiado', 'Contenido copiado al portapapeles.', 'info');
          } catch {
            showSystemToast('Error', 'No se pudo copiar al portapapeles.', 'danger');
          }
        }
      });

      menu.querySelector('.js-ctx-reply')?.addEventListener('click', () => {
        removeMenu();
        sub.replyingTo = { id: msgId, sender, body, media_type: mediaType, media_url: mediaUrl };
        rerender();
        const composer = document.getElementById('chat-composer-input') as HTMLTextAreaElement | null;
        composer?.focus();
      });

      menu.querySelector('.js-ctx-forward')?.addEventListener('click', () => {
        removeMenu();
        openForwardMessageModal({
          messageId: msgId,
          sender,
          body,
          mediaType,
          mediaUrl,
          mediaFilename,
          sub,
          apiFetch,
          refreshInbox,
        });
      });

      menu.querySelector('.js-ctx-edit')?.addEventListener('click', () => {
        removeMenu();
        openEditMessageModal({
          messageId: msgId,
          currentBody: body,
          sub,
          apiFetch,
          refreshInbox,
        });
      });

      menu.querySelector('.js-ctx-delete')?.addEventListener('click', async () => {
        removeMenu();
        const confirmed = await showSystemConfirmModal({
          title: '¿Eliminar este mensaje?',
          description: 'El mensaje se marcará como eliminado para todos los participantes.',
          confirmLabel: 'Eliminar Mensaje',
          cancelLabel: 'Cancelar',
          danger: true,
        });
        if (confirmed) {
          try {
            await apiFetch(`/api/inbox/messages/${msgId}`, { method: 'DELETE' });
            showSystemToast('Mensaje eliminado', 'El mensaje ha sido eliminado correctamente.', 'info');
            await refreshInbox();
          } catch (err: any) {
            showSystemToast('Error al eliminar', err.message || 'No se pudo eliminar el mensaje.', 'danger');
          }
        }
      });
    });
  }

  document.querySelector('.js-cancel-reply')?.addEventListener('click', (e) => {
    e.stopPropagation();
    sub.replyingTo = null;
    rerender();
    const inputAfter = document.getElementById('chat-composer-input') as HTMLTextAreaElement | null;
    inputAfter?.focus();
  });

  // Soporte para Arrastrar y Soltar (Drag & Drop) de Archivos (Fotos, Videos, Audios, Docs)
  const chatCol = document.getElementById('chat-main-column');
  const dropzone = document.getElementById('chat-dropzone-overlay');
  if (chatCol && dropzone) {
    let dragCounter = 0;
    chatCol.addEventListener('dragenter', (e) => {
      e.preventDefault();
      e.stopPropagation();
      dragCounter++;
      dropzone.style.display = 'flex';
    });
    chatCol.addEventListener('dragover', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    chatCol.addEventListener('dragleave', (e) => {
      e.preventDefault();
      e.stopPropagation();
      dragCounter--;
      if (dragCounter <= 0) {
        dragCounter = 0;
        dropzone.style.display = 'none';
      }
    });
    chatCol.addEventListener('drop', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      dragCounter = 0;
      dropzone.style.display = 'none';

      const files = e.dataTransfer?.files;
      if (!files || files.length === 0) return;
      const file = files[0];

      if (file.type.startsWith('image/')) {
        const activeConv = sub.conversations.find((c) => c.id === sub.selectedConversationId);
        openWhatsAppPhotoEditor({
          imageFile: file,
          onSend: async (result) => {
            if (!activeConv) return;
            const replyId = sub.replyingTo?.id || null;
            const replySender = sub.replyingTo?.sender || '';
            const replyBody = sub.replyingTo?.body || '';
            const replyMediaUrl = sub.replyingTo?.media_url || '';
            const replyMediaType = sub.replyingTo?.media_type || 'none';
            sub.replyingTo = null;

            try {
              const res = await apiFetch<{ success: boolean; message?: OmnichannelMessage }>(
                `/api/inbox/conversations/${activeConv.id}/messages`,
                {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    body: result.caption || '',
                    sender: 'agent',
                    media_type: 'image',
                    media_url: result.dataUrl,
                    media_filename: result.filename,
                    media_mimetype: 'image/jpeg',
                    reply_to_id: replyId,
                    reply_to_sender: replySender,
                    reply_to_body: replyBody,
                    reply_to_media_url: replyMediaUrl,
                    reply_to_media_type: replyMediaType,
                  }),
                }
              );
              if (res?.message?.id) {
                sub.lastSentMessageId = res.message.id;
              }
              await refreshInbox();

              if (sub.lastSentMessageId) {
                const sentRow = document.querySelector(`.chat-msg-row[data-id="${sub.lastSentMessageId}"]`) as HTMLElement | null;
                if (sentRow) {
                  sentRow.scrollIntoView({ behavior: 'smooth', block: 'end' });
                  sentRow.classList.add('chat-msg-highlight-pulse');
                  setTimeout(() => {
                    sentRow.classList.remove('chat-msg-highlight-pulse');
                    if (sub.lastSentMessageId === res?.message?.id) {
                      sub.lastSentMessageId = null;
                    }
                  }, 2600);
                }
              }
            } catch (err) {
              showSystemToast('Error enviando imagen', (err as Error).message, 'danger');
            } finally {
              const inputAfter = document.getElementById('chat-composer-input') as HTMLTextAreaElement | null;
              inputAfter?.focus();
            }
          },
        });
        return;
      }

      try {
        const dataUrl = await readLocalFileAsDataUrl(file);
        sub.pendingAttachment = {
          media_type: detectMediaTypeFromMime(file.type),
          media_url: dataUrl,
          media_filename: file.name,
          media_mimetype: file.type || 'application/octet-stream',
        };
        rerender();
        const inputAfter = document.getElementById('chat-composer-input') as HTMLTextAreaElement | null;
        inputAfter?.focus();
      } catch (err) {
        showSystemToast('Error adjuntando archivo', (err as Error).message, 'danger');
      }
    });
  }

  // Envío de Campaña Masiva por WhatsApp Cloud API
  document.getElementById('btn-open-broadcast-modal')?.addEventListener('click', openBroadcastCampaignModal);

  // Apertura de Visor Multimedia Pantalla Completa (Fotos, Videos, Documentos)
  document.querySelectorAll('.js-open-media-lightbox').forEach((el) => {
    el.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const type = (el.getAttribute('data-media-type') || 'image') as 'image' | 'video' | 'document';
      const url = el.getAttribute('data-media-url') || '';
      const title = el.getAttribute('data-media-title') || 'Archivo adjunto';
      if (url) {
        openMediaLightboxModal({ mediaType: type, mediaUrl: url, mediaTitle: title });
      }
    });
  });

  // Gesto Táctil de Deslizar para Responder (Swipe to Reply) en Móvil y APK
  const messagesScroller = document.getElementById('chat-messages-scroller');
  if (messagesScroller) {
    bindSwipeToReplyEvents(messagesScroller, (item) => {
      sub.replyingTo = item;
      rerender();
      const composer = document.getElementById('chat-composer-input') as HTMLTextAreaElement | null;
      composer?.focus();
    });
  }

  // Banner de Permiso de Notificaciones en Tiempo Real
  document.getElementById('btn-request-notif-permission')?.addEventListener('click', async () => {
    if (typeof Notification !== 'undefined') {
      try {
        const perm = await Notification.requestPermission();
        if (perm === 'granted') {
          showSystemToast('Notificaciones activadas', 'Recibirás alertas en tiempo real de nuevos mensajes.', 'success');
          playNotificationSound();
        }
        rerender();
      } catch {
        // Ignorar
      }
    }
  });

  document.getElementById('btn-dismiss-notif-banner')?.addEventListener('click', () => {
    sessionStorage.setItem('nexus_dismiss_notif_banner', '1');
    const banner = document.getElementById('inbox-notification-banner');
    if (banner) banner.style.display = 'none';
  });

  // Botón para Iniciar Nuevo Chat / Añadir Contacto
  document.querySelectorAll('.js-opt-new-contact').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (pcDropdown) pcDropdown.style.display = 'none';
      if (mobileSheet) mobileSheet.style.display = 'none';
      openNewContactModal({ sub, apiFetch, refreshInbox, rerender });
    });
  });

  // Hidratar tarjetas de Link Preview para enlaces en mensajes
  hydrateLinkPreviews().catch(() => {});
}

export function bindTabConnectionsEvents(callbacks: {
  sub: OmnichannelSubState;
  apiFetch: <T = any>(url: string, options?: RequestInit) => Promise<T>;
  rerender: () => void;
}): void {
  const { sub, apiFetch, rerender } = callbacks;
  const conn = sub.connections || ({} as any);
  if (!conn) return;

  clearLiveTimers();

  if (conn.wa_active_mode === 'qr') {
    const qrToken = localStorage.getItem('nexus_crm_token');
    if (qrToken && typeof EventSource !== 'undefined') {
      const qrEs = new EventSource(`/api/inbox/events?token=${encodeURIComponent(qrToken)}`);
      activeQrEventSource = qrEs;
      qrEs.addEventListener('wa.status', (ev: MessageEvent) => {
        if (!document.getElementById('wa-qr-live-panel')) {
          clearLiveTimers();
          return;
        }
        try {
          const st = JSON.parse(ev.data) as {
            status: 'connected' | 'awaiting_scan' | 'disconnected';
            qrDataUrl: string | null;
            phone: string | null;
            device: string | null;
          };
          const prevStatus = sub.connections?.wa_qr_status;
          if (sub.connections) {
            sub.connections.wa_qr_status = st.status;
            sub.connections.wa_qr_session_code = st.qrDataUrl || '';
            if (st.phone) sub.connections.wa_qr_phone = st.phone;
            if (st.device) sub.connections.wa_qr_device = st.device;
          }
          if (prevStatus !== 'connected' && st.status === 'connected') {
            showSystemToast(
              '¡WhatsApp Vinculado en Tiempo Real!',
              `Su dispositivo ${st.phone || ''} se ha sincronizado exitosamente con el Servidor QR Interno.`,
              'success'
            );
            rerender();
            return;
          }
          const qrImg = document.getElementById('wa-real-qr-img') as HTMLImageElement | null;
          if (qrImg && st.status === 'awaiting_scan' && st.qrDataUrl?.startsWith('data:image/')) {
            qrImg.src = st.qrDataUrl;
          } else if (prevStatus !== st.status) {
            rerender();
          }
        } catch {}
      });
    }

    activeQrPollTimer = window.setInterval(async () => {
      if (!document.getElementById('wa-qr-live-panel')) {
        clearLiveTimers();
        return;
      }
      try {
        const res = await apiFetch<{ connections: ChannelConnections }>('/api/connections');
        const next = res.connections;
        const prevStatus = sub.connections?.wa_qr_status;
        const prevCode = sub.connections?.wa_qr_session_code;

        if (prevStatus !== 'connected' && next.wa_qr_status === 'connected') {
          sub.connections = next;
          showSystemToast(
            '¡WhatsApp Vinculado en Tiempo Real!',
            `Su dispositivo ${next.wa_qr_phone} se ha sincronizado exitosamente con el Servidor QR Interno.`,
            'success'
          );
          rerender();
          return;
        }

        if (next.wa_qr_status !== prevStatus || next.wa_qr_session_code !== prevCode) {
          sub.connections = next;
          const qrImg = document.getElementById('wa-real-qr-img') as HTMLImageElement | null;
          if (
            qrImg &&
            next.wa_qr_status === 'awaiting_scan' &&
            next.wa_qr_session_code?.startsWith('data:image/')
          ) {
            qrImg.src = next.wa_qr_session_code;
          } else {
            rerender();
          }
        }
      } catch {
        // Ignorar errores de red temporales en polling
      }
    }, 15000);
  }

  document.querySelectorAll('.js-select-wa-mode').forEach((card) => {
    card.addEventListener('click', async () => {
      const mode = card.getAttribute('data-mode') as 'qr' | 'api';
      if (!mode || conn.wa_active_mode === mode) return;
      try {
        const res = await apiFetch<{ connections: ChannelConnections }>('/api/connections', {
          method: 'PUT',
          body: JSON.stringify({ wa_active_mode: mode }),
        });
        sub.connections = res.connections;
        showSystemToast(
          mode === 'qr' ? 'Modo Servidor QR Activado' : 'Modo Octuvia API Activado',
          mode === 'qr'
            ? 'WhatsApp operará mediante código QR interno (compatible con WhatsApp Normal y Business).'
            : 'Se habilitó la integración omnicanal con Octuvia API (https://api.octuvia.com/v1).',
          'info'
        );
        rerender();
      } catch (err) {
        showSystemToast('Error cambiando modalidad', (err as Error).message, 'danger');
      }
    });
  });

  document.getElementById('btn-wa-qr-generate')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget as HTMLButtonElement;
    btn.disabled = true;
    try {
      const phone = (document.getElementById('conn-wa-qr-phone') as HTMLInputElement | null)?.value;
      const res = await apiFetch<{ connections: ChannelConnections }>('/api/connections/whatsapp-qr/action', {
        method: 'POST',
        body: JSON.stringify({ action: 'generate_qr', phone }),
      });
      sub.connections = res.connections;
      showSystemToast(
        'Nuevo Código QR Oficial Generado',
        'Abra WhatsApp o WhatsApp Business -> Dispositivos vinculados -> Vincular un dispositivo y escanee el código.',
        'info'
      );
      rerender();
    } catch (err) {
      showSystemToast('Error generando QR', (err as Error).message, 'danger');
      btn.disabled = false;
    }
  });

  document.getElementById('btn-wa-qr-disconnect')?.addEventListener('click', async () => {
    const ok = await showSystemConfirmModal({
      title: '¿Desvincular sesión QR de WhatsApp?',
      description: 'El servidor interno dejará de recibir mensajes hasta que vuelva a escanear un código QR.',
      confirmLabel: 'Sí, desvincular QR',
      danger: true,
    });
    if (!ok) return;

    try {
      const res = await apiFetch<{ connections: ChannelConnections }>('/api/connections/whatsapp-qr/action', {
        method: 'POST',
        body: JSON.stringify({ action: 'disconnect' }),
      });
      sub.connections = res.connections;
      showSystemToast('Sesión QR cerrada', 'El dispositivo fue desvinculado.', 'warning');
      rerender();
    } catch (err) {
      showSystemToast('Error al desconectar', (err as Error).message, 'danger');
    }
  });

  document.getElementById('btn-copy-webhook')?.addEventListener('click', (e) => {
    const url = (e.currentTarget as HTMLElement).getAttribute('data-url') || '';
    navigator.clipboard?.writeText(url).catch(() => {});
    showSystemToast('Webhook Copiado', `URL copiada al portapapeles: ${url}`, 'info');
  });

  // Verificación y Desconexión de Redes Sociales (Facebook, Instagram, TikTok)
  document.querySelector('.js-verify-fb-conn')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget as HTMLButtonElement;
    btn.disabled = true;
    const token = (document.getElementById('conn-fb-token') as HTMLInputElement | null)?.value?.trim();
    const pageId = (document.getElementById('conn-fb-page-id') as HTMLInputElement | null)?.value?.trim();
    const pageName = (document.getElementById('conn-fb-page-name') as HTMLInputElement | null)?.value?.trim();

    try {
      const res = await apiFetch<{
        success: boolean;
        connections: ChannelConnections;
        pageName: string;
        pageId: string;
        syncedConversations: number;
        syncedMessages: number;
      }>('/api/connections/facebook/verify', {
        method: 'POST',
        body: JSON.stringify({ token, page_id: pageId, page_name: pageName }),
      });
      sub.connections = res.connections;
      showSystemToast(
        'Facebook Conectado y Verificado',
        `Página "${res.pageName}" vinculada exitosamente. Se sincronizaron ${res.syncedConversations} chats y ${res.syncedMessages} mensajes.`,
        'success'
      );
      rerender();
    } catch (err) {
      showSystemToast('Error al verificar Facebook', (err as Error).message, 'danger');
      btn.disabled = false;
    }
  });

  document.querySelector('.js-disconnect-fb-conn')?.addEventListener('click', async () => {
    try {
      const res = await apiFetch<{ connections: ChannelConnections }>('/api/connections/facebook/disconnect', {
        method: 'POST',
      });
      sub.connections = res.connections;
      showSystemToast('Facebook Desconectado', 'La Fan Page fue desvinculada de la bandeja.', 'info');
      rerender();
    } catch (err) {
      showSystemToast('Error al desconectar', (err as Error).message, 'danger');
    }
  });

  document.querySelector('.js-verify-ig-conn')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget as HTMLButtonElement;
    btn.disabled = true;
    const username = (document.getElementById('conn-ig-username') as HTMLInputElement | null)?.value?.trim();
    const account_id = (document.getElementById('conn-ig-id') as HTMLInputElement | null)?.value?.trim();
    const token = (document.getElementById('conn-ig-token') as HTMLInputElement | null)?.value?.trim();

    try {
      const res = await apiFetch<{ success: boolean; connections: ChannelConnections }>('/api/connections/instagram/verify', {
        method: 'POST',
        body: JSON.stringify({ username, account_id, token }),
      });
      sub.connections = res.connections;
      showSystemToast('Instagram Conectado', 'Cuenta profesional de Instagram vinculada con éxito.', 'success');
      rerender();
    } catch (err) {
      showSystemToast('Error al verificar Instagram', (err as Error).message, 'danger');
      btn.disabled = false;
    }
  });

  document.querySelector('.js-disconnect-ig-conn')?.addEventListener('click', async () => {
    try {
      const res = await apiFetch<{ connections: ChannelConnections }>('/api/connections/instagram/disconnect', {
        method: 'POST',
      });
      sub.connections = res.connections;
      showSystemToast('Instagram Desconectado', 'La cuenta de Instagram fue desvinculada.', 'info');
      rerender();
    } catch (err) {
      showSystemToast('Error al desconectar', (err as Error).message, 'danger');
    }
  });

  document.querySelector('.js-verify-tt-conn')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget as HTMLButtonElement;
    btn.disabled = true;
    const handle = (document.getElementById('conn-tt-handle') as HTMLInputElement | null)?.value?.trim();
    const client_key = (document.getElementById('conn-tt-key') as HTMLInputElement | null)?.value?.trim();
    const token = (document.getElementById('conn-tt-token') as HTMLInputElement | null)?.value?.trim();

    try {
      const res = await apiFetch<{ success: boolean; connections: ChannelConnections }>('/api/connections/tiktok/verify', {
        method: 'POST',
        body: JSON.stringify({ handle, client_key, token }),
      });
      sub.connections = res.connections;
      showSystemToast('TikTok Conectado', 'Perfil comercial de TikTok vinculado con éxito.', 'success');
      rerender();
    } catch (err) {
      showSystemToast('Error al verificar TikTok', (err as Error).message, 'danger');
      btn.disabled = false;
    }
  });

  document.querySelector('.js-disconnect-tt-conn')?.addEventListener('click', async () => {
    try {
      const res = await apiFetch<{ connections: ChannelConnections }>('/api/connections/tiktok/disconnect', {
        method: 'POST',
      });
      sub.connections = res.connections;
      showSystemToast('TikTok Desconectado', 'El perfil comercial de TikTok fue desvinculado.', 'info');
      rerender();
    } catch (err) {
      showSystemToast('Error al desconectar', (err as Error).message, 'danger');
    }
  });

  // Acciones en vivo de Octuvia API (Connect Link, Cuentas, Plantillas)
  const renderOctuviaResult = (title: string, payload: any) => {
    const box = document.getElementById('octuvia-api-result-box');
    if (!box) return;
    box.style.display = 'block';
    box.innerHTML = `<strong style="display:block;margin-bottom:0.35rem;">${escapeHtml(title)}</strong><pre style="margin:0;white-space:pre-wrap;word-break:break-word;font-size:0.74rem;opacity:0.9;">${escapeHtml(JSON.stringify(payload, null, 2))}</pre>`;
  };

  document.getElementById('btn-octuvia-connect-link')?.addEventListener('click', async () => {
    const apiKey = (document.getElementById('conn-octuvia-api-key') as HTMLInputElement | null)?.value?.trim();
    const platform = (document.getElementById('conn-octuvia-platform') as HTMLSelectElement | null)?.value || 'whatsapp';
    try {
      const res = await apiFetch<any>('/api/octuvia/connect-links', {
        method: 'POST',
        body: JSON.stringify({ api_key: apiKey, platform }),
      });
      renderOctuviaResult(`Connect Link (${platform})`, res);
      if (res?.url) window.open(res.url, '_blank', 'noopener,noreferrer');
    } catch (err: any) {
      showSystemToast('Octuvia Connect Link', err.message, 'danger');
    }
  });

  document.getElementById('btn-octuvia-list-accounts')?.addEventListener('click', async () => {
    const apiKey = (document.getElementById('conn-octuvia-api-key') as HTMLInputElement | null)?.value?.trim() || '';
    try {
      const res = await apiFetch<any>(`/api/octuvia/accounts?api_key=${encodeURIComponent(apiKey)}`);
      renderOctuviaResult('Cuentas conectadas en Octuvia', res);
    } catch (err: any) {
      showSystemToast('Octuvia Cuentas', err.message, 'danger');
    }
  });

  document.getElementById('btn-octuvia-list-templates')?.addEventListener('click', async () => {
    const accountId = (document.getElementById('conn-octuvia-account-id') as HTMLInputElement | null)?.value?.trim() || '';
    try {
      const res = await apiFetch<any>(`/api/octuvia/templates?account_id=${encodeURIComponent(accountId)}`);
      renderOctuviaResult('Plantillas de WhatsApp (Octuvia)', res);
    } catch (err: any) {
      showSystemToast('Octuvia Plantillas', err.message, 'danger');
    }
  });

  document.getElementById('btn-save-all-connections')?.addEventListener('click', async () => {
    const val = (id: string) => (document.getElementById(id) as HTMLInputElement | null)?.value?.trim();
    const chk = (id: string) => (document.getElementById(id) as HTMLInputElement | null)?.checked;

    const payload: Partial<ChannelConnections> = {
      wa_qr_phone: val('conn-wa-qr-phone') ?? conn.wa_qr_phone,
      wa_qr_device: val('conn-wa-qr-device') ?? conn.wa_qr_device,
      octuvia_api_key: val('conn-octuvia-api-key') ?? conn.octuvia_api_key,
      octuvia_account_id: val('conn-octuvia-account-id') ?? conn.octuvia_account_id,
      octuvia_webhook_secret: val('conn-octuvia-webhook-secret') ?? conn.octuvia_webhook_secret,
      octuvia_platform:
        (document.getElementById('conn-octuvia-platform') as HTMLSelectElement | null)?.value ??
        conn.octuvia_platform,
      wa_mass_messaging_enabled: chk('conn-wa-mass-enabled') ?? conn.wa_mass_messaging_enabled,
      wa_chatbot_enabled: chk('conn-wa-chatbot-enabled') ?? conn.wa_chatbot_enabled,
      wa_chatbot_prompt:
        (document.getElementById('conn-wa-chatbot-prompt') as HTMLTextAreaElement | null)?.value?.trim() ??
        conn.wa_chatbot_prompt,

      fb_page_name: val('conn-fb-page-name') ?? conn.fb_page_name,
      fb_page_id: val('conn-fb-page-id') ?? conn.fb_page_id,
      fb_access_token: val('conn-fb-token') ?? conn.fb_access_token,
      fb_auto_sync: chk('conn-fb-sync') ?? conn.fb_auto_sync,

      ig_username: val('conn-ig-username') ?? conn.ig_username,
      ig_account_id: val('conn-ig-id') ?? conn.ig_account_id,
      ig_access_token: val('conn-ig-token') ?? conn.ig_access_token,
      ig_sync_stories: chk('conn-ig-stories') ?? conn.ig_sync_stories,

      tt_account_handle: val('conn-tt-handle') ?? conn.tt_account_handle,
      tt_client_key: val('conn-tt-key') ?? conn.tt_client_key,
      tt_access_token: val('conn-tt-token') ?? conn.tt_access_token,
      tt_sync_leads: chk('conn-tt-leads') ?? conn.tt_sync_leads,

      r2_account_id: val('conn-r2-account-id') ?? conn.r2_account_id ?? '',
      r2_bucket_name: val('conn-r2-bucket') ?? conn.r2_bucket_name ?? '',
      r2_access_key_id: val('conn-r2-access-key') ?? conn.r2_access_key_id ?? '',
      r2_secret_access_key: val('conn-r2-secret-key') ?? conn.r2_secret_access_key ?? '',
      r2_public_url: val('conn-r2-public-url') ?? conn.r2_public_url ?? '',

      ai_enabled: chk('conn-ai-enabled') ?? Boolean(conn.ai_enabled),
      ai_provider:
        ((document.getElementById('conn-ai-provider') as HTMLSelectElement | null)?.value as any) ??
        conn.ai_provider ??
        'gemini',
      ai_api_key: val('conn-ai-api-key') ?? conn.ai_api_key ?? '',
      ai_base_url: val('conn-ai-base-url') ?? conn.ai_base_url ?? '',
      ai_model: val('conn-ai-model') ?? conn.ai_model ?? 'gemini-3.5-flash-lite',
      ai_embedding_model: val('conn-ai-embedding-model') ?? conn.ai_embedding_model ?? 'gemini-embedding-001',
      ai_temperature: Number(val('conn-ai-temperature') ?? conn.ai_temperature ?? 0.4),
      ai_max_tokens: Number(val('conn-ai-max-tokens') ?? conn.ai_max_tokens ?? 600),
    };

    try {
      const res = await apiFetch<{ connections: ChannelConnections }>('/api/connections', {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      sub.connections = res.connections;
      showSystemToast(
        'Conexiones Guardadas',
        'Los parámetros de canales y almacenamiento Cloudflare R2 se han actualizado.',
        'success'
      );
      rerender();
    } catch (err) {
      showSystemToast('Error guardando conexiones', (err as Error).message, 'danger');
    }
  });

  // Probar conexión a Cloudflare R2
  document.getElementById('btn-test-r2-conn')?.addEventListener('click', async () => {
    const btn = document.getElementById('btn-test-r2-conn') as HTMLButtonElement | null;
    if (btn) btn.disabled = true;
    const val = (id: string) => (document.getElementById(id) as HTMLInputElement | null)?.value.trim() || '';
    try {
      const res = await apiFetch<{ ok: boolean; message: string }>('/api/storage/r2/test', {
        method: 'POST',
        body: JSON.stringify({
          r2_account_id: val('conn-r2-account-id'),
          r2_bucket_name: val('conn-r2-bucket'),
          r2_access_key_id: val('conn-r2-access-key'),
          r2_secret_access_key: val('conn-r2-secret-key'),
          r2_public_url: val('conn-r2-public-url'),
        }),
      });
      showSystemToast(
        res.ok ? 'Cloudflare R2 Conectado' : 'Error de Conexión R2',
        res.message,
        res.ok ? 'success' : 'warning'
      );
    } catch (err) {
      showSystemToast('Error probando Cloudflare R2', (err as Error).message, 'danger');
    } finally {
      if (btn) btn.disabled = false;
    }
  });

  // Autocompletar modelos sugeridos al cambiar proveedor IA
  document.getElementById('conn-ai-provider')?.addEventListener('change', (ev) => {
    const provider = (ev.target as HTMLSelectElement).value;
    const modelInput = document.getElementById('conn-ai-model') as HTMLInputElement | null;
    const embInput = document.getElementById('conn-ai-embedding-model') as HTMLInputElement | null;
    if (provider === 'gemini') {
      if (modelInput && (!modelInput.value || modelInput.value.startsWith('gpt-'))) modelInput.value = 'gemini-3.5-flash-lite';
      if (embInput && (!embInput.value || embInput.value.startsWith('text-embedding'))) embInput.value = 'gemini-embedding-001';
    } else if (provider === 'openai') {
      if (modelInput && (!modelInput.value || modelInput.value.startsWith('gemini-'))) modelInput.value = 'gpt-4o-mini';
      if (embInput && (!embInput.value || embInput.value.startsWith('gemini-'))) embInput.value = 'text-embedding-3-small';
    }
  });

  // Probar conexión del Motor de IA
  document.getElementById('btn-test-ai-conn')?.addEventListener('click', async () => {
    const btn = document.getElementById('btn-test-ai-conn') as HTMLButtonElement | null;
    if (btn) btn.disabled = true;
    const val = (id: string) => (document.getElementById(id) as HTMLInputElement | null)?.value.trim() || '';
    try {
      const res = await apiFetch<{ ok: boolean; message: string; latencyMs?: number }>('/api/connections/ai/test', {
        method: 'POST',
        body: JSON.stringify({
          ai_provider: (document.getElementById('conn-ai-provider') as HTMLSelectElement | null)?.value || 'gemini',
          ai_api_key: val('conn-ai-api-key'),
          ai_base_url: val('conn-ai-base-url'),
          ai_model: val('conn-ai-model'),
          ai_embedding_model: val('conn-ai-embedding-model'),
          ai_temperature: Number(val('conn-ai-temperature') || 0.4),
          ai_max_tokens: Number(val('conn-ai-max-tokens') || 600),
        }),
      });
      showSystemToast(
        res.ok ? 'Motor IA Conectado' : 'Error de Conexión IA',
        res.message,
        res.ok ? 'success' : 'warning'
      );
    } catch (err) {
      showSystemToast('Error probando Motor IA', (err as Error).message, 'danger');
    } finally {
      if (btn) btn.disabled = false;
    }
  });
}
