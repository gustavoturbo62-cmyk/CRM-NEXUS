import { svgIcon } from './icons';
import { showSystemToast, showSystemConfirmModal } from './theme-engine';
import type { GodModeOverview, StorageUsageSummary, SystemSettings } from './types';

export type GodModeTab = 'diagnostico' | 'plan' | 'archivos' | 'cuentas';

export interface GodModeState {
  activeTab: GodModeTab;
  loading: boolean;
  overview: GodModeOverview | null;
}

export function formatBytes(bytes: number): string {
  const b = Number(bytes || 0);
  if (b <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(b) / Math.log(1024)));
  const val = b / Math.pow(1024, i);
  return `${val >= 100 ? val.toFixed(0) : val >= 10 ? val.toFixed(1) : val.toFixed(2)} ${units[i]}`;
}

export function formatUptime(sec: number): string {
  const s = Math.max(0, Math.floor(sec || 0));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m ${s % 60}s`;
}

/**
 * Comprime imágenes en el navegador (Canvas -> WebP, máx 1600px, calidad 0.80)
 * reduciendo el peso un 80%-95% antes de enviarlas al servidor / Cloudflare R2.
 */
export async function compressImageFileToDataUrl(
  file: File,
  maxDim = 1600,
  quality = 0.8
): Promise<{ dataUrl: string; mimeType: string; originalSize: number; compressedSize: number }> {
  const originalSize = file.size || 0;
  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('No se pudo leer la imagen.'));
    reader.readAsDataURL(file);
  });

  // No recomprimir SVGs o GIFs animados
  if (file.type === 'image/svg+xml' || file.type === 'image/gif') {
    return {
      dataUrl: rawDataUrl,
      mimeType: file.type,
      originalSize,
      compressedSize: originalSize,
    };
  }

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Imagen inválida'));
      el.src = rawDataUrl;
    });

    let width = img.naturalWidth || img.width;
    let height = img.naturalHeight || img.height;
    if (width > maxDim || height > maxDim) {
      const ratio = Math.min(maxDim / width, maxDim / height);
      width = Math.max(1, Math.round(width * ratio));
      height = Math.max(1, Math.round(height * ratio));
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return { dataUrl: rawDataUrl, mimeType: file.type, originalSize, compressedSize: originalSize };
    }
    ctx.drawImage(img, 0, 0, width, height);

    const webpUrl = canvas.toDataURL('image/webp', quality);
    const chosenUrl = webpUrl.startsWith('data:image/webp')
      ? webpUrl
      : canvas.toDataURL('image/jpeg', quality);

    const estBytes = Math.round(((chosenUrl.split(',')[1] || '').length * 3) / 4);
    if (estBytes > 0 && estBytes < originalSize) {
      return {
        dataUrl: chosenUrl,
        mimeType: chosenUrl.startsWith('data:image/webp') ? 'image/webp' : 'image/jpeg',
        originalSize,
        compressedSize: estBytes,
      };
    }
    return { dataUrl: rawDataUrl, mimeType: file.type, originalSize, compressedSize: originalSize };
  } catch {
    return { dataUrl: rawDataUrl, mimeType: file.type, originalSize, compressedSize: originalSize };
  }
}

function getStorageBarColor(percent: number): string {
  if (percent >= 92) return '#ef4444';
  if (percent >= 75) return '#f59e0b';
  return 'var(--widget-accent)';
}

const SUPPORT_WHATSAPP_NUMBER = '51998289752';

export function buildStorageUpgradeWhatsAppUrl(
  commercialName: string,
  ruc: string,
  extraPriceUsd: number,
  customUrl?: string
): string {
  if (customUrl && customUrl.trim()) return customUrl.trim();
  const text = `Hola, soy de ${commercialName || 'mi empresa'}${ruc ? ` (RUC ${ruc})` : ''}. Solicito ampliar el almacenamiento de mi cuenta CRM (+$${extraPriceUsd.toFixed(2)} USD/mes adicionales).`;
  return `https://wa.me/${SUPPORT_WHATSAPP_NUMBER}?text=${encodeURIComponent(text)}`;
}

export function buildPlanRenewalWhatsAppUrl(
  commercialName: string,
  ruc: string,
  planName: string
): string {
  const text = `Hola, soy de ${commercialName || 'mi empresa'}${ruc ? ` (RUC ${ruc})` : ''}. Deseo renovar mi ${planName || 'plan CRM'} para mantener activa mi cuenta.`;
  return `https://wa.me/${SUPPORT_WHATSAPP_NUMBER}?text=${encodeURIComponent(text)}`;
}

export function formatShortDate(isoDate?: string): string {
  if (!isoDate) return 'No definida';
  const parts = isoDate.split('-');
  if (parts.length === 3) return `${parts[2]}/${parts[1]}/${parts[0]}`;
  return isoDate;
}

const M3_MONTH_NAMES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
];
const M3_WEEKDAYS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];

/**
 * Selector de Fecha Global estilo Material Design 3 (reutilizable en todo el sistema)
 */
export function openM3DatePicker(options: {
  title: string;
  initialValue: string;
  onSelect: (isoDate: string) => void;
}): void {
  document.getElementById('m3-datepicker-backdrop')?.remove();

  const today = new Date();
  const parseIso = (v: string): Date => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v || '').trim());
    if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return new Date(today.getFullYear(), today.getMonth(), today.getDate());
  };
  const toIso = (d: Date): string =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  let selectedDate = parseIso(options.initialValue);
  let viewYear = selectedDate.getFullYear();
  let viewMonth = selectedDate.getMonth();

  const backdrop = document.createElement('dialog');
  backdrop.id = 'm3-datepicker-backdrop';
  backdrop.className = 'm3-datepicker-backdrop';

  const close = () => {
    backdrop.classList.remove('open');
    document.removeEventListener('keydown', onEsc);
    setTimeout(() => {
      try {
        if (backdrop.open) backdrop.close();
      } catch {}
      backdrop.remove();
    }, 180);
  };
  const onEsc = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    }
  };
  document.addEventListener('keydown', onEsc);
  backdrop.addEventListener('cancel', (e) => {
    e.preventDefault();
    close();
  });

  const renderCalendar = () => {
    const firstDay = new Date(viewYear, viewMonth, 1);
    const startOffset = (firstDay.getDay() + 6) % 7; // Monday = 0
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const todayIso = toIso(today);
    const selIso = toIso(selectedDate);

    const cells: string[] = [];
    for (let i = 0; i < startOffset; i++) {
      cells.push(`<span class="m3-dp-empty"></span>`);
    }
    for (let day = 1; day <= daysInMonth; day++) {
      const iso = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const isSelected = iso === selIso;
      const isToday = iso === todayIso;
      cells.push(
        `<button type="button" class="m3-dp-day ${isSelected ? 'selected' : ''} ${isToday ? 'today' : ''}" data-iso="${iso}">${day}</button>`
      );
    }

    backdrop.innerHTML = `
      <div class="m3-datepicker-dialog" role="dialog" aria-modal="true">
        <div class="m3-dp-header">
          <span class="m3-dp-eyebrow">${options.title}</span>
          <div class="m3-dp-selected-display">
            ${selectedDate.getDate()} de ${M3_MONTH_NAMES[selectedDate.getMonth()]} ${selectedDate.getFullYear()}
          </div>
        </div>
        <div class="m3-dp-nav">
          <button type="button" class="btn-icon-circle" id="m3-dp-prev" aria-label="Mes anterior">
            ${svgIcon('arrowLeft', 16)}
          </button>
          <div class="m3-dp-month-label">${M3_MONTH_NAMES[viewMonth]} ${viewYear}</div>
          <button type="button" class="btn-icon-circle" id="m3-dp-next" aria-label="Mes siguiente">
            ${svgIcon('chevronRight', 16)}
          </button>
        </div>
        <div class="m3-dp-weekdays">
          ${M3_WEEKDAYS.map((w) => `<span>${w}</span>`).join('')}
        </div>
        <div class="m3-dp-grid">${cells.join('')}</div>
        <div class="m3-dp-footer">
          <button type="button" class="btn btn-secondary btn-sm" id="m3-dp-today">Hoy</button>
          <div style="display:flex;gap:0.45rem;">
            <button type="button" class="btn btn-secondary btn-sm" id="m3-dp-cancel">Cancelar</button>
            <button type="button" class="btn btn-primary btn-sm" id="m3-dp-ok">Aplicar</button>
          </div>
        </div>
      </div>
    `;

    backdrop.querySelector('#m3-dp-prev')?.addEventListener('click', () => {
      viewMonth -= 1;
      if (viewMonth < 0) {
        viewMonth = 11;
        viewYear -= 1;
      }
      renderCalendar();
    });
    backdrop.querySelector('#m3-dp-next')?.addEventListener('click', () => {
      viewMonth += 1;
      if (viewMonth > 11) {
        viewMonth = 0;
        viewYear += 1;
      }
      renderCalendar();
    });
    backdrop.querySelector('#m3-dp-today')?.addEventListener('click', () => {
      selectedDate = new Date(today.getFullYear(), today.getMonth(), today.getDate());
      viewYear = selectedDate.getFullYear();
      viewMonth = selectedDate.getMonth();
      renderCalendar();
    });
    backdrop.querySelectorAll('.m3-dp-day').forEach((btn) => {
      btn.addEventListener('click', () => {
        const iso = btn.getAttribute('data-iso') || '';
        selectedDate = parseIso(iso);
        renderCalendar();
      });
    });
    backdrop.querySelector('#m3-dp-cancel')?.addEventListener('click', close);
    backdrop.querySelector('#m3-dp-ok')?.addEventListener('click', () => {
      options.onSelect(toIso(selectedDate));
      close();
    });
  };

  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) close();
  });

  document.body.appendChild(backdrop);
  renderCalendar();
  if (typeof backdrop.showModal === 'function') {
    backdrop.showModal();
  }
  requestAnimationFrame(() => backdrop.classList.add('open'));
}

/**
 * Menú Desplegable Global estilo Material Design 3 para todos los <select> del sistema
 */
export function openM3SelectPopover(selectEl: HTMLSelectElement): void {
  const existing = document.getElementById('m3-select-popover-layer');
  if (existing) {
    const prevTarget = existing.getAttribute('data-for-select-id');
    existing.remove();
    if (prevTarget && prevTarget === (selectEl.id || '__anon__')) {
      return;
    }
  }

  const options = Array.from(selectEl.options);
  if (options.length === 0) return;

  const rect = selectEl.getBoundingClientRect();
  const layer = document.createElement('div');
  layer.id = 'm3-select-popover-layer';
  layer.className = 'm3-select-layer';
  layer.setAttribute('data-for-select-id', selectEl.id || '__anon__');

  const panel = document.createElement('div');
  panel.className = 'm3-select-popover';
  const width = Math.max(rect.width, 220);
  panel.style.width = `${Math.min(width, window.innerWidth - 20)}px`;

  const showSearch = options.length > 6;
  let query = '';

  const close = () => {
    panel.classList.remove('open');
    document.removeEventListener('keydown', onKey);
    window.removeEventListener('resize', close);
    setTimeout(() => layer.remove(), 140);
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') close();
  };
  document.addEventListener('keydown', onKey);
  window.addEventListener('resize', close);

  const renderOptions = () => {
    const q = query.trim().toLowerCase();
    const filtered = q
      ? options.filter((o) => o.text.toLowerCase().includes(q))
      : options;

    const listEl = panel.querySelector('.m3-select-list');
    if (!listEl) return;
    if (filtered.length === 0) {
      listEl.innerHTML = `<div class="m3-select-empty">Sin coincidencias</div>`;
      return;
    }
    listEl.innerHTML = filtered
      .map((opt) => {
        const isSel = opt.value === selectEl.value;
        const disabledAttr = opt.disabled ? 'disabled' : '';
        return `
          <button type="button" class="m3-select-option ${isSel ? 'selected' : ''}" data-val="${opt.value.replace(/"/g, '&quot;')}" ${disabledAttr}>
            <span class="m3-select-opt-label">${opt.text}</span>
            ${isSel ? `<span class="m3-select-opt-check">${svgIcon('check', 14)}</span>` : ''}
          </button>
        `;
      })
      .join('');

    listEl.querySelectorAll('.m3-select-option').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = btn.getAttribute('data-val') ?? '';
        selectEl.value = val;
        selectEl.dispatchEvent(new Event('input', { bubbles: true }));
        selectEl.dispatchEvent(new Event('change', { bubbles: true }));
        close();
      });
    });
  };

  panel.innerHTML = `
    ${
      showSearch
        ? `<div class="m3-select-search-wrap">
            ${svgIcon('search', 14)}
            <input type="text" class="m3-select-search" placeholder="Buscar opción..." />
          </div>`
        : ''
    }
    <div class="m3-select-list" role="listbox"></div>
  `;

  layer.appendChild(panel);
  layer.addEventListener('mousedown', (e) => {
    if (e.target === layer) close();
  });

  // Montar dentro del <dialog open> más cercano si el <select> está en un modal Top-Layer
  const hostDialog = selectEl.closest('dialog[open]') as HTMLElement | null;
  (hostDialog || document.body).appendChild(layer);
  renderOptions();

  // Posicionamiento inteligente (abajo o arriba si no hay espacio)
  const panelHeight = Math.min(panel.scrollHeight || 260, 320);
  const spaceBelow = window.innerHeight - rect.bottom - 12;
  const top =
    spaceBelow >= Math.min(panelHeight, 180) || rect.top < panelHeight
      ? Math.min(rect.bottom + 6, window.innerHeight - panelHeight - 10)
      : Math.max(10, rect.top - panelHeight - 6);
  const left = Math.max(10, Math.min(rect.left, window.innerWidth - Math.min(width, window.innerWidth - 20) - 10));
  panel.style.top = `${top}px`;
  panel.style.left = `${left}px`;

  if (showSearch) {
    const searchInput = panel.querySelector('.m3-select-search') as HTMLInputElement | null;
    searchInput?.addEventListener('input', () => {
      query = searchInput.value;
      renderOptions();
    });
    setTimeout(() => searchInput?.focus(), 30);
  }

  requestAnimationFrame(() => panel.classList.add('open'));
}

export function computePlanExpiryState(
  planStatus?: string,
  planRenewalDate?: string
): { isExpired: boolean; isSuspended: boolean; daysUntilExpiry: number | null } {
  const isSuspended = String(planStatus || '').toLowerCase() === 'suspended';
  let isExpired = isSuspended;
  let daysUntilExpiry: number | null = null;
  if (planRenewalDate) {
    const parsed = new Date(`${planRenewalDate}T23:59:59`);
    if (!Number.isNaN(parsed.getTime())) {
      const diffMs = parsed.getTime() - Date.now();
      daysUntilExpiry = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
      if (diffMs < 0) isExpired = true;
    }
  }
  return { isExpired, isSuspended, daysUntilExpiry };
}

function renderPlanStatusBadge(status: string, isExpired = false): string {
  const s = (status || 'active').toLowerCase();
  if (s === 'suspended') return `<span class="badge badge-danger">Suspendido</span>`;
  if (isExpired) return `<span class="badge badge-danger">Vencido</span>`;
  if (s === 'trial') return `<span class="badge badge-warning">Prueba</span>`;
  return `<span class="badge badge-success">Activo</span>`;
}

/**
 * Offcanvas flotante moderno redondeado en los 4 lados (al hacer clic en logo/empresa del sidebar)
 */
export function openAccountPlanOffcanvas(options: {
  settings: SystemSettings;
  storage: StorageUsageSummary | null;
  isSuperAdmin: boolean;
  onRefreshStorage: () => Promise<StorageUsageSummary | null>;
  onOpenGodMode: () => void;
}): void {
  const existing = document.getElementById('account-plan-offcanvas-backdrop');
  if (existing) existing.remove();

  const renderInner = (st: StorageUsageSummary | null) => {
    const s = options.settings;
    const logoSrc = s.pwa_logo_url || '/default-icon.svg';
    const pct = st ? st.percentUsed : 0;
    const barColor = getStorageBarColor(pct);
    const quotaGb = st ? st.quotaGb : Number(s.storage_quota_gb ?? 3);
    const extraPrice = st ? st.extraPriceUsd : Number(s.storage_extra_price_usd ?? 2);
    const planName = st ? st.planName : s.plan_name || 'Plan Emprendedor';
    const planPrice = st ? st.planPriceUsd : Number(s.plan_price_usd ?? 19);
    const planStatus = st ? st.planStatus : s.plan_status || 'active';
    const planStart = st?.planStartDate || s.plan_start_date || '';
    const planRenewal = st ? st.planRenewalDate : s.plan_renewal_date || '';
    const expiry = computePlanExpiryState(planStatus, planRenewal);
    const isExpired = st?.isExpired ?? expiry.isExpired;
    const daysLeft = st?.daysUntilExpiry ?? expiry.daysUntilExpiry;

    return `
      <div class="account-offcanvas-header">
        <div style="display:flex;align-items:center;gap:0.75rem;min-width:0;">
          <img src="${logoSrc}" alt="${s.commercial_name}" class="account-offcanvas-logo" />
          <div style="min-width:0;">
            <h3 style="margin:0;font-size:1.02rem;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${s.commercial_name}</h3>
            <span class="text-muted" style="font-size:0.76rem;display:block;">RUC ${s.ruc} • ${s.currency}</span>
          </div>
        </div>
        <button type="button" class="btn-icon-circle" id="btn-close-account-offcanvas" aria-label="Cerrar panel">
          ${svgIcon('close', 16)}
        </button>
      </div>

      <div class="account-offcanvas-body">
        ${
          isExpired
            ? `<div class="account-expired-alert">
                <div style="display:flex;align-items:flex-start;gap:0.6rem;">
                  <div class="account-expired-icon">${svgIcon('alertTriangle', 17)}</div>
                  <div style="flex:1;">
                    <strong style="font-size:0.86rem;display:block;">Tu plan no se ha renovado</strong>
                    <p style="margin:0.2rem 0 0.55rem;font-size:0.77rem;line-height:1.4;opacity:0.9;">
                      ${
                        planStatus === 'suspended'
                          ? 'Tu suscripción está suspendida por falta de renovación.'
                          : `Tu plan venció el <strong>${formatShortDate(planRenewal)}</strong>. Renueva hoy para evitar interrupciones.`
                      }
                    </p>
                    <button type="button" class="btn btn-primary btn-sm" id="btn-offcanvas-renew-plan" style="width:100%;border-radius:12px;">
                      ${svgIcon('whatsapp', 14)}
                      <span>Renovar Plan por WhatsApp</span>
                    </button>
                  </div>
                </div>
              </div>`
            : daysLeft !== null && daysLeft <= 5
            ? `<div class="account-warning-alert">
                <span>${svgIcon('clock', 14)}</span>
                <span>Tu plan vence en <strong>${daysLeft === 0 ? 'hoy' : `${daysLeft} día${daysLeft === 1 ? '' : 's'}`}</strong> (${formatShortDate(planRenewal)}).</span>
              </div>`
            : ''
        }

        <!-- Card Plan Actual -->
        <div class="account-m3-card">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;">
            <span class="text-muted" style="font-size:0.74rem;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;">Plan Actual de la Cuenta</span>
            ${renderPlanStatusBadge(planStatus, isExpired)}
          </div>
          <div style="display:flex;align-items:baseline;justify-content:space-between;gap:0.5rem;margin-top:0.35rem;">
            <strong style="font-size:1.22rem;letter-spacing:-0.02em;">${planName}</strong>
            <span style="font-size:0.95rem;font-weight:700;color:var(--widget-accent);">$${planPrice.toFixed(2)} <small class="text-muted" style="font-weight:500;">USD/mes</small></span>
          </div>

          <div class="account-dates-grid">
            <div class="account-date-pill">
              <span class="text-muted">${svgIcon('calendar', 12)} Inicio</span>
              <strong>${formatShortDate(planStart)}</strong>
            </div>
            <div class="account-date-pill ${isExpired ? 'is-expired' : ''}">
              <span class="text-muted">${svgIcon('clock', 12)} Vencimiento</span>
              <strong>${formatShortDate(planRenewal)}</strong>
            </div>
          </div>
        </div>

        <!-- Card Almacenamiento en Tiempo Real -->
        <div class="account-m3-card">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;">
            <div style="display:flex;align-items:center;gap:0.45rem;">
              ${svgIcon('uploadCloud', 16)}
              <strong style="font-size:0.9rem;">Almacenamiento de la Cuenta</strong>
            </div>
            <span class="account-live-pill"><span class="account-live-dot"></span>En vivo</span>
          </div>

          <div style="margin-top:0.7rem;">
            <div style="display:flex;justify-content:space-between;align-items:baseline;font-size:0.82rem;margin-bottom:0.4rem;">
              <span><strong>${formatBytes(st?.usedBytes || 0)}</strong> usados</span>
              <span class="text-muted">de <strong>${quotaGb.toFixed(2)} GB</strong> (${pct}%)</span>
            </div>
            <div class="account-storage-track">
              <div class="account-storage-fill" style="width:${Math.max(pct, st && st.usedBytes > 0 ? 2 : 0)}%;background:${barColor};"></div>
            </div>
          </div>

          <div class="account-storage-grid">
            <div class="account-storage-pill">
              <span class="text-muted">Imágenes</span>
              <strong>${formatBytes(st?.byCategory.images.bytes || 0)}</strong>
              <small class="text-muted">${st?.byCategory.images.count || 0} arch.</small>
            </div>
            <div class="account-storage-pill">
              <span class="text-muted">Videos</span>
              <strong>${formatBytes(st?.byCategory.videos.bytes || 0)}</strong>
              <small class="text-muted">${st?.byCategory.videos.count || 0} arch.</small>
            </div>
            <div class="account-storage-pill">
              <span class="text-muted">Audios</span>
              <strong>${formatBytes(st?.byCategory.audios.bytes || 0)}</strong>
              <small class="text-muted">${st?.byCategory.audios.count || 0} arch.</small>
            </div>
            <div class="account-storage-pill">
              <span class="text-muted">Docs</span>
              <strong>${formatBytes(st?.byCategory.documents.bytes || 0)}</strong>
              <small class="text-muted">${st?.byCategory.documents.count || 0} arch.</small>
            </div>
          </div>

          ${
            st && st.savedBytes > 0
              ? `<div style="margin-top:0.65rem;padding:0.45rem 0.65rem;border-radius:12px;background:color-mix(in srgb, #10b981 12%, transparent);color:#10b981;font-size:0.76rem;font-weight:600;display:flex;align-items:center;gap:0.4rem;">
                  ${svgIcon('sparkles', 14)}
                  <span>Compresión automática ahorró ${formatBytes(st.savedBytes)} en tu cuenta.</span>
                </div>`
              : ''
          }
        </div>

        <!-- Cuadro de Ampliación de Almacenamiento (+$2 adicionales -> WhatsApp 998289752) -->
        <div class="account-upgrade-card">
          <div style="display:flex;align-items:flex-start;gap:0.65rem;">
            <div class="account-upgrade-icon">
              ${svgIcon('zap', 18)}
            </div>
            <div style="flex:1;">
              <strong style="font-size:0.9rem;display:block;">¿Necesitas más almacenamiento?</strong>
              <p class="text-muted" style="margin:0.2rem 0 0.65rem;font-size:0.78rem;line-height:1.45;">
                Amplía la capacidad de tu cuenta con espacio adicional en la nube de alta velocidad por solo <strong>$${extraPrice.toFixed(2)} USD adicionales/mes</strong>.
              </p>
              <button type="button" class="btn btn-primary btn-sm" id="btn-request-storage-upgrade" style="width:100%;border-radius:12px;">
                ${svgIcon('whatsapp', 14)}
                <span>Solicitar más almacenamiento (+$${extraPrice.toFixed(2)} USD)</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      ${
        options.isSuperAdmin
          ? `<div class="account-offcanvas-footer">
              <button type="button" class="btn btn-secondary btn-sm" id="btn-offcanvas-open-godmode" style="width:100%;border-radius:14px;">
                ${svgIcon('shield', 15)}
                <span>Abrir Modo Dios (Administrar Plan y Cuota)</span>
              </button>
            </div>`
          : ''
      }
    `;
  };

  const backdrop = document.createElement('div');
  backdrop.id = 'account-plan-offcanvas-backdrop';
  backdrop.className = 'account-offcanvas-backdrop';
  backdrop.innerHTML = `<aside class="account-offcanvas-panel" id="account-plan-offcanvas-panel">${renderInner(options.storage)}</aside>`;
  document.body.appendChild(backdrop);

  let liveTimer: number | null = null;

  const updatePanel = (fresh: StorageUsageSummary | null) => {
    if (!fresh) return;
    const panel = document.getElementById('account-plan-offcanvas-panel');
    if (panel) {
      panel.innerHTML = renderInner(fresh);
      bindInner(fresh);
    }
  };

  const onStorageEvent = (ev: Event) => {
    const detail = (ev as CustomEvent<StorageUsageSummary>).detail;
    if (detail) updatePanel(detail);
  };

  const close = () => {
    if (liveTimer) window.clearInterval(liveTimer);
    window.removeEventListener('crm:storage-updated', onStorageEvent);
    document.removeEventListener('keydown', onEsc);
    backdrop.classList.remove('open');
    setTimeout(() => backdrop.remove(), 220);
  };

  const bindInner = (currentStorage: StorageUsageSummary | null) => {
    backdrop.querySelector('#btn-close-account-offcanvas')?.addEventListener('click', close);
    backdrop.querySelector('#btn-offcanvas-open-godmode')?.addEventListener('click', () => {
      close();
      options.onOpenGodMode();
    });
    backdrop.querySelector('#btn-offcanvas-renew-plan')?.addEventListener('click', () => {
      const url = buildPlanRenewalWhatsAppUrl(
        options.settings.commercial_name,
        options.settings.ruc,
        currentStorage?.planName || options.settings.plan_name || 'Plan CRM'
      );
      window.open(url, '_blank', 'noopener,noreferrer');
    });
    backdrop.querySelector('#btn-request-storage-upgrade')?.addEventListener('click', () => {
      const url = buildStorageUpgradeWhatsAppUrl(
        options.settings.commercial_name,
        options.settings.ruc,
        currentStorage?.extraPriceUsd ?? Number(options.settings.storage_extra_price_usd ?? 2),
        currentStorage?.upgradeUrl || options.settings.storage_upgrade_url
      );
      window.open(url, '_blank', 'noopener,noreferrer');
    });
  };

  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) close();
  });
  const onEsc = (e: KeyboardEvent) => {
    if (e.key === 'Escape') close();
  };
  document.addEventListener('keydown', onEsc);
  window.addEventListener('crm:storage-updated', onStorageEvent);

  bindInner(options.storage);
  requestAnimationFrame(() => backdrop.classList.add('open'));

  // Refresco inicial inmediato + actualización en tiempo real cada 5s mientras esté abierto
  options.onRefreshStorage().then(updatePanel);
  liveTimer = window.setInterval(() => {
    options.onRefreshStorage().then(updatePanel);
  }, 5000);
}

/**
 * Vista completa del módulo MODO DIOS
 */
export function renderGodModeModuleHtml(god: GodModeState): string {
  const ov = god.overview;
  const tabBtn = (key: GodModeTab, icon: any, label: string) => `
    <button type="button" class="tab-btn ${god.activeTab === key ? 'active' : ''} js-god-tab" data-god-tab="${key}">
      ${svgIcon(icon, 16)}
      <span>${label}</span>
    </button>
  `;

  if (god.loading && !ov) {
    return `
      <div class="config-module-container">
        <div class="crm-widget" style="padding:2.5rem;text-align:center;border-radius:var(--radius-xl);">
          <strong style="font-size:1rem;">Cargando consola Modo Dios...</strong>
          <p class="text-muted" style="margin:0.4rem 0 0;font-size:0.85rem;">Recopilando diagnóstico en vivo, cuota de almacenamiento y usuarios.</p>
        </div>
      </div>
    `;
  }

  if (!ov) {
    return `
      <div class="config-module-container">
        <div class="crm-widget" style="padding:2rem;text-align:center;border-radius:var(--radius-xl);">
          <strong>No se pudo cargar Modo Dios</strong>
          <div style="margin-top:0.85rem;">
            <button type="button" class="btn btn-primary btn-sm" id="btn-god-reload">Reintentar</button>
          </div>
        </div>
      </div>
    `;
  }

  const d = ov.diagnostics;
  const st = ov.storage;
  const s = ov.settings;
  const barColor = getStorageBarColor(st.percentUsed);

  let bodyHtml = '';

  if (god.activeTab === 'diagnostico') {
    bodyHtml = `
      <div class="god-kpi-grid">
        <div class="crm-widget god-kpi-card">
          <div class="god-kpi-head"><span>Base de Datos</span>${svgIcon('server', 16)}</div>
          <strong>${d.dbEngine}</strong>
          <small class="text-muted">${d.counts.conversations} chats • ${d.counts.messages} mensajes</small>
        </div>
        <div class="crm-widget god-kpi-card">
          <div class="god-kpi-head"><span>Almacenamiento</span>${svgIcon('uploadCloud', 16)}</div>
          <strong>${formatBytes(st.usedBytes)} / ${st.quotaGb} GB</strong>
          <small class="text-muted">${d.r2Configured ? `Cloudflare R2 (${d.r2Bucket})` : 'Disco local (/uploads)'}</small>
        </div>
        <div class="crm-widget god-kpi-card">
          <div class="god-kpi-head"><span>Memoria / Node</span>${svgIcon('activity', 16)}</div>
          <strong>${d.rssMb} MB RSS</strong>
          <small class="text-muted">Node ${d.nodeVersion} • Uptime ${formatUptime(d.uptimeSec)}</small>
        </div>
        <div class="crm-widget god-kpi-card">
          <div class="god-kpi-head"><span>WhatsApp & Tiempo Real</span>${svgIcon('whatsapp', 16)}</div>
          <strong style="text-transform:capitalize;">${d.whatsappStatus}</strong>
          <small class="text-muted">${d.sseClients} clientes SSE • ${d.counts.users} usuarios</small>
        </div>
      </div>

      <div class="crm-widget" style="padding:1.35rem;border-radius:var(--radius-xl);">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:0.75rem;flex-wrap:wrap;margin-bottom:1rem;">
          <div>
            <h3 style="margin:0;font-size:1rem;font-weight:700;">Salud e Infraestructura de la Instancia</h3>
            <p class="text-muted" style="margin:0.15rem 0 0;font-size:0.8rem;">Diagnóstico en vivo de servicios conectados, tablas y rendimiento del servidor.</p>
          </div>
          <div style="display:flex;gap:0.5rem;flex-wrap:wrap;">
            <button type="button" class="btn btn-secondary btn-sm" id="btn-god-test-r2">
              ${svgIcon('uploadCloud', 14)}
              <span>Probar R2</span>
            </button>
            <button type="button" class="btn btn-primary btn-sm" id="btn-god-reload">
              ${svgIcon('refresh', 14)}
              <span>Actualizar Diagnóstico</span>
            </button>
          </div>
        </div>

        <div class="crm-grid-2" style="gap:0.85rem;">
          <div class="account-m3-card">
            <strong style="font-size:0.85rem;">Métricas de Base de Datos</strong>
            <div class="god-stat-list">
              <div><span>Usuarios registrados</span><strong>${d.counts.users}</strong></div>
              <div><span>Conversaciones omnicanal</span><strong>${d.counts.conversations}</strong></div>
              <div><span>Mensajes almacenados</span><strong>${d.counts.messages}</strong></div>
              <div><span>Respuestas rápidas</span><strong>${d.counts.quickReplies}</strong></div>
              <div><span>Notas internas</span><strong>${d.counts.notes}</strong></div>
              <div><span>Archivos indexados (R2/Local)</span><strong>${st.fileCount}</strong></div>
            </div>
          </div>

          <div class="account-m3-card">
            <strong style="font-size:0.85rem;">Entorno del Servidor</strong>
            <div class="god-stat-list">
              <div><span>Plataforma</span><strong>${d.platform}</strong></div>
              <div><span>Heap JS usado</span><strong>${d.heapUsedMb} MB</strong></div>
              <div><span>RAM libre / total host</span><strong>${d.freeMemMb} / ${d.totalMemMb} MB</strong></div>
              <div><span>WhatsApp conectado</span><strong>${d.whatsappPhone || d.whatsappStatus}</strong></div>
              <div><span>Ahorro por compresión</span><strong style="color:#10b981;">${formatBytes(st.savedBytes)}</strong></div>
              <div><span>Plan asignado</span><strong>${st.planName} (${st.planStatus})</strong></div>
            </div>
          </div>
        </div>
      </div>
    `;
  } else if (god.activeTab === 'plan') {
    const startVal = st.planStartDate || s.plan_start_date || new Date().toISOString().slice(0, 10);
    const renewalVal = st.planRenewalDate || '';
    bodyHtml = `
      <div class="crm-widget" style="padding:1.35rem;border-radius:var(--radius-xl);display:flex;flex-direction:column;gap:1.15rem;">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:0.75rem;flex-wrap:wrap;">
          <div>
            <h3 style="margin:0;font-size:1.05rem;font-weight:700;">Asignar / Editar Plan y Cuota de Almacenamiento</h3>
            <p class="text-muted" style="margin:0.15rem 0 0;font-size:0.8rem;">
              Configura el plan comercial, fechas con calendario Material Design 3 y límites de espacio de esta cuenta.
            </p>
          </div>
          ${renderPlanStatusBadge(st.planStatus, st.isExpired)}
        </div>

        <!-- Fila 1: 4 Cards modernos en 4 columnas -->
        <div class="m3-field-grid-4">
          <div class="m3-field-card">
            <label class="m3-field-card-label" for="god-plan-name">
              ${svgIcon('sparkles', 14)}
              <span>Nombre del Plan</span>
            </label>
            <input type="text" id="god-plan-name" class="form-control" value="${st.planName || ''}" placeholder="Ej. Plan Emprendedor" />
          </div>

          <div class="m3-field-card">
            <label class="m3-field-card-label" for="god-plan-price">
              ${svgIcon('zap', 14)}
              <span>Precio Mensual (USD)</span>
            </label>
            <input type="number" step="0.01" min="0" id="god-plan-price" class="form-control" value="${st.planPriceUsd}" />
          </div>

          <div class="m3-field-card">
            <label class="m3-field-card-label" for="god-plan-status">
              ${svgIcon('shield', 14)}
              <span>Estado de la Cuenta</span>
            </label>
            <select id="god-plan-status" class="form-control">
              <option value="active" ${st.planStatus === 'active' ? 'selected' : ''}>Activo</option>
              <option value="trial" ${st.planStatus === 'trial' ? 'selected' : ''}>Prueba (Trial)</option>
              <option value="suspended" ${st.planStatus === 'suspended' ? 'selected' : ''}>Suspendido (Bloqueado)</option>
            </select>
          </div>

          <div class="m3-field-card">
            <span class="m3-field-card-label">
              ${svgIcon('clock', 14)}
              <span>Renovación Rápida</span>
            </span>
            <div class="m3-quick-chips">
              <button type="button" class="m3-chip-btn js-god-renew-months" data-months="1">+1 mes</button>
              <button type="button" class="m3-chip-btn js-god-renew-months" data-months="3">+3 m</button>
              <button type="button" class="m3-chip-btn js-god-renew-months" data-months="6">+6 m</button>
              <button type="button" class="m3-chip-btn js-god-renew-months" data-months="12">+1 año</button>
            </div>
          </div>
        </div>

        <!-- Fila 2: 4 Cards (Fechas con Calendario M3 + Precio Extra + WhatsApp) -->
        <div class="m3-field-grid-4">
          <div class="m3-field-card">
            <span class="m3-field-card-label">
              ${svgIcon('calendar', 14)}
              <span>Fecha de Inicio</span>
            </span>
            <input type="hidden" id="god-plan-start" value="${startVal}" />
            <button type="button" class="m3-date-trigger js-open-m3-date" data-target="god-plan-start" data-title="Fecha de Inicio del Plan">
              <span class="js-date-display-god-plan-start">${formatShortDate(startVal)}</span>
              ${svgIcon('calendar', 15)}
            </button>
          </div>

          <div class="m3-field-card">
            <span class="m3-field-card-label">
              ${svgIcon('calendar', 14)}
              <span>Fecha de Vencimiento</span>
            </span>
            <input type="hidden" id="god-plan-renewal" value="${renewalVal}" />
            <button type="button" class="m3-date-trigger js-open-m3-date" data-target="god-plan-renewal" data-title="Fecha de Vencimiento / Renovación">
              <span class="js-date-display-god-plan-renewal">${formatShortDate(renewalVal)}</span>
              ${svgIcon('calendar', 15)}
            </button>
          </div>

          <div class="m3-field-card">
            <label class="m3-field-card-label" for="god-extra-price">
              ${svgIcon('sparkles', 14)}
              <span>Precio Extra (USD/mes)</span>
            </label>
            <input type="number" step="0.5" min="0" id="god-extra-price" class="form-control" value="${st.extraPriceUsd}" />
          </div>

          <div class="m3-field-card">
            <label class="m3-field-card-label" for="god-upgrade-url">
              ${svgIcon('whatsapp', 14)}
              <span>Enlace / WhatsApp Extra</span>
            </label>
            <input type="url" id="god-upgrade-url" class="form-control" value="${st.upgradeUrl || s.storage_upgrade_url || ''}" placeholder="Por defecto: 998289752" />
          </div>
        </div>

        <!-- Fila 3: Card Global de Cuotas de Almacenamiento con Stepper y Botones Rápidos -->
        <div class="m3-quota-card">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:0.75rem;flex-wrap:wrap;">
            <div>
              <strong style="font-size:0.95rem;display:flex;align-items:center;gap:0.45rem;">
                ${svgIcon('uploadCloud', 17)}
                <span>Cuota de Almacenamiento Asignada (GB)</span>
              </strong>
              <span class="text-muted" style="font-size:0.78rem;">
                Consumo actual: <strong>${formatBytes(st.usedBytes)}</strong> (${st.percentUsed}%) • Usa los botones rápidos para ampliar o ajustar.
              </span>
            </div>

            <div class="m3-quota-stepper">
              <button type="button" class="m3-stepper-btn js-god-quota-delta" data-delta="-1" title="Restar 1 GB">−1 GB</button>
              <div class="m3-stepper-input-wrap">
                <input type="number" step="0.5" min="0.5" id="god-storage-quota" class="m3-stepper-input" value="${st.quotaGb}" />
                <span class="m3-stepper-unit">GB</span>
              </div>
              <button type="button" class="m3-stepper-btn js-god-quota-delta" data-delta="1" title="Sumar 1 GB">+1 GB</button>
              <button type="button" class="m3-stepper-btn is-accent js-god-quota-delta" data-delta="3" title="Sumar 3 GB">+3 GB</button>
              <button type="button" class="m3-stepper-btn is-accent js-god-quota-delta" data-delta="5" title="Sumar 5 GB">+5 GB</button>
            </div>
          </div>

          <div class="m3-quota-presets-row">
            <button type="button" class="m3-preset-pill ${st.quotaGb === 3 ? 'active' : ''} js-god-quota-preset" data-gb="3">
              <strong>3 GB</strong><span>Base gratis</span>
            </button>
            <button type="button" class="m3-preset-pill ${st.quotaGb === 6 ? 'active' : ''} js-god-quota-preset" data-gb="6">
              <strong>6 GB</strong><span>+$${st.extraPriceUsd} USD</span>
            </button>
            <button type="button" class="m3-preset-pill ${st.quotaGb === 10 ? 'active' : ''} js-god-quota-preset" data-gb="10">
              <strong>10 GB</strong><span>Negocio</span>
            </button>
            <button type="button" class="m3-preset-pill ${st.quotaGb === 25 ? 'active' : ''} js-god-quota-preset" data-gb="25">
              <strong>25 GB</strong><span>Pro</span>
            </button>
            <button type="button" class="m3-preset-pill ${st.quotaGb === 50 ? 'active' : ''} js-god-quota-preset" data-gb="50">
              <strong>50 GB</strong><span>Empresarial</span>
            </button>
          </div>
        </div>

        <div style="display:flex;justify-content:flex-end;">
          <button type="button" class="btn btn-primary" id="btn-god-save-plan" style="border-radius:999px;padding:0.65rem 1.35rem;">
            ${svgIcon('save', 16)}
            <span>Guardar Plan y Límites de Almacenamiento</span>
          </button>
        </div>
      </div>
    `;
  } else if (god.activeTab === 'archivos') {
    bodyHtml = `
      <div class="crm-widget" style="padding:1.35rem;border-radius:var(--radius-xl);display:flex;flex-direction:column;gap:1rem;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:0.75rem;flex-wrap:wrap;">
          <div>
            <h3 style="margin:0;font-size:1rem;font-weight:700;">Limpieza y Control de Archivos (${st.provider === 'r2' ? 'Cloudflare R2' : 'Local'})</h3>
            <p class="text-muted" style="margin:0.15rem 0 0;font-size:0.8rem;">
              Uso actual: <strong>${formatBytes(st.usedBytes)}</strong> de <strong>${st.quotaGb} GB</strong> (${st.percentUsed}%) • ${st.fileCount} archivos registrados.
            </p>
          </div>
          <div style="display:flex;gap:0.45rem;flex-wrap:wrap;">
            <button type="button" class="btn btn-secondary btn-sm js-god-cleanup" data-days="30">
              ${svgIcon('trash', 14)}
              <span>Limpiar &gt; 30 días</span>
            </button>
            <button type="button" class="btn btn-secondary btn-sm js-god-cleanup" data-days="90">
              ${svgIcon('trash', 14)}
              <span>Limpiar &gt; 90 días</span>
            </button>
            <button type="button" class="btn btn-outline-danger btn-sm js-god-cleanup" data-all="true">
              ${svgIcon('trash', 14)}
              <span>Vaciar Almacenamiento</span>
            </button>
          </div>
        </div>

        <div class="account-storage-track">
          <div class="account-storage-fill" style="width:${Math.max(st.percentUsed, st.usedBytes > 0 ? 2 : 0)}%;background:${barColor};"></div>
        </div>

        ${
          ov.files.length === 0
            ? `<div class="account-m3-card" style="text-align:center;padding:2rem;">
                <span class="text-muted">No hay archivos multimedia registrados en este almacenamiento todavía.</span>
              </div>`
            : `<div class="god-files-list">
                ${ov.files
                  .map((f) => {
                    const saved = Math.max(0, Number(f.original_size_bytes || 0) - Number(f.size_bytes || 0));
                    return `
                      <div class="god-file-row">
                        <div style="min-width:0;flex:1;">
                          <div style="display:flex;align-items:center;gap:0.45rem;flex-wrap:wrap;">
                            <strong style="font-size:0.86rem;word-break:break-all;">${f.filename || f.object_key}</strong>
                            <span class="badge ${f.storage_provider === 'r2' ? 'badge-success' : 'badge-neutral'}" style="font-size:0.65rem;">${f.storage_provider.toUpperCase()}</span>
                            <span class="badge badge-neutral" style="font-size:0.65rem;">${f.folder}</span>
                          </div>
                          <div class="text-muted" style="font-size:0.75rem;margin-top:0.2rem;">
                            ${f.mime_type} • <strong>${formatBytes(f.size_bytes)}</strong>
                            ${saved > 1024 ? ` • <span style="color:#10b981;">-${formatBytes(saved)} comprimido</span>` : ''}
                            • ${new Date(f.created_at).toLocaleString()}
                          </div>
                        </div>
                        <div style="display:flex;align-items:center;gap:0.4rem;">
                          <a href="${f.public_url}" target="_blank" rel="noopener" class="btn btn-secondary btn-sm" title="Abrir archivo">
                            ${svgIcon('externalLink', 13)}
                          </a>
                          <button type="button" class="btn btn-outline-danger btn-sm js-god-delete-file" data-file-id="${f.id}" title="Eliminar permanentemente">
                            ${svgIcon('trash', 13)}
                          </button>
                        </div>
                      </div>
                    `;
                  })
                  .join('')}
              </div>`
        }
      </div>
    `;
  } else if (god.activeTab === 'cuentas') {
    bodyHtml = `
      <div class="crm-grid-2" style="gap:1rem;align-items:start;">
        <!-- Entrar a cuentas (Impersonate) -->
        <div class="crm-widget" style="padding:1.35rem;border-radius:var(--radius-xl);display:flex;flex-direction:column;gap:0.9rem;">
          <div>
            <h3 style="margin:0;font-size:1rem;font-weight:700;">Entrar a una Cuenta de Usuario</h3>
            <p class="text-muted" style="margin:0.15rem 0 0;font-size:0.8rem;">
              Accede al instante como cualquier agente o supervisor para auditar su vista o dar soporte. Podrás volver a tu sesión de Super Admin con un clic.
            </p>
          </div>
          <div style="display:flex;flex-direction:column;gap:0.55rem;">
            ${ov.users
              .map(
                (usr) => `
              <div class="god-file-row">
                <div style="display:flex;align-items:center;gap:0.65rem;min-width:0;flex:1;">
                  <img src="${usr.avatar_url || '/default-icon.svg'}" alt="${usr.full_name}" style="width:36px;height:36px;border-radius:50%;object-fit:cover;flex-shrink:0;" />
                  <div style="min-width:0;">
                    <strong style="font-size:0.86rem;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${usr.full_name}</strong>
                    <span class="text-muted" style="font-size:0.74rem;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${usr.email} • ${usr.role_name}</span>
                  </div>
                </div>
                <button type="button" class="btn btn-secondary btn-sm js-god-impersonate" data-user-id="${usr.id}" data-user-name="${usr.full_name}">
                  ${svgIcon('logOut', 13)}
                  <span>Entrar</span>
                </button>
              </div>
            `
              )
              .join('')}
          </div>
        </div>

        <!-- Backups y Descarga -->
        <div class="crm-widget" style="padding:1.35rem;border-radius:var(--radius-xl);display:flex;flex-direction:column;gap:1rem;">
          <div>
            <h3 style="margin:0;font-size:1rem;font-weight:700;">Backups de la Base de Datos</h3>
            <p class="text-muted" style="margin:0.15rem 0 0;font-size:0.8rem;">
              Genera una copia de seguridad completa en formato JSON con configuración, roles, usuarios, conexiones, etiquetas, respuestas rápidas, chats, mensajes y notas.
            </p>
          </div>

          <div class="account-m3-card">
            <div class="god-stat-list">
              <div><span>Empresa respaldada</span><strong>${s.commercial_name}</strong></div>
              <div><span>Conversaciones + Mensajes</span><strong>${d.counts.conversations} / ${d.counts.messages}</strong></div>
              <div><span>Usuarios + Etiquetas + Notas</span><strong>${d.counts.users} / ${d.counts.notes}</strong></div>
              <div><span>Índice de archivos R2/Local</span><strong>${st.fileCount} registros</strong></div>
            </div>
          </div>

          <button type="button" class="btn btn-primary" id="btn-god-download-backup" style="width:100%;">
            ${svgIcon('download', 16)}
            <span>Generar y Descargar Backup Completo (.json)</span>
          </button>
        </div>
      </div>
    `;
  }

  return `
    <div class="config-module-container">
      <div class="god-mode-banner">
        <div style="display:flex;align-items:center;gap:0.75rem;">
          <div class="god-mode-badge-icon">${svgIcon('shield', 22)}</div>
          <div>
            <div style="display:flex;align-items:center;gap:0.5rem;">
              <h2 style="margin:0;font-size:1.25rem;font-weight:800;letter-spacing:-0.02em;">Modo Dios</h2>
              <span class="badge badge-primary">Super Administrador</span>
            </div>
            <p class="text-muted" style="margin:0.15rem 0 0;font-size:0.82rem;">
              Control total de la instancia: diagnóstico en vivo, planes, cuotas de almacenamiento, limpieza R2, acceso a cuentas y backups.
            </p>
          </div>
        </div>
      </div>

      <div class="tabs-bar" style="margin-bottom:1.15rem;">
        ${tabBtn('diagnostico', 'activity', '1. Diagnóstico')}
        ${tabBtn('plan', 'sparkles', '2. Plan y Cuotas')}
        ${tabBtn('archivos', 'uploadCloud', '3. Archivos y Limpieza')}
        ${tabBtn('cuentas', 'download', '4. Cuentas y Backups')}
      </div>

      ${bodyHtml}
    </div>
  `;
}

export function bindGodModeEvents(callbacks: {
  god: GodModeState;
  apiFetch: <T>(url: string, opts?: RequestInit) => Promise<T>;
  getToken: () => string | null;
  onReloadOverview: () => Promise<void>;
  onSettingsUpdated: (settings: SystemSettings, storage: StorageUsageSummary) => void;
  onImpersonate: (userId: number, userName: string) => Promise<void>;
  rerender: () => void;
}): void {
  const { god, apiFetch, getToken, onReloadOverview, onSettingsUpdated, onImpersonate, rerender } =
    callbacks;

  document.querySelectorAll('.js-god-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tab = btn.getAttribute('data-god-tab') as GodModeTab;
      if (tab && tab !== god.activeTab) {
        god.activeTab = tab;
        rerender();
      }
    });
  });

  document.getElementById('btn-god-reload')?.addEventListener('click', () => {
    onReloadOverview();
  });

  document.getElementById('btn-god-test-r2')?.addEventListener('click', async () => {
    try {
      const res = await apiFetch<{ ok: boolean; message: string }>('/api/storage/r2/test', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      showSystemToast(
        res.ok ? 'Cloudflare R2 Activo' : 'Aviso R2',
        res.message,
        res.ok ? 'success' : 'warning'
      );
    } catch (err) {
      showSystemToast('Error probando R2', (err as Error).message, 'danger');
    }
  });

  // Calendario Material Design 3 para fechas
  document.querySelectorAll('.js-open-m3-date').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetId = btn.getAttribute('data-target') || '';
      const title = btn.getAttribute('data-title') || 'Seleccionar fecha';
      const hiddenInput = document.getElementById(targetId) as HTMLInputElement | null;
      if (!hiddenInput) return;
      openM3DatePicker({
        title,
        initialValue: hiddenInput.value,
        onSelect: (iso) => {
          hiddenInput.value = iso;
          const label = document.querySelector(`.js-date-display-${targetId}`);
          if (label) label.textContent = formatShortDate(iso);
        },
      });
    });
  });

  // Renovación rápida (+1m, +3m, +6m, +1 año)
  document.querySelectorAll('.js-god-renew-months').forEach((btn) => {
    btn.addEventListener('click', () => {
      const months = Number(btn.getAttribute('data-months') || 1);
      const startInput = document.getElementById('god-plan-start') as HTMLInputElement | null;
      const renewalInput = document.getElementById('god-plan-renewal') as HTMLInputElement | null;
      const base = startInput?.value
        ? new Date(`${startInput.value}T12:00:00`)
        : new Date();
      if (Number.isNaN(base.getTime())) return;
      base.setMonth(base.getMonth() + months);
      const iso = `${base.getFullYear()}-${String(base.getMonth() + 1).padStart(2, '0')}-${String(base.getDate()).padStart(2, '0')}`;
      if (renewalInput) renewalInput.value = iso;
      const label = document.querySelector('.js-date-display-god-plan-renewal');
      if (label) label.textContent = formatShortDate(iso);
      const statusSel = document.getElementById('god-plan-status') as HTMLSelectElement | null;
      if (statusSel && statusSel.value === 'suspended') statusSel.value = 'active';
      showSystemToast('Vencimiento calculado', `Nueva fecha de vencimiento: ${formatShortDate(iso)}`, 'info');
    });
  });

  // Presets y stepper de cuota GB
  const syncPresetActive = (val: number) => {
    document.querySelectorAll('.js-god-quota-preset').forEach((p) => {
      p.classList.toggle('active', Number(p.getAttribute('data-gb')) === val);
    });
  };

  document.querySelectorAll('.js-god-quota-preset').forEach((btn) => {
    btn.addEventListener('click', () => {
      const gb = Number(btn.getAttribute('data-gb') || 3);
      const input = document.getElementById('god-storage-quota') as HTMLInputElement | null;
      if (input) {
        input.value = String(gb);
        syncPresetActive(gb);
      }
    });
  });

  document.querySelectorAll('.js-god-quota-delta').forEach((btn) => {
    btn.addEventListener('click', () => {
      const delta = Number(btn.getAttribute('data-delta') || 0);
      const input = document.getElementById('god-storage-quota') as HTMLInputElement | null;
      if (input) {
        const next = Math.max(0.5, Math.round((Number(input.value || 0) + delta) * 10) / 10);
        input.value = String(next);
        syncPresetActive(next);
      }
    });
  });

  // Guardar Plan y Cuotas
  document.getElementById('btn-god-save-plan')?.addEventListener('click', async () => {
    const val = (id: string) => (document.getElementById(id) as HTMLInputElement | null)?.value ?? '';
    try {
      const res = await apiFetch<{ settings: SystemSettings; storage: StorageUsageSummary }>(
        '/api/god-mode/plan',
        {
          method: 'PUT',
          body: JSON.stringify({
            plan_name: val('god-plan-name'),
            plan_price_usd: Number(val('god-plan-price') || 0),
            plan_status: (document.getElementById('god-plan-status') as HTMLSelectElement | null)?.value || 'active',
            plan_start_date: val('god-plan-start'),
            plan_renewal_date: val('god-plan-renewal'),
            storage_quota_gb: Number(val('god-storage-quota') || 3),
            storage_extra_price_usd: Number(val('god-extra-price') || 2),
            storage_upgrade_url: val('god-upgrade-url'),
          }),
        }
      );
      if (god.overview) {
        god.overview.settings = res.settings;
        god.overview.storage = res.storage;
      }
      onSettingsUpdated(res.settings, res.storage);
      showSystemToast(
        'Plan y Cuota Actualizados',
        `Plan "${res.storage.planName}" con ${res.storage.quotaGb} GB aplicado correctamente.`,
        'success'
      );
      rerender();
    } catch (err) {
      showSystemToast('Error guardando plan', (err as Error).message, 'danger');
    }
  });

  // Eliminar archivo individual
  document.querySelectorAll('.js-god-delete-file').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = Number(btn.getAttribute('data-file-id'));
      if (!Number.isFinite(id)) return;
      const confirmed = await showSystemConfirmModal({
        title: 'Eliminar archivo del almacenamiento',
        description: 'Esta acción eliminará el archivo de Cloudflare R2 / disco local y liberará espacio de la cuota.',
        confirmLabel: 'Sí, eliminar',
        danger: true,
      });
      if (!confirmed) return;
      try {
        const res = await apiFetch<{ freedBytes: number; storage: StorageUsageSummary }>(
          `/api/god-mode/storage/files/${id}`,
          { method: 'DELETE' }
        );
        showSystemToast(
          'Archivo Eliminado',
          `Se liberaron ${formatBytes(res.freedBytes)} del almacenamiento.`,
          'success'
        );
        await onReloadOverview();
      } catch (err) {
        showSystemToast('Error eliminando archivo', (err as Error).message, 'danger');
      }
    });
  });

  // Limpieza masiva por antigüedad o total
  document.querySelectorAll('.js-god-cleanup').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const days = btn.getAttribute('data-days');
      const all = btn.getAttribute('data-all') === 'true';
      const label = all
        ? 'TODOS los archivos almacenados en R2 / disco local'
        : `los archivos con más de ${days} días de antigüedad`;
      const confirmed = await showSystemConfirmModal({
        title: 'Confirmar Limpieza de Almacenamiento',
        description: `Se eliminarán permanentemente ${label}. ¿Deseas continuar?`,
        confirmLabel: 'Ejecutar Limpieza',
        danger: true,
      });
      if (!confirmed) return;
      try {
        const res = await apiFetch<{
          deletedCount: number;
          freedBytes: number;
          storage: StorageUsageSummary;
        }>('/api/god-mode/storage/cleanup', {
          method: 'POST',
          body: JSON.stringify(all ? { all: true } : { olderThanDays: Number(days) }),
        });
        showSystemToast(
          'Limpieza Completada',
          `Se eliminaron ${res.deletedCount} archivos y se liberaron ${formatBytes(res.freedBytes)}.`,
          'success'
        );
        await onReloadOverview();
      } catch (err) {
        showSystemToast('Error en limpieza', (err as Error).message, 'danger');
      }
    });
  });

  // Impersonar cuenta
  document.querySelectorAll('.js-god-impersonate').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const uid = Number(btn.getAttribute('data-user-id'));
      const uname = btn.getAttribute('data-user-name') || 'Usuario';
      if (!Number.isFinite(uid)) return;
      await onImpersonate(uid, uname);
    });
  });

  // Descargar Backup completo
  document.getElementById('btn-god-download-backup')?.addEventListener('click', async () => {
    const token = getToken();
    if (!token) return;
    try {
      showSystemToast('Generando Backup', 'Preparando respaldo completo en JSON...', 'info');
      const resp = await fetch('/api/god-mode/backup/download', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const disp = resp.headers.get('Content-Disposition') || '';
      const match = disp.match(/filename="([^"]+)"/);
      const filename = match ? match[1] : `backup-crm-${Date.now()}.json`;
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showSystemToast('Backup Descargado', `Archivo ${filename} guardado en tu equipo.`, 'success');
    } catch (err) {
      showSystemToast('Error generando backup', (err as Error).message, 'danger');
    }
  });
}
