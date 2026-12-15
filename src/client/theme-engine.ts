import { SystemSettings, GlobalTableColumn } from './types';
import { svgIcon, IconName } from './icons';

let activeSettings: SystemSettings | null = null;

export const CURRENCY_CATALOG: Record<string, { symbol: string; name: string; locale: string }> = {
  PEN: { symbol: 'S/', name: 'Sol Peruano (PEN - S/)', locale: 'es-PE' },
  USD: { symbol: '$', name: 'Dólar Estadounidense (USD - $)', locale: 'en-US' },
  EUR: { symbol: '€', name: 'Euro (EUR - €)', locale: 'es-ES' },
  MXN: { symbol: 'MX$', name: 'Peso Mexicano (MXN - $)', locale: 'es-MX' },
  COP: { symbol: 'COL$', name: 'Peso Colombiano (COP - $)', locale: 'es-CO' },
  CLP: { symbol: 'CLP$', name: 'Peso Chileno (CLP - $)', locale: 'es-CL' },
  BRL: { symbol: 'R$', name: 'Real Brasileño (BRL - R$)', locale: 'pt-BR' },
};

export function getActiveSettings(): SystemSettings | null {
  return activeSettings;
}

export function formatSystemCurrency(amount: number, overrideCurrency?: string): string {
  const code = overrideCurrency || activeSettings?.currency || 'PEN';
  const entry = CURRENCY_CATALOG[code] || CURRENCY_CATALOG.PEN;
  const formattedNumber = new Intl.NumberFormat(entry.locale, {
    minimumFractionDigits: code === 'CLP' ? 0 : 2,
    maximumFractionDigits: code === 'CLP' ? 0 : 2,
  }).format(Number(amount || 0));
  return `${entry.symbol} ${formattedNumber}`;
}

export const DEFAULT_SYSTEM_SETTINGS: SystemSettings = {
  id: 1,
  commercial_name: 'NexusCRM Cloud',
  legal_name: 'Nexus Technologies S.A.C.',
  ruc: '20609845123',
  phone: '+51 987 654 321',
  email: 'contacto@nexuscrm.pe',
  currency: 'PEN',
  btn_bg_light: '#4f46e5',
  btn_text_light: '#ffffff',
  widget_bg_light: '#ffffff',
  widget_border_light: '#e2e8f0',
  widget_accent_light: '#4f46e5',
  page_bg_light: '#f8fafc',
  btn_bg_dark: '#6366f1',
  btn_text_dark: '#ffffff',
  widget_bg_dark: '#111827',
  widget_border_dark: '#1f2937',
  widget_accent_dark: '#818cf8',
  page_bg_dark: '#090d16',
  toast_style: 'glass',
  toast_position: 'top-right',
  toast_position_mobile: 'top-center',
  toast_position_tablet: 'top-right',
  modal_style: 'modern-clean',
  modal_position: 'center',
  font_family: 'space-grotesk-inter',
  font_scale: 'normal',
  table_model: 'modern-minimal',
  table_responsive_cards: true,
  table_card_collapse_threshold: 768,
  favicon_url: '',
  pwa_logo_url: '',
  chat_theme: 'material3',
  datepicker_style: 'm3-expressive',
  select_style: 'm3-outlined',
  number_input_style: 'm3-stepper',
};

export function applyGlobalSystemRules(settings?: Partial<SystemSettings> | null): void {
  const s: SystemSettings = {
    ...DEFAULT_SYSTEM_SETTINGS,
    ...(settings || {}),
  };
  activeSettings = s;
  const root = document.documentElement;
  root.setAttribute('data-chat-theme', s.chat_theme || 'material3');
  root.setAttribute('data-datepicker-style', s.datepicker_style || 'm3-expressive');
  root.setAttribute('data-select-style', s.select_style || 'm3-outlined');
  root.setAttribute('data-number-style', s.number_input_style || 'm3-stepper');

  // 1. Light & Dark Mode Custom Colors for Page Background, Buttons and Widgets
  root.style.setProperty('--btn-bg-light', s.btn_bg_light || '#4f46e5');
  root.style.setProperty('--btn-text-light', s.btn_text_light || '#ffffff');
  root.style.setProperty('--widget-bg-light', s.widget_bg_light || '#ffffff');
  root.style.setProperty('--widget-border-light', s.widget_border_light || '#e2e8f0');
  root.style.setProperty('--widget-accent-light', s.widget_accent_light || '#4f46e5');
  root.style.setProperty('--page-bg-light', s.page_bg_light || '#f8fafc');

  root.style.setProperty('--btn-bg-dark', s.btn_bg_dark || '#6366f1');
  root.style.setProperty('--btn-text-dark', s.btn_text_dark || '#ffffff');
  root.style.setProperty('--widget-bg-dark', s.widget_bg_dark || '#111827');
  root.style.setProperty('--widget-border-dark', s.widget_border_dark || '#1f2937');
  root.style.setProperty('--widget-accent-dark', s.widget_accent_dark || '#818cf8');
  root.style.setProperty('--page-bg-dark', s.page_bg_dark || '#090d16');

  // 2. Typography Family
  const fontMap: Record<string, { heading: string; body: string }> = {
    'space-grotesk-inter': {
      heading: "'Space Grotesk', system-ui, sans-serif",
      body: "'Inter', system-ui, sans-serif",
    },
    'space-grotesk': {
      heading: "'Space Grotesk', system-ui, sans-serif",
      body: "'Space Grotesk', system-ui, sans-serif",
    },
    inter: {
      heading: "'Inter', system-ui, sans-serif",
      body: "'Inter', system-ui, sans-serif",
    },
    'plus-jakarta': {
      heading: "'Plus Jakarta Sans', system-ui, sans-serif",
      body: "'Plus Jakarta Sans', system-ui, sans-serif",
    },
  };
  const chosenFont = fontMap[s.font_family] || fontMap['space-grotesk-inter'];
  root.style.setProperty('--font-heading', chosenFont.heading);
  root.style.setProperty('--font-body', chosenFont.body);

  // 3. Font Scale
  const scaleMap: Record<string, string> = {
    compact: '13px',
    normal: '14px',
    comfortable: '15px',
    large: '16px',
  };
  root.style.setProperty('--base-font-size', scaleMap[s.font_scale] || '14px');

  // 4. Global Table Model & Responsive Card Rules
  root.dataset.tableModel = s.table_model || 'modern-minimal';
  root.dataset.responsiveCards = String(s.table_responsive_cards ?? true);

  // 5. Toast Host Position (adaptable dinámicamente según viewport Escritorio / Tablet / Móvil)
  const toastHost = document.getElementById('global-toast-host');
  if (toastHost) {
    toastHost.setAttribute('data-position', getResolvedToastPosition());
  }

  // 6. Dynamic Favicon, PWA Apple Touch Icon, Manifest, Title & Theme Color
  const detectClientImageMime = (url: string): string => {
    const clean = (url || '').trim();
    const dataMatch = /^data:(image\/[a-zA-Z0-9.+-]+);/i.exec(clean);
    if (dataMatch) return dataMatch[1].toLowerCase();
    const withoutQuery = clean.split('?')[0].split('#')[0].toLowerCase();
    if (withoutQuery.endsWith('.png')) return 'image/png';
    if (withoutQuery.endsWith('.jpg') || withoutQuery.endsWith('.jpeg')) return 'image/jpeg';
    if (withoutQuery.endsWith('.webp')) return 'image/webp';
    if (withoutQuery.endsWith('.ico')) return 'image/x-icon';
    if (withoutQuery.endsWith('.svg')) return 'image/svg+xml';
    return 'image/png';
  };

  const brandName = s.commercial_name || 'NexusCRM';
  const versionStamp = s.updated_at ? String(new Date(s.updated_at).getTime()) : '1';
  const withVersion = (url: string): string => {
    if (!url || url.startsWith('data:')) return url;
    const sep = url.includes('?') ? '&' : '?';
    return `${url}${sep}v=${encodeURIComponent(versionStamp)}`;
  };

  document.title = `${brandName} — Sistema SaaS Profesional`;

  const resolvedFavicon = s.favicon_url || s.pwa_logo_url || '/default-icon.svg';
  const resolvedPwaIcon = s.pwa_logo_url || s.favicon_url || '/default-icon.svg';

  const faviconEl = document.getElementById('dynamic-favicon') as HTMLLinkElement | null;
  if (faviconEl) {
    faviconEl.href = withVersion(resolvedFavicon);
    faviconEl.type = detectClientImageMime(resolvedFavicon);
  }
  const appleIconEl = document.getElementById('dynamic-apple-icon') as HTMLLinkElement | null;
  if (appleIconEl) {
    appleIconEl.href = withVersion(resolvedPwaIcon);
  }
  const appleTitleMeta = document.getElementById('dynamic-apple-title') as HTMLMetaElement | null;
  if (appleTitleMeta) {
    appleTitleMeta.content = brandName;
  }
  const manifestEl = document.getElementById('dynamic-manifest') as HTMLLinkElement | null;
  if (manifestEl) {
    const nextManifestHref = `/manifest.webmanifest?v=${encodeURIComponent(versionStamp)}`;
    if (manifestEl.getAttribute('href') !== nextManifestHref) {
      manifestEl.setAttribute('href', nextManifestHref);
    }
  }
  const isDarkScheme = getCurrentResolvedScheme() === 'dark';
  const systemBarBg = isDarkScheme
    ? s.widget_bg_dark || s.page_bg_dark || '#090d16'
    : s.widget_bg_light || s.page_bg_light || '#f8fafc';

  const themeColorMeta = document.getElementById('dynamic-theme-color') as HTMLMetaElement | null;
  if (themeColorMeta) {
    themeColorMeta.content = systemBarBg;
  }

  // Sincronización inteligente de barra superior (status bar) y barra inferior (navigation bar) en APK Android
  try {
    const androidBridge = (window as any).NexusAndroidBridge;
    if (androidBridge && typeof androidBridge.syncSystemBars === 'function') {
      androidBridge.syncSystemBars(systemBarBg, isDarkScheme);
    }
  } catch {}
}

// Color Scheme Management (follows modern-web-guidance `dark-mode` & `dark-mode-toggle`)
export function getCurrentResolvedScheme(): 'light' | 'dark' {
  const meta = document.querySelector('meta[name="color-scheme"]') as HTMLMetaElement | null;
  const content = meta?.content || 'light dark';
  if (content === 'dark') return 'dark';
  if (content === 'light') return 'light';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function setExplicitColorScheme(target: 'light' | 'dark' | 'system'): void {
  const meta = document.querySelector('meta[name="color-scheme"]') as HTMLMetaElement | null;
  if (!meta) return;

  const systemDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  const systemScheme = systemDark ? 'dark' : 'light';

  if (target === 'system' || target === systemScheme) {
    try {
      localStorage.removeItem('color-scheme');
    } catch {}
    meta.content = 'light dark';
  } else {
    try {
      localStorage.setItem('color-scheme', target);
    } catch {}
    meta.content = target;
  }

  if (activeSettings) {
    applyGlobalSystemRules(activeSettings);
  }
}

export function toggleColorScheme(): 'light' | 'dark' {
  const current = getCurrentResolvedScheme();
  const next = current === 'dark' ? 'light' : 'dark';
  setExplicitColorScheme(next);
  return next;
}

// ============================================================================
// MOTOR GLOBAL DE NOTIFICACIONES (TOASTS CON POPOVER="MANUAL")
// ============================================================================
export function getResolvedToastPosition(override?: SystemSettings['toast_position']): string {
  if (override) return override;
  const width = typeof window !== 'undefined' ? window.innerWidth : 1200;
  if (width <= 640) {
    return activeSettings?.toast_position_mobile || 'top-center';
  } else if (width <= 1024) {
    return activeSettings?.toast_position_tablet || activeSettings?.toast_position || 'top-right';
  }
  return activeSettings?.toast_position || 'top-right';
}

export function showSystemToast(
  title: string,
  message: string,
  type: 'success' | 'info' | 'warning' | 'danger' = 'success',
  overrideStyle?: SystemSettings['toast_style'],
  overridePosition?: SystemSettings['toast_position']
): void {
  const host = document.getElementById('global-toast-host');
  if (!host) return;

  const pos = overridePosition || getResolvedToastPosition();
  const style = overrideStyle || activeSettings?.toast_style || 'glass';
  host.setAttribute('data-position', pos);

  const toastEl = document.createElement('div');
  const toastId = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  toastEl.id = toastId;
  toastEl.className = 'crm-toast';
  // MANDATORY: Use popover="manual" so the notification stays visible until explicitly closed or timed out
  toastEl.setAttribute('popover', 'manual');

  const iconColors: Record<string, string> = {
    success: '#10b981',
    info: 'var(--widget-accent)',
    warning: '#f59e0b',
    danger: '#ef4444',
  };

  const iconNameMap: Record<string, 'checkCircle' | 'info' | 'alertTriangle' | 'xCircle'> = {
    success: 'checkCircle',
    info: 'info',
    warning: 'alertTriangle',
    danger: 'xCircle',
  };

  toastEl.innerHTML = `
    <div class="crm-toast-card" data-style="${style}">
      <div style="display:flex;align-items:flex-start;gap:0.7rem;">
        <span style="flex-shrink:0;margin-top:2px;color:${style === 'filled' ? 'currentColor' : iconColors[type]};">
          ${svgIcon(iconNameMap[type], 20)}
        </span>
        <div>
          <strong style="display:block;font-size:0.88rem;line-height:1.25;">${title}</strong>
          <span style="display:block;font-size:0.8rem;opacity:0.88;margin-top:0.18rem;">${message}</span>
        </div>
      </div>
      <button type="button" popovertarget="${toastId}" popovertargetaction="hide" aria-label="Cerrar notificación"
        style="background:none;border:none;color:inherit;opacity:0.75;cursor:pointer;padding:4px;display:inline-flex;align-items:center;justify-content:center;">
        ${svgIcon('close', 16)}
      </button>
    </div>
  `;

  host.appendChild(toastEl);

  const updateStackPositions = () => {
    const children = Array.from(host.querySelectorAll('.crm-toast')) as HTMLElement[];
    const isBottom = pos.startsWith('bottom');
    const isLeft = pos.endsWith('left');
    const isCenter = pos.endsWith('center');

    let offset = 20;
    children.forEach((el) => {
      el.style.top = isBottom ? 'auto' : `${offset}px`;
      el.style.bottom = isBottom ? `${offset}px` : 'auto';
      if (isCenter) {
        el.style.left = '50%';
        el.style.right = 'auto';
        el.style.transform = 'translateX(-50%)';
      } else if (isLeft) {
        el.style.left = '20px';
        el.style.right = 'auto';
        el.style.transform = 'none';
      } else {
        el.style.right = '20px';
        el.style.left = 'auto';
        el.style.transform = 'none';
      }
      offset += (el.offsetHeight || 72) + 10;
    });
  };

  if ('popover' in HTMLElement.prototype && typeof (toastEl as any).showPopover === 'function') {
    try {
      (toastEl as any).showPopover();
    } catch {}
  }

  requestAnimationFrame(updateStackPositions);

  const closeBtn = toastEl.querySelector('button');
  const dismiss = () => {
    try {
      if ('popover' in HTMLElement.prototype && typeof (toastEl as any).hidePopover === 'function') {
        (toastEl as any).hidePopover();
      }
    } catch {}
    toastEl.remove();
    updateStackPositions();
  };

  closeBtn?.addEventListener('click', dismiss);
  setTimeout(dismiss, 4200);
}

// ============================================================================
// MOTOR GLOBAL DE MODALES DE CONFIRMACIÓN (<dialog closedby="any">)
// ============================================================================
let dialogFallbackInitialized = false;

function ensureDialogLightDismissFallback(dialog: HTMLDialogElement): void {
  // MANDATORY: For browsers that do not yet support closedby, implement bounding rect light-dismiss fallback
  if (!('closedBy' in HTMLDialogElement.prototype)) {
    dialog.addEventListener('click', (event: MouseEvent) => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      const isDialogContent =
        rect.top <= event.clientY &&
        event.clientY <= rect.top + rect.height &&
        rect.left <= event.clientX &&
        event.clientX <= rect.left + rect.width;
      if (isDialogContent) return;
      dialog.close('cancel');
    });
  }
}

export function showSystemConfirmModal(options: {
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  overrideStyle?: SystemSettings['modal_style'];
  overridePosition?: SystemSettings['modal_position'];
}): Promise<boolean> {
  return new Promise((resolve) => {
    const dialog = document.getElementById('global-confirm-dialog') as HTMLDialogElement | null;
    if (!dialog) {
      resolve(false);
      return;
    }

    if (!dialogFallbackInitialized) {
      ensureDialogLightDismissFallback(dialog);
      const formDialog = document.getElementById('global-form-dialog') as HTMLDialogElement | null;
      if (formDialog) ensureDialogLightDismissFallback(formDialog);
      dialogFallbackInitialized = true;
    }

    const style = options.overrideStyle || activeSettings?.modal_style || 'modern-clean';
    const position = options.overridePosition || activeSettings?.modal_position || 'center';

    dialog.setAttribute('data-position', position);
    dialog.innerHTML = `
      <div class="crm-modal-surface" data-style="${style}">
        <div style="display:flex;align-items:center;gap:0.75rem;margin-bottom:0.85rem;">
          <div style="width:40px;height:40px;border-radius:10px;display:flex;align-items:center;justify-content:center;background:${
            options.danger ? 'rgba(239,68,68,0.15)' : 'color-mix(in srgb, var(--widget-accent) 16%, transparent)'
          };color:${options.danger ? '#ef4444' : 'var(--widget-accent)'};flex-shrink:0;">
            ${options.danger ? svgIcon('trash', 20) : svgIcon('checkCircle', 20)}
          </div>
          <div>
            <h3 id="confirm-dialog-title" style="font-size:1.1rem;">${options.title}</h3>
            <span style="font-size:0.74rem;color:var(--text-muted);">Estilo: ${style} • Posición: ${position}</span>
          </div>
        </div>
        <p style="font-size:0.92rem;color:var(--text-secondary);margin-bottom:1.35rem;line-height:1.55;">
          ${options.description}
        </p>
        <div style="display:flex;justify-content:flex-end;gap:0.65rem;">
          <button type="button" class="btn btn-secondary" id="modal-cancel-btn">
            ${options.cancelLabel || 'Cancelar'}
          </button>
          <button type="button" class="btn ${options.danger ? 'btn-danger' : 'btn-primary'}" id="modal-confirm-btn">
            ${options.confirmLabel || 'Confirmar acción'}
          </button>
        </div>
      </div>
    `;

    let settled = false;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Enter') {
        const activeId = (document.activeElement as HTMLElement | null)?.id;
        if (activeId === 'modal-cancel-btn') return;
        ev.preventDefault();
        ev.stopPropagation();
        finish(true);
      }
    };

    const finish = (result: boolean) => {
      if (settled) return;
      settled = true;
      document.removeEventListener('keydown', onKeyDown, true);
      if (dialog.open) dialog.close();
      resolve(result);
    };

    document.addEventListener('keydown', onKeyDown, true);
    dialog.querySelector('#modal-cancel-btn')?.addEventListener('click', () => finish(false));
    dialog.querySelector('#modal-confirm-btn')?.addEventListener('click', () => finish(true));
    dialog.addEventListener(
      'close',
      () => {
        finish(false);
      },
      { once: true }
    );

    dialog.showModal();
    (dialog.querySelector('#modal-confirm-btn') as HTMLButtonElement | null)?.focus();
  });
}

export interface SystemFormModalField {
  name: string;
  label: string;
  type?: 'text' | 'number' | 'date' | 'email' | 'tel' | 'textarea' | 'select';
  value?: string;
  placeholder?: string;
  required?: boolean;
  min?: number;
  max?: number;
  options?: Array<{ value: string; label: string }>;
}

/**
 * Modal global de formularios del sistema (reemplaza por completo window.prompt).
 * Respeta el estilo (modal_style) y posición (modal_position) globales y Material Design 3.
 */
export function showSystemFormModal(options: {
  title: string;
  subtitle?: string;
  icon?: IconName;
  fields: SystemFormModalField[];
  confirmLabel?: string;
  cancelLabel?: string;
}): Promise<Record<string, string> | null> {
  return new Promise((resolve) => {
    const dialog = (document.getElementById('global-form-dialog') ||
      document.getElementById('global-confirm-dialog')) as HTMLDialogElement | null;
    if (!dialog) {
      resolve(null);
      return;
    }

    if (!dialogFallbackInitialized) {
      const confirmDialog = document.getElementById('global-confirm-dialog') as HTMLDialogElement | null;
      if (confirmDialog) ensureDialogLightDismissFallback(confirmDialog);
      ensureDialogLightDismissFallback(dialog);
      dialogFallbackInitialized = true;
    }

    const esc = (s: string) =>
      String(s || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

    const style = activeSettings?.modal_style || 'modern-clean';
    const position = activeSettings?.modal_position || 'center';

    const fieldsHtml = options.fields
      .map((f) => {
        const reqAttr = f.required ? 'required' : '';
        const val = esc(f.value ?? '');
        const ph = esc(f.placeholder ?? '');
        let control = '';
        if (f.type === 'textarea') {
          control = `<textarea class="form-control" name="${esc(f.name)}" rows="3" placeholder="${ph}" ${reqAttr}>${val}</textarea>`;
        } else if (f.type === 'select') {
          control = `
            <select class="form-select" name="${esc(f.name)}" ${reqAttr}>
              ${(f.options || [])
                .map(
                  (opt) =>
                    `<option value="${esc(opt.value)}" ${opt.value === (f.value ?? '') ? 'selected' : ''}>${esc(opt.label)}</option>`
                )
                .join('')}
            </select>
          `;
        } else {
          const minAttr = f.min !== undefined ? `min="${f.min}"` : '';
          const maxAttr = f.max !== undefined ? `max="${f.max}"` : '';
          control = `<input type="${f.type || 'text'}" class="form-control" name="${esc(f.name)}" value="${val}" placeholder="${ph}" ${minAttr} ${maxAttr} ${reqAttr} />`;
        }
        return `
          <div class="form-group">
            <label class="form-label">${esc(f.label)}${f.required ? ' *' : ''}</label>
            ${control}
          </div>
        `;
      })
      .join('');

    dialog.setAttribute('data-position', position);
    dialog.innerHTML = `
      <form class="crm-modal-surface" data-style="${style}" id="sys-global-form-el">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:0.75rem;margin-bottom:1rem;">
          <div style="display:flex;align-items:center;gap:0.7rem;">
            <div style="width:40px;height:40px;border-radius:12px;display:flex;align-items:center;justify-content:center;background:color-mix(in srgb, var(--widget-accent) 16%, transparent);color:var(--widget-accent);flex-shrink:0;">
              ${svgIcon(options.icon || 'plus', 20)}
            </div>
            <div>
              <h3 style="font-size:1.08rem;margin:0;">${esc(options.title)}</h3>
              ${options.subtitle ? `<span style="font-size:0.76rem;color:var(--text-muted);">${esc(options.subtitle)}</span>` : ''}
            </div>
          </div>
          <button type="button" class="btn btn-secondary btn-icon" id="sys-form-close-x" aria-label="Cerrar">
            ${svgIcon('close', 16)}
          </button>
        </div>

        <div style="display:flex;flex-direction:column;gap:0.85rem;margin-bottom:1.25rem;max-height:62vh;overflow-y:auto;padding-right:0.15rem;">
          ${fieldsHtml}
        </div>

        <div style="display:flex;justify-content:flex-end;gap:0.65rem;">
          <button type="button" class="btn btn-secondary" id="sys-form-cancel-btn">
            ${esc(options.cancelLabel || 'Cancelar')}
          </button>
          <button type="submit" class="btn btn-primary" id="sys-form-submit-btn">
            ${svgIcon('check', 15)}
            <span>${esc(options.confirmLabel || 'Guardar')}</span>
          </button>
        </div>
      </form>
    `;

    let settled = false;
    const finish = (result: Record<string, string> | null) => {
      if (settled) return;
      settled = true;
      if (dialog.open) dialog.close();
      resolve(result);
    };

    const formEl = dialog.querySelector('#sys-global-form-el') as HTMLFormElement | null;
    dialog.querySelector('#sys-form-cancel-btn')?.addEventListener('click', () => finish(null));
    dialog.querySelector('#sys-form-close-x')?.addEventListener('click', () => finish(null));
    formEl?.addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(formEl);
      const data: Record<string, string> = {};
      for (const f of options.fields) {
        data[f.name] = String(fd.get(f.name) ?? '').trim();
      }
      finish(data);
    });
    dialog.addEventListener('close', () => finish(null), { once: true });

    if (!dialog.open) {
      dialog.showModal();
    }
    const firstInput = formEl?.querySelector('input, textarea, select') as HTMLElement | null;
    setTimeout(() => firstInput?.focus(), 40);
  });
}

// ============================================================================
// MOTOR GLOBAL DE TABLAS Y CARDS RESPONSIVAS DESGLOSABLES
// ============================================================================
export function renderGlobalDataTable<T>(options: {
  ariaLabel: string;
  columns: GlobalTableColumn<T>[];
  rows: T[];
  collapseThreshold?: number;
  forceMobilePreview?: boolean;
}): string {
  const threshold = options.collapseThreshold ?? activeSettings?.table_card_collapse_threshold ?? 4;
  const dataCols = options.columns.filter((c) => !c.isActions);
  const hasCollapsibleFields = dataCols.length > threshold;

  const theadCells = options.columns.map((c) => `<th scope="col">${c.label}</th>`).join('');

  const tbodyRows = options.rows
    .map((row, rowIdx) => {
      let dataIndex = 0;
      const cellsHtml: string[] = [];

      options.columns.forEach((col) => {
        if (col.isActions) {
          cellsHtml.push(`<td data-label="${col.label}">${col.render(row)}</td>`);
        } else {
          dataIndex++;
          const isCollapsible = dataIndex > threshold;
          cellsHtml.push(
            `<td data-label="${col.label}" class="${isCollapsible ? 'is-collapsible-field' : ''}">${col.render(row)}</td>`
          );
        }
      });

      if (hasCollapsibleFields) {
        const extraCount = dataCols.length - threshold;
        const toggleCell = `
          <td class="card-collapse-toggle-row">
            <button type="button" class="btn btn-secondary btn-sm js-toggle-card-details" data-extra-count="${extraCount}" style="width:100%;">
              ${svgIcon('chevronDown', 15)}
              <span>Ver más detalles (+${extraCount} campos)</span>
            </button>
          </td>
        `;
        const actionsIndex = options.columns.findIndex((c) => c.isActions);
        if (actionsIndex !== -1) {
          cellsHtml.splice(actionsIndex, 0, toggleCell);
        } else {
          cellsHtml.push(toggleCell);
        }
      }

      return `<tr data-row-index="${rowIdx}">${cellsHtml.join('')}</tr>`;
    })
    .join('');

  return `
    <div tabindex="0" role="region" aria-label="${options.ariaLabel}" class="table-wrapper" ${
      options.forceMobilePreview ? 'style="max-width: 480px; margin-inline: auto;"' : ''
    }>
      <table class="crm-global-table">
        <thead>
          <tr>${theadCells}</tr>
        </thead>
        <tbody>
          ${
            tbodyRows ||
            `<tr><td colspan="${options.columns.length}" style="text-align:center;padding:2rem;color:var(--text-muted);">No hay registros para mostrar.</td></tr>`
          }
        </tbody>
      </table>
    </div>
  `;
}

export function bindGlobalTableCardToggles(root: ParentNode = document): void {
  root.querySelectorAll('.js-toggle-card-details').forEach((btn) => {
    if ((btn as any).__bound) return;
    (btn as any).__bound = true;
    btn.addEventListener('click', () => {
      const tr = btn.closest('tr');
      if (!tr) return;
      const expanded = tr.classList.toggle('card-expanded');
      const extraCount = btn.getAttribute('data-extra-count') || '';
      btn.innerHTML = expanded
        ? `${svgIcon('chevronUp', 15)} <span>Ocultar detalles adicionales</span>`
        : `${svgIcon('chevronDown', 15)} <span>Ver más detalles (+${extraCount} campos)</span>`;
    });
  });
}
