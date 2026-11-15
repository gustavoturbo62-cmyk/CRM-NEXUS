import {
  SystemSettings,
  UserItem,
  RoleItem,
  ModuleCatalogItem,
  ModulePermission,
  ChannelConnections,
  OmnichannelConversation,
  OmnichannelMessage,
  QuickReplyItem,
  CrmTagItem,
  ConversationNoteItem,
} from './types';
import {
  applyGlobalSystemRules,
  DEFAULT_SYSTEM_SETTINGS,
  CURRENCY_CATALOG,
  formatSystemCurrency,
  getCurrentResolvedScheme,
  toggleColorScheme,
  showSystemToast,
  getResolvedToastPosition,
  showSystemConfirmModal,
  renderGlobalDataTable,
  bindGlobalTableCardToggles,
} from './theme-engine';
import { svgIcon } from './icons';
import {
  OmnichannelSubState,
  renderOmnichannelInboxModuleHtml,
  renderTabConnectionsHtml,
  bindOmnichannelInboxEvents,
  bindTabConnectionsEvents,
  parseTagsJson,
  renderMinimalTagPill,
  openTagsManagerModal,
} from './inbox-and-connections';

interface AppState {
  token: string | null;
  user: UserItem | null;
  settings: SystemSettings | null;
  dbEngine: string;
  activeModule: 'mensajes' | 'configuracion';
  activeConfigTab: 'global' | 'personalization' | 'roles-users' | 'connections';
  modulesCatalog: ModuleCatalogItem[];
  roles: RoleItem[];
  users: UserItem[];
  omnichannel: OmnichannelSubState;
  mobileSidebarOpen: boolean;
  simulateMobileTableCards: boolean;
  deferredPwaPrompt: any;
}

const state: AppState = {
  token: localStorage.getItem('nexus_crm_token'),
  user: null,
  settings: null,
  dbEngine: 'PostgreSQL',
  activeModule: 'mensajes',
  activeConfigTab: 'global',
  modulesCatalog: [],
  roles: [],
  users: [],
  omnichannel: {
    connections: null,
    conversations: [],
    messages: [],
    quickReplies: [],
    tags: [],
    notes: [],
    users: [],
    selectedConversationId: null,
    channelFilter: 'all',
    tagFilter: '',
    searchQuery: '',
    sideDrawerTab: 'none',
    pendingAttachment: null,
    replyingTo: null,
  },
  mobileSidebarOpen: false,
  simulateMobileTableCards: false,
  deferredPwaPrompt: null,
};

// ============================================================================
// REGISTRO DE SERVICE WORKER Y EVENTOS PWA
// ============================================================================
function registerPwaServiceWorker(): void {
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch((err) => {
        console.warn('Registro SW:', err);
      });
    });
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    state.deferredPwaPrompt = e;
    const installBtn = document.getElementById('pwa-install-btn');
    if (installBtn) installBtn.style.display = 'inline-flex';
  });
}

// ============================================================================
// CLIENTE API
// ============================================================================
async function apiFetch<T = any>(url: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };

  if (state.token) {
    headers['Authorization'] = `Bearer ${state.token}`;
  }

  const res = await fetch(url, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Error HTTP ${res.status}`);
  }
  return data as T;
}

function hasModulePermission(
  moduleKey: string,
  action: 'can_view' | 'can_create' | 'can_edit' | 'can_delete'
): boolean {
  const perms = state.user?.role?.permissions;
  if (!perms) return true;
  const found = perms.find((p) => p.module_key === moduleKey);
  return found ? Boolean(found[action]) : false;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('No se pudo leer el archivo'));
    reader.readAsDataURL(file);
  });
}

// ============================================================================
// PANTALLA DE LOGIN MODERNO SAAS PROFESIONAL (CERO EMOTICONES)
// ============================================================================
function renderLoginScreen(): void {
  const app = document.getElementById('app');
  if (!app || !state.settings) return;

  const s = state.settings;
  const isDark = getCurrentResolvedScheme() === 'dark';
  const logoSrc = s.pwa_logo_url || '/default-icon.svg';

  app.innerHTML = `
    <div class="auth-screen">
      <!-- Panel Izquierdo de Presentación SaaS -->
      <section class="auth-showcase">
        <div class="auth-showcase-brand">
          <img src="${logoSrc}" alt="Logo ${s.commercial_name}" />
          <div>
            <strong class="heading-font" style="font-size:1.15rem;display:block;">${s.commercial_name}</strong>
            <span style="font-size:0.78rem;color:#94a3b8;">${s.legal_name} • RUC ${s.ruc}</span>
          </div>
        </div>

        <div class="auth-hero-copy">
          <span class="badge" style="margin-bottom:1rem;background:rgba(255,255,255,0.1);color:#fff;border-color:rgba(255,255,255,0.2);">
            ${svgIcon('sparkles', 14)}
            <span>Bandeja Omnicanal WhatsApp • Facebook • Instagram • TikTok</span>
          </span>
          <h1>Centralice sus mensajes y conexiones en una sola plataforma SaaS.</h1>
          <p>
            Opere WhatsApp mediante Servidor QR interno o WhatsApp Cloud API (Mensajes Masivos y Chatbot), junto con las bandejas de Facebook, Instagram y TikTok bajo reglas globales unificadas.
          </p>
          <div class="auth-metrics-grid">
            <div class="auth-metric-card">
              <strong>4 Redes</strong>
              <span>WA • FB • IG • TikTok</span>
            </div>
            <div class="auth-metric-card">
              <strong>QR + API</strong>
              <span>Doble Motor WhatsApp</span>
            </div>
            <div class="auth-metric-card">
              <strong>${formatSystemCurrency(148500)}</strong>
              <span>Moneda Regla Global</span>
            </div>
          </div>
        </div>

        <div style="display:flex;align-items:center;justify-content:space-between;font-size:0.78rem;color:#94a3b8;">
          <span>Motor BD: ${state.dbEngine}</span>
          <span>Soporte: ${s.email} • ${s.phone}</span>
        </div>
      </section>

      <!-- Panel Derecho: Formulario de Acceso -->
      <section class="auth-form-panel">
        <div style="position:absolute;top:1.25rem;right:1.5rem;">
          <button type="button" class="theme-Mode-switcher-btn" id="login-theme-toggle">
            ${isDark ? svgIcon('sun', 15) : svgIcon('moon', 15)}
            <span>${isDark ? 'Modo Claro' : 'Modo Oscuro'}</span>
          </button>
        </div>

        <div class="auth-card">
          <div style="display:flex;align-items:center;gap:0.75rem;margin-bottom:1.5rem;">
            <img src="${logoSrc}" alt="Logo" style="width:42px;height:42px;border-radius:10px;object-fit:cover;" />
            <div>
              <h2 style="font-size:1.35rem;">Iniciar Sesión</h2>
              <p style="font-size:0.84rem;color:var(--text-muted);">Acceda a su bandeja omnicanal en ${s.commercial_name}</p>
            </div>
          </div>

          <form id="login-form" style="display:flex;flex-direction:column;gap:1.1rem;">
            <div class="form-group">
              <label class="form-label" for="email">Correo electrónico corporativo</label>
              <input
                type="email"
                id="email"
                name="email"
                class="form-control"
                placeholder="admin@nexuscrm.pe"
                autocomplete="username"
                spellcheck="false"
                enterkeyhint="next"
                value="admin@nexuscrm.pe"
                required
              />
            </div>

            <div class="form-group">
              <label class="form-label" for="current-password">
                <span>Contraseña</span>
                <a href="#forgot" id="forgot-password-link" style="font-size:0.78rem;color:var(--widget-accent);text-decoration:none;">
                  ¿Olvidó su contraseña?
                </a>
              </label>
              <div class="password-input-wrapper">
                <input
                  type="password"
                  id="current-password"
                  name="password"
                  class="form-control"
                  placeholder="••••••••••••"
                  autocomplete="current-password"
                  enterkeyhint="done"
                  value="Admin123!"
                  required
                />
                <button
                  type="button"
                  class="password-toggle-btn"
                  id="toggle-password-visibility"
                  aria-label="Mostrar u ocultar contraseña"
                  title="Mostrar u ocultar contraseña"
                >
                  ${svgIcon('eye', 18)}
                </button>
              </div>
            </div>

            <button type="submit" class="btn btn-primary" id="login-submit-btn" style="width:100%;padding:0.75rem;margin-top:0.25rem;">
              <span>Iniciar Sesión en ${s.commercial_name}</span>
            </button>
          </form>

          <div class="demo-accounts-box">
            <span style="font-size:0.75rem;font-weight:700;color:var(--text-muted);text-transform:uppercase;letter-spacing:0.05em;">
              Cuentas de Acceso Rápido (Clave: Admin123!)
            </span>
            <button type="button" class="demo-account-chip js-fill-demo" data-email="admin@nexuscrm.pe">
              <span><strong>César Administrador</strong> (admin@nexuscrm.pe)</span>
              <span class="badge">Super Admin</span>
            </button>
            <button type="button" class="demo-account-chip js-fill-demo" data-email="valeria@nexuscrm.pe">
              <span><strong>Valeria Mendoza</strong> (valeria@nexuscrm.pe)</span>
              <span class="badge">Supervisor</span>
            </button>
            <button type="button" class="demo-account-chip js-fill-demo" data-email="lucia@nexuscrm.pe">
              <span><strong>Lucía Paredes</strong> (lucia@nexuscrm.pe)</span>
              <span class="badge">Solo Lectura</span>
            </button>
          </div>
        </div>
      </section>
    </div>
  `;

  document.getElementById('login-theme-toggle')?.addEventListener('click', () => {
    toggleColorScheme();
    renderLoginScreen();
  });

  const pwdInput = document.getElementById('current-password') as HTMLInputElement | null;
  const togglePwdBtn = document.getElementById('toggle-password-visibility');
  togglePwdBtn?.addEventListener('click', () => {
    if (!pwdInput) return;
    const showing = pwdInput.type === 'text';
    pwdInput.type = showing ? 'password' : 'text';
    togglePwdBtn.innerHTML = showing ? svgIcon('eye', 18) : svgIcon('eyeOff', 18);
  });

  document.getElementById('forgot-password-link')?.addEventListener('click', (e) => {
    e.preventDefault();
    showSystemToast(
      'Recuperación de Acceso',
      `Contacte al administrador en ${s.email} o use las credenciales de demostración (Admin123!).`,
      'info'
    );
  });

  document.querySelectorAll('.js-fill-demo').forEach((btn) => {
    btn.addEventListener('click', () => {
      const email = btn.getAttribute('data-email') || 'admin@nexuscrm.pe';
      const emailEl = document.getElementById('email') as HTMLInputElement | null;
      if (emailEl && pwdInput) {
        emailEl.value = email;
        pwdInput.value = 'Admin123!';
        showSystemToast('Credenciales cargadas', `Cuenta seleccionada: ${email}`, 'info');
      }
    });
  });

  document.getElementById('login-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const emailEl = document.getElementById('email') as HTMLInputElement;
    const submitBtn = document.getElementById('login-submit-btn') as HTMLButtonElement;
    if (!emailEl || !pwdInput) return;

    try {
      submitBtn.disabled = true;
      submitBtn.textContent = 'Verificando credenciales...';

      const res = await apiFetch<{ token: string; user: UserItem }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          email: emailEl.value.trim(),
          password: pwdInput.value,
        }),
      });

      state.token = res.token;
      state.user = res.user;
      localStorage.setItem('nexus_crm_token', res.token);

      await Promise.all([loadRbacData(), loadInboxAndConnections()]);
      showSystemToast(
        `Bienvenido, ${res.user.full_name}`,
        `Sesión iniciada con rol: ${res.user.role?.name || 'Usuario'}`,
        'success'
      );
      renderMainWorkspace();
    } catch (err) {
      showSystemToast('Error de autenticación', (err as Error).message, 'danger');
      submitBtn.disabled = false;
      submitBtn.textContent = `Iniciar Sesión en ${s.commercial_name}`;
    }
  });
}

// ============================================================================
// CARGA DE DATOS RBAC Y OMNICANAL
// ============================================================================
async function loadRbacData(): Promise<void> {
  const data = await apiFetch<{
    modules: ModuleCatalogItem[];
    roles: RoleItem[];
    users: UserItem[];
  }>('/api/rbac');

  state.modulesCatalog = data.modules;
  state.roles = data.roles;
  state.users = data.users;
}

async function loadInboxAndConnections(): Promise<void> {
  const selectedConvId = state.omnichannel.selectedConversationId;
  const url = selectedConvId
    ? `/api/inbox?active_conv_id=${selectedConvId}`
    : `/api/inbox`;
  const data = await apiFetch<{
    conversations: OmnichannelConversation[];
    messages: OmnichannelMessage[];
    connections: ChannelConnections;
    quickReplies?: QuickReplyItem[];
    tags?: CrmTagItem[];
    notes?: ConversationNoteItem[];
    users?: UserItem[];
  }>(url);

  state.omnichannel.conversations = data.conversations;
  state.omnichannel.messages = data.messages;
  state.omnichannel.connections = data.connections;
  state.omnichannel.quickReplies = data.quickReplies || [];
  state.omnichannel.tags = data.tags || [];
  state.omnichannel.notes = data.notes || [];
  state.omnichannel.users = data.users || state.users;

  if (
    !state.omnichannel.selectedConversationId &&
    data.conversations.length > 0 &&
    window.innerWidth > 768
  ) {
    state.omnichannel.selectedConversationId = data.conversations[0].id;
  }
}

// ============================================================================
// SISTEMA DE ACTUALIZACIÓN EN VIVO (WEB PWA & NATIVE ANDROID APP HYBRID)
// ============================================================================
let currentAppBuild = 120;
let updateBannerActive = false;

async function checkForSystemUpdates(manual = false): Promise<void> {
  try {
    const res = await fetch('/api/app-version');
    if (!res.ok) return;
    const info = await res.json();
    if (info && info.buildNumber && info.buildNumber > currentAppBuild) {
      if (updateBannerActive) return;
      updateBannerActive = true;

      const toast = document.createElement('div');
      toast.className = 'live-update-toast';
      toast.innerHTML = `
        <div style="display:flex;align-items:center;gap:0.6rem;">
          <span style="color:var(--widget-accent);">${svgIcon('refresh', 18)}</span>
          <div style="font-size:0.8rem;line-height:1.3;">
            <strong style="display:block;color:var(--text-primary);">Nueva versión disponible (v${info.version})</strong>
            <span style="color:var(--text-muted);">${info.releaseNotes}</span>
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:0.4rem;">
          <button type="button" class="btn btn-primary btn-sm" id="btn-apply-update">
            Actualizar
          </button>
          <button type="button" class="btn btn-secondary btn-sm" id="btn-dismiss-update">
            ${svgIcon('close', 12)}
          </button>
        </div>
      `;
      document.body.appendChild(toast);

      toast.querySelector('#btn-apply-update')?.addEventListener('click', () => {
        if ('serviceWorker' in navigator) {
          navigator.serviceWorker.getRegistrations().then((regs) => {
            regs.forEach((r) => r.update());
          });
        }
        window.location.reload();
      });

      toast.querySelector('#btn-dismiss-update')?.addEventListener('click', () => {
        toast.remove();
        updateBannerActive = false;
      });

      if (info.forceUpdate) {
        setTimeout(() => {
          window.location.reload();
        }, 3000);
      }
    } else if (manual) {
      showSystemToast(
        'Sistema Actualizado',
        `NexusCRM está ejecutando la versión más reciente (v${info.version || '1.2.0'}).`,
        'success'
      );
    }
  } catch {
    if (manual) {
      showSystemToast('Conexión', 'No se pudo verificar la versión en este momento.', 'info');
    }
  }
}

// ============================================================================
// LAYOUT PRINCIPAL: SIDEBAR IZQUIERDO + CARD DE PERFIL ABAJO + ÁREA SIN HEADER
// ============================================================================
function renderMainWorkspace(): void {
  const app = document.getElementById('app');
  if (!app || !state.settings || !state.user) return;

  const s = state.settings;
  const u = state.user;
  const isDark = getCurrentResolvedScheme() === 'dark';
  const logoSrc = s.pwa_logo_url || '/default-icon.svg';

  const totalUnread = state.omnichannel.conversations.reduce(
    (acc, c) => acc + Number(c.unread_count || 0),
    0
  );

  const inMobileChat =
    state.activeModule === 'mensajes' && state.omnichannel.selectedConversationId !== null;

  app.innerHTML = `
    <div class="app-shell ${inMobileChat ? 'mobile-in-chat' : ''}" data-active-module="${state.activeModule}">
      <div class="sidebar-backdrop ${state.mobileSidebarOpen ? 'open' : ''}" id="sidebar-backdrop"></div>

      <!-- CABECERA MÓVIL TIPO APP (Oculta automáticamente cuando está dentro de un chat) -->
      <header class="mobile-app-header">
        <div style="display:flex;align-items:center;gap:0.6rem;">
          <button type="button" class="mobile-header-btn" id="mobile-header-menu-btn" aria-label="Abrir menú">
            ${svgIcon('menu', 20)}
          </button>
          <div style="display:flex;align-items:center;gap:0.45rem;">
            <img src="${logoSrc}" alt="Logo" class="mobile-header-logo" />
            <span class="mobile-header-title">${s.commercial_name}</span>
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:0.35rem;">
          <button type="button" class="mobile-header-btn" id="mobile-header-theme-btn" title="Cambiar modo de color">
            ${isDark ? svgIcon('sun', 17) : svgIcon('moon', 17)}
          </button>
          <button type="button" class="mobile-header-btn" id="mobile-header-sync-btn" title="Buscar actualizaciones en vivo">
            ${svgIcon('refresh', 16)}
          </button>
        </div>
      </header>

      <!-- SIDEBAR IZQUIERDO MODERNO -->
      <aside class="app-sidebar ${state.mobileSidebarOpen ? 'open' : ''}" id="app-sidebar">
        <div>
          <div class="sidebar-brand">
            <img src="${logoSrc}" alt="Logo" class="sidebar-brand-logo" />
            <div class="sidebar-brand-text">
              <h2 title="${s.commercial_name}">${s.commercial_name}</h2>
              <span title="RUC: ${s.ruc} • Moneda: ${s.currency}">RUC ${s.ruc} • ${s.currency}</span>
            </div>
          </div>

          <nav class="sidebar-nav" aria-label="Navegación Principal del Sistema">
            <span class="sidebar-section-label">Módulos del Sistema</span>

            <button type="button" class="sidebar-nav-item ${state.activeModule === 'mensajes' ? 'active' : ''} js-nav-module" data-module="mensajes">
              <span class="sidebar-nav-item-left">
                ${svgIcon('messageSquare', 18)}
                <span>Bandeja de Mensajes</span>
              </span>
              ${
                totalUnread > 0
                  ? `<span style="font-size:0.7rem;font-weight:700;padding:0.1rem 0.5rem;border-radius:99px;background:var(--btn-bg);color:var(--btn-text);">
                      ${totalUnread}
                    </span>`
                  : `<span style="font-size:0.68rem;opacity:0.75;padding:0.1rem 0.45rem;border-radius:99px;background:var(--surface-subtle);">WA•FB•IG•TT</span>`
              }
            </button>

            <button type="button" class="sidebar-nav-item ${state.activeModule === 'configuracion' ? 'active' : ''} js-nav-module" data-module="configuracion">
              <span class="sidebar-nav-item-left">
                ${svgIcon('settings', 18)}
                <span>Configuración</span>
              </span>
              <span style="font-size:0.68rem;opacity:0.75;padding:0.1rem 0.45rem;border-radius:99px;background:var(--surface-subtle);">
                4 Pestañas
              </span>
            </button>

            <div style="margin-top:1rem;padding:0.75rem;border-radius:0.75rem;background:var(--surface-subtle);border:1px dashed var(--widget-border);">
              <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:0.35rem;">
                <strong style="font-size:0.76rem;color:var(--text-primary);display:inline-flex;align-items:center;gap:0.35rem;">
                  ${svgIcon('smartphone', 14)}
                  <span>Estado PWA</span>
                </strong>
                <span class="badge" style="font-size:0.68rem;padding:0.1rem 0.45rem;">Activa</span>
              </div>
              <p style="font-size:0.73rem;color:var(--text-muted);line-height:1.4;">
                Manifiesto dinámico, Service Worker y reglas globales sincronizadas.
              </p>
              <button type="button" id="pwa-install-btn" class="btn btn-primary btn-sm" style="width:100%;margin-top:0.5rem;display:${
                state.deferredPwaPrompt ? 'inline-flex' : 'none'
              };">
                ${svgIcon('smartphone', 14)}
                <span>Instalar App PWA</span>
              </button>
            </div>
          </nav>
        </div>

        <!-- CARD INFERIOR DEL SIDEBAR: FOTO, NOMBRE, SWITCHER MODO OSCURO/CLARO Y CERRAR SESIÓN -->
        <div class="sidebar-user-card">
          <div class="sidebar-user-info">
            <label for="quick-avatar-upload" title="Clic para cambiar foto de perfil" style="display:inline-flex;position:relative;cursor:pointer;">
              <img src="${u.avatar_url}" alt="${u.full_name}" class="sidebar-user-avatar" />
              <input type="file" id="quick-avatar-upload" accept="image/*" style="display:none;" />
            </label>
            <div class="sidebar-user-meta">
              <strong title="${u.full_name}">${u.full_name}</strong>
              <span title="${u.role?.name || 'Rol'}">${u.role?.name || 'Administrador'}</span>
            </div>
          </div>

          <div class="sidebar-user-actions">
            <button type="button" class="theme-Mode-switcher-btn" id="sidebar-theme-switcher" title="Cambiar entre Modo Claro y Modo Oscuro">
              ${isDark ? svgIcon('sun', 15) : svgIcon('moon', 15)}
              <span>${isDark ? 'Modo Claro' : 'Modo Oscuro'}</span>
            </button>
            <button type="button" class="logout-btn" id="sidebar-logout-btn" title="Cerrar sesión de forma segura">
              ${svgIcon('logOut', 14)}
              <span>Salir</span>
            </button>
          </div>
        </div>
      </aside>

      <!-- ÁREA DE TRABAJO LIMPIA (SIN CABECERA ARRIBA) -->
      <main class="app-workspace" id="main-workspace-content">
        ${
          state.activeModule === 'mensajes'
            ? renderOmnichannelInboxModuleHtml(
                state.omnichannel,
                s.currency,
                hasModulePermission('mensajes', 'can_create')
              )
            : renderConfigurationModuleHtml()
        }
      </main>

      <!-- NAVBAR INFERIOR MÓVIL TIPO APP (Oculto completamente en bandeja de mensajes por requerimiento) -->
      ${
        state.activeModule !== 'mensajes'
          ? `
      <nav class="mobile-bottom-nav">
        <button type="button" class="mobile-nav-tab ${(state.activeModule as string) === 'mensajes' ? 'active' : ''} js-mobile-nav" data-module="mensajes">
          <div class="mobile-nav-icon-box">
            ${svgIcon('messageSquare', 20)}
            ${totalUnread > 0 ? `<span class="mobile-unread-badge">${totalUnread}</span>` : ''}
          </div>
          <span>Mensajes</span>
        </button>
        <button type="button" class="mobile-nav-tab ${state.activeModule === 'configuracion' ? 'active' : ''} js-mobile-nav" data-module="configuracion">
          <div class="mobile-nav-icon-box">
            ${svgIcon('settings', 20)}
          </div>
          <span>Configuración</span>
        </button>
        <button type="button" class="mobile-nav-tab js-mobile-open-sidebar">
          <div class="mobile-nav-icon-box">
            <img src="${u.avatar_url}" alt="Perfil" class="mobile-nav-avatar" />
          </div>
          <span>Menú</span>
        </button>
      </nav>
      `
          : ''
      }

      <!-- Botón flotante para abrir el menú en pantallas pequeñas -->
      <button type="button" class="mobile-sidebar-trigger" id="mobile-sidebar-trigger" aria-label="Abrir menú de navegación">
        ${svgIcon('menu', 22)}
      </button>
    </div>
  `;

  bindWorkspaceEvents();
  bindGlobalTableCardToggles(app);
}

// ============================================================================
// MÓDULO CONFIGURACIÓN (CON SUS 4 PESTAÑAS INTERNAS INCLUYENDO CONEXIONES)
// ============================================================================
function renderConfigurationModuleHtml(): string {
  const s = state.settings!;
  const canEdit = hasModulePermission('configuracion', 'can_edit');

  return `
    <section class="module-intro">
      <div>
        <div style="display:flex;flex-wrap:wrap;align-items:center;gap:0.5rem;margin-bottom:0.35rem;">
          <span class="badge">
            ${svgIcon('settings', 13)}
            <span>Módulo Configuración</span>
          </span>
          <span style="font-size:0.78rem;color:var(--text-muted);">Moneda Regla Global: <strong>${s.currency} (${CURRENCY_CATALOG[s.currency]?.symbol || s.currency})</strong></span>
        </div>
        <h1>Configuración, Personalización y Conexiones</h1>
        <p>Administre los datos fiscales de la empresa, el motor de diseño global (Fondos Claro/Oscuro, Tablas, Toasts, Modales, PWA), los roles con micro-permisos y las conexiones omnicanal.</p>
      </div>
      ${
        !canEdit
          ? `<span class="badge" style="background:rgba(245,158,11,0.15);color:#f59e0b;border-color:rgba(245,158,11,0.3);">
              ${svgIcon('lock', 13)}
              <span>Modo Solo Lectura según su Rol</span>
            </span>`
          : ''
      }
    </section>

    <!-- Navegación de las 4 Pestañas Internas (Con Iconos Vectoriales SVG) -->
    <div class="tabs-bar" role="tablist" aria-label="Pestañas del módulo Configuración">
      <button type="button" role="tab" aria-selected="${state.activeConfigTab === 'global'}"
        class="tab-btn ${state.activeConfigTab === 'global' ? 'active' : ''} js-switch-config-tab" data-tab="global">
        ${svgIcon('building', 16)}
        <span>1. Configuración Global</span>
      </button>
      <button type="button" role="tab" aria-selected="${state.activeConfigTab === 'personalization'}"
        class="tab-btn ${state.activeConfigTab === 'personalization' ? 'active' : ''} js-switch-config-tab" data-tab="personalization">
        ${svgIcon('palette', 16)}
        <span>2. Personalización y PWA</span>
      </button>
      <button type="button" role="tab" aria-selected="${state.activeConfigTab === 'roles-users'}"
        class="tab-btn ${state.activeConfigTab === 'roles-users' ? 'active' : ''} js-switch-config-tab" data-tab="roles-users">
        ${svgIcon('shield', 16)}
        <span>3. Roles y Usuarios</span>
      </button>
      <button type="button" role="tab" aria-selected="${state.activeConfigTab === 'connections'}"
        class="tab-btn ${state.activeConfigTab === 'connections' ? 'active' : ''} js-switch-config-tab" data-tab="connections">
        ${svgIcon('link', 16)}
        <span>4. Conexiones Omnicanal</span>
      </button>
    </div>

    <!-- Contenido de la Pestaña Activa -->
    <div id="config-tab-panel">
      ${
        state.activeConfigTab === 'global'
          ? renderTabGlobalSettings()
          : state.activeConfigTab === 'personalization'
          ? renderTabPersonalization()
          : state.activeConfigTab === 'roles-users'
          ? renderTabRolesAndUsers()
          : renderTabConnectionsHtml(state.omnichannel.connections, canEdit)
      }
    </div>
  `;
}

// ============================================================================
// PESTAÑA 1: CONFIGURACIÓN GLOBAL (Empresa, RUC, Teléfono, Correo, Moneda Global)
// ============================================================================
function renderTabGlobalSettings(): string {
  const s = state.settings!;
  const canEdit = hasModulePermission('configuracion', 'can_edit');
  const disabledAttr = canEdit ? '' : 'disabled';

  const currencyOptionsHtml = Object.entries(CURRENCY_CATALOG)
    .map(
      ([code, info]) =>
        `<option value="${code}" ${s.currency === code ? 'selected' : ''}>${info.name}</option>`
    )
    .join('');

  return `
    <div class="config-grid-2">
      <form id="form-global-company" class="crm-widget crm-widget-accent-top" style="display:flex;flex-direction:column;gap:1.15rem;">
        <div>
          <h3 style="font-size:1.15rem;">Datos Corporativos y Regla de Moneda Global</h3>
          <p style="font-size:0.84rem;color:var(--text-muted);margin-top:0.2rem;">
            Estos datos encabezan el sistema, manifiesto PWA y todos los módulos presentes y futuros.
          </p>
        </div>

        <div class="config-grid-2">
          <div class="form-group">
            <label class="form-label" for="cfg-commercial-name">Nombre Comercial de la Empresa *</label>
            <input type="text" id="cfg-commercial-name" class="form-control" value="${s.commercial_name}" required ${disabledAttr} />
            <span class="form-hint">Se muestra en el sidebar, login y título PWA.</span>
          </div>

          <div class="form-group">
            <label class="form-label" for="cfg-legal-name">Razón Social *</label>
            <input type="text" id="cfg-legal-name" class="form-control" value="${s.legal_name}" required ${disabledAttr} />
            <span class="form-hint">Denominación legal registrada de la sociedad.</span>
          </div>
        </div>

        <div class="config-grid-2">
          <div class="form-group">
            <label class="form-label" for="cfg-ruc">Número de RUC / Identificación Fiscal *</label>
            <input type="text" id="cfg-ruc" class="form-control" value="${s.ruc}" maxlength="20" required ${disabledAttr} />
            <span class="form-hint">Ej. 11 dígitos para RUC empresarial.</span>
          </div>

          <div class="form-group">
            <label class="form-label" for="cfg-phone">Número de Teléfono *</label>
            <input type="tel" id="cfg-phone" class="form-control" value="${s.phone}" required ${disabledAttr} />
            <span class="form-hint">Teléfono central de la empresa.</span>
          </div>
        </div>

        <div class="config-grid-2">
          <div class="form-group">
            <label class="form-label" for="cfg-email">Correo Electrónico Oficial *</label>
            <input type="email" id="cfg-email" class="form-control" value="${s.email}" required ${disabledAttr} />
            <span class="form-hint">Correo principal corporativo.</span>
          </div>

          <div class="form-group">
            <label class="form-label" for="cfg-currency">Moneda Global del Sistema *</label>
            <select id="cfg-currency" class="form-select" ${disabledAttr}>
              ${currencyOptionsHtml}
            </select>
            <span class="form-hint">Regla global aplicada automáticamente a todo el sistema.</span>
          </div>
        </div>

        <div style="display:flex;justify-content:flex-end;gap:0.75rem;padding-top:0.5rem;border-top:1px solid var(--widget-border);">
          <button type="submit" class="btn btn-primary crm-mobile-btn-full" ${disabledAttr}>
            ${svgIcon('save', 16)}
            <span>Guardar Configuración Global</span>
          </button>
        </div>
      </form>

      <div style="display:flex;flex-direction:column;gap:1.25rem;">
        <div class="crm-widget">
          <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:0.5rem;margin-bottom:1rem;">
            <h3 style="font-size:1.08rem;">Vista Previa de Regla Monetaria Global</h3>
            <span class="badge" id="preview-currency-badge">${s.currency} (${CURRENCY_CATALOG[s.currency]?.symbol})</span>
          </div>
          <p style="font-size:0.84rem;color:var(--text-secondary);margin-bottom:1.1rem;">
            Al elegir la moneda aquí, cualquier importe monetario en la Bandeja de Mensajes y en todo el sistema adopta inmediatamente esta divisa:
          </p>

          <div class="config-grid-3" id="live-currency-preview-cards">
            <div style="padding:1rem;border-radius:0.8rem;background:var(--surface-subtle);border:1px solid var(--widget-border);">
              <span style="font-size:0.75rem;color:var(--text-muted);display:block;">Plan Corporativo</span>
              <strong class="heading-font" style="font-size:1.25rem;color:var(--widget-accent);" data-sample-amount="2490">
                ${formatSystemCurrency(2490)}
              </strong>
            </div>
            <div style="padding:1rem;border-radius:0.8rem;background:var(--surface-subtle);border:1px solid var(--widget-border);">
              <span style="font-size:0.75rem;color:var(--text-muted);display:block;">Meta Operativa</span>
              <strong class="heading-font" style="font-size:1.25rem;color:var(--text-primary);" data-sample-amount="85000">
                ${formatSystemCurrency(85000)}
              </strong>
            </div>
            <div style="padding:1rem;border-radius:0.8rem;background:var(--surface-subtle);border:1px solid var(--widget-border);">
              <span style="font-size:0.75rem;color:var(--text-muted);display:block;">Ticket Base</span>
              <strong class="heading-font" style="font-size:1.25rem;color:#10b981;" data-sample-amount="1420.5">
                ${formatSystemCurrency(1420.5)}
              </strong>
            </div>
          </div>
        </div>

        <div class="crm-widget">
          <h3 style="font-size:1.05rem;margin-bottom:0.75rem;">Ficha Legal Registrada</h3>
          <div class="legal-summary-grid" style="display:grid;grid-template-columns:130px 1fr;row-gap:0.55rem;font-size:0.88rem;">
            <span style="color:var(--text-muted);">Marca Comercial:</span>
            <strong id="summary-commercial">${s.commercial_name}</strong>
            <span style="color:var(--text-muted);">Razón Social:</span>
            <strong id="summary-legal">${s.legal_name}</strong>
            <span style="color:var(--text-muted);">RUC Fiscal:</span>
            <strong id="summary-ruc">${s.ruc}</strong>
            <span style="color:var(--text-muted);">Teléfono:</span>
            <strong id="summary-phone">${s.phone}</strong>
            <span style="color:var(--text-muted);">Correo Oficial:</span>
            <strong id="summary-email" style="word-break:break-all;">${s.email}</strong>
          </div>
        </div>
      </div>
    </div>
  `;
}

// ============================================================================
// PESTAÑA 2: PERSONALIZACIÓN (Fondos Claro/Oscuro, Colores, Toasts, Modales, Fuentes, Tablas, PWA)
// ============================================================================
function renderTabPersonalization(): string {
  const s = state.settings!;
  const canEdit = hasModulePermission('configuracion', 'can_edit');
  const disabledAttr = canEdit ? '' : 'disabled';

  const samplePreviewRows = [
    {
      id: 'REG-2041',
      entity: 'Grupo Gloria S.A.',
      contact: 'Roberto Salazar',
      status: 'Verificado',
      amount: formatSystemCurrency(48500),
      region: 'Lima Metropolitana',
      responsible: 'Valeria Mendoza',
      updatedAt: '23 Oct 2026',
    },
    {
      id: 'REG-2042',
      entity: 'Alicorp Corporativo',
      contact: 'Mariana Torres',
      status: 'En Proceso',
      amount: formatSystemCurrency(31200),
      region: 'Arequipa',
      responsible: 'Diego Ramírez',
      updatedAt: '22 Oct 2026',
    },
    {
      id: 'REG-2043',
      entity: 'Banco de Crédito BCP',
      contact: 'Carlos Villarán',
      status: 'Completado',
      amount: formatSystemCurrency(94000),
      region: 'San Isidro, Lima',
      responsible: 'César Administrador',
      updatedAt: '21 Oct 2026',
    },
  ];

  const previewTableHtml = renderGlobalDataTable({
    ariaLabel: 'Tabla de demostración de reglas globales y cards desglosables',
    collapseThreshold: s.table_card_collapse_threshold || 4,
    forceMobilePreview: state.simulateMobileTableCards,
    columns: [
      { key: 'id', label: 'Código', render: (r) => `<strong>${r.id}</strong>` },
      { key: 'entity', label: 'Entidad Empresarial', render: (r) => r.entity },
      { key: 'amount', label: `Importe (${s.currency})`, render: (r) => `<strong style="color:var(--widget-accent);">${r.amount}</strong>` },
      { key: 'status', label: 'Estado', render: (r) => `<span class="badge">${r.status}</span>` },
      { key: 'contact', label: 'Contacto Principal', render: (r) => r.contact },
      { key: 'region', label: 'Ubicación / Sede', render: (r) => r.region },
      { key: 'responsible', label: 'Responsable Asignado', render: (r) => r.responsible },
      { key: 'updatedAt', label: 'Fecha Registro', render: (r) => r.updatedAt },
    ],
    rows: samplePreviewRows,
  });

  return `
    <form id="form-personalization" style="display:flex;flex-direction:column;gap:1.5rem;">
      <!-- 1. SECCIÓN DEDICADA: FONDO DE MODO CLARO Y FONDO DE MODO OSCURO -->
      <div class="crm-widget crm-widget-accent-top">
        <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:1rem;margin-bottom:1rem;">
          <div>
            <h3 style="font-size:1.1rem;display:flex;align-items:center;gap:0.5rem;">
              ${svgIcon('layout', 18)}
              <span>Fondo del Sistema — Modo Claro y Modo Oscuro</span>
            </h3>
            <p style="font-size:0.82rem;color:var(--text-muted);margin-top:0.15rem;">
              Elija el color de fondo general del lienzo para el <strong>Modo Claro</strong> y para el <strong>Modo Oscuro</strong>. Se aplica como regla general a todas las pantallas del sistema.
            </p>
          </div>
        </div>

        <div class="config-grid-2">
          <!-- Fondo Modo Claro -->
          <div style="padding:1.1rem;border-radius:0.85rem;background:var(--surface-subtle);border:1px solid var(--widget-border);">
            <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:0.5rem;margin-bottom:0.75rem;">
              <strong style="font-size:0.92rem;display:inline-flex;align-items:center;gap:0.45rem;">
                ${svgIcon('sun', 16)}
                <span>Color de Fondo — Modo Claro</span>
              </strong>
              <button type="button" class="btn btn-secondary btn-sm js-force-scheme-preview" data-scheme="light">
                ${svgIcon('sun', 14)}
                <span>Previsualizar Modo Claro</span>
              </button>
            </div>

            <div class="color-picker-row" style="margin-bottom:0.75rem;">
              <input type="color" id="p-page-bg-light" value="${s.page_bg_light}" ${disabledAttr} />
              <input type="text" id="p-page-bg-light-txt" value="${s.page_bg_light}" readonly />
            </div>

            <div style="display:flex;flex-wrap:wrap;gap:0.4rem;">
              ${[
                { label: 'Pizarra Suave', color: '#f8fafc' },
                { label: 'Blanco Puro', color: '#ffffff' },
                { label: 'Gris Perla', color: '#f1f5f9' },
                { label: 'Marfil Cálido', color: '#fafaf9' },
                { label: 'Azul Hielo', color: '#f0f9ff' },
              ]
                .map(
                  (preset) => `
                  <button type="button" class="bg-preset-chip js-bg-preset" data-target="page_bg_light" data-color="${preset.color}" ${disabledAttr}>
                    <span class="bg-preset-swatch" style="background:${preset.color};"></span>
                    <span>${preset.label}</span>
                  </button>
                `
                )
                .join('')}
            </div>
          </div>

          <!-- Fondo Modo Oscuro -->
          <div style="padding:1.1rem;border-radius:0.85rem;background:var(--surface-subtle);border:1px solid var(--widget-border);">
            <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:0.5rem;margin-bottom:0.75rem;">
              <strong style="font-size:0.92rem;display:inline-flex;align-items:center;gap:0.45rem;">
                ${svgIcon('moon', 16)}
                <span>Color de Fondo — Modo Oscuro</span>
              </strong>
              <button type="button" class="btn btn-secondary btn-sm js-force-scheme-preview" data-scheme="dark">
                ${svgIcon('moon', 14)}
                <span>Previsualizar Modo Oscuro</span>
              </button>
            </div>

            <div class="color-picker-row" style="margin-bottom:0.75rem;">
              <input type="color" id="p-page-bg-dark" value="${s.page_bg_dark}" ${disabledAttr} />
              <input type="text" id="p-page-bg-dark-txt" value="${s.page_bg_dark}" readonly />
            </div>

            <div style="display:flex;flex-wrap:wrap;gap:0.4rem;">
              ${[
                { label: 'Azul Noche SaaS', color: '#090d16' },
                { label: 'OLED Profundo', color: '#050507' },
                { label: 'Pizarra Oscuro', color: '#0f172a' },
                { label: 'Grafito Neutro', color: '#121316' },
                { label: 'Obsidiana Violeta', color: '#0d0b18' },
              ]
                .map(
                  (preset) => `
                  <button type="button" class="bg-preset-chip js-bg-preset" data-target="page_bg_dark" data-color="${preset.color}" ${disabledAttr}>
                    <span class="bg-preset-swatch" style="background:${preset.color};"></span>
                    <span>${preset.label}</span>
                  </button>
                `
                )
                .join('')}
            </div>
          </div>
        </div>
      </div>

      <!-- 2. COLORES DE BOTONES Y WIDGETS (MODO CLARO Y MODO OSCURO) -->
      <div class="config-grid-2">
        <div class="crm-widget">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:1rem;">
            <div>
              <h3 style="font-size:1.05rem;display:flex;align-items:center;gap:0.45rem;">
                ${svgIcon('sun', 17)}
                <span>Botones y Widgets — Modo Claro</span>
              </h3>
              <p style="font-size:0.78rem;color:var(--text-muted);">Colores de controles interactivos y tarjetas en Modo Claro.</p>
            </div>
          </div>

          <div class="config-grid-2">
            <div class="form-group">
              <label class="form-label">Color Botón Primario (Claro)</label>
              <div class="color-picker-row">
                <input type="color" id="p-btn-bg-light" value="${s.btn_bg_light}" ${disabledAttr} />
                <input type="text" id="p-btn-bg-light-txt" value="${s.btn_bg_light}" readonly />
              </div>
            </div>
            <div class="form-group">
              <label class="form-label">Texto de Botón (Claro)</label>
              <div class="color-picker-row">
                <input type="color" id="p-btn-text-light" value="${s.btn_text_light}" ${disabledAttr} />
                <input type="text" id="p-btn-text-light-txt" value="${s.btn_text_light}" readonly />
              </div>
            </div>
            <div class="form-group">
              <label class="form-label">Fondo de Widgets / Cards (Claro)</label>
              <div class="color-picker-row">
                <input type="color" id="p-widget-bg-light" value="${s.widget_bg_light}" ${disabledAttr} />
                <input type="text" id="p-widget-bg-light-txt" value="${s.widget_bg_light}" readonly />
              </div>
            </div>
            <div class="form-group">
              <label class="form-label">Borde de Widgets (Claro)</label>
              <div class="color-picker-row">
                <input type="color" id="p-widget-border-light" value="${s.widget_border_light}" ${disabledAttr} />
                <input type="text" id="p-widget-border-light-txt" value="${s.widget_border_light}" readonly />
              </div>
            </div>
            <div class="form-group" style="grid-column: 1 / -1;">
              <label class="form-label">Color de Acento de Widgets e Indicadores (Claro)</label>
              <div class="color-picker-row">
                <input type="color" id="p-widget-accent-light" value="${s.widget_accent_light}" ${disabledAttr} />
                <input type="text" id="p-widget-accent-light-txt" value="${s.widget_accent_light}" readonly />
              </div>
            </div>
          </div>
        </div>

        <div class="crm-widget">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:1rem;">
            <div>
              <h3 style="font-size:1.05rem;display:flex;align-items:center;gap:0.45rem;">
                ${svgIcon('moon', 17)}
                <span>Botones y Widgets — Modo Oscuro</span>
              </h3>
              <p style="font-size:0.78rem;color:var(--text-muted);">Colores de controles interactivos y tarjetas en Modo Oscuro.</p>
            </div>
          </div>

          <div class="config-grid-2">
            <div class="form-group">
              <label class="form-label">Color Botón Primario (Oscuro)</label>
              <div class="color-picker-row">
                <input type="color" id="p-btn-bg-dark" value="${s.btn_bg_dark}" ${disabledAttr} />
                <input type="text" id="p-btn-bg-dark-txt" value="${s.btn_bg_dark}" readonly />
              </div>
            </div>
            <div class="form-group">
              <label class="form-label">Texto de Botón (Oscuro)</label>
              <div class="color-picker-row">
                <input type="color" id="p-btn-text-dark" value="${s.btn_text_dark}" ${disabledAttr} />
                <input type="text" id="p-btn-text-dark-txt" value="${s.btn_text_dark}" readonly />
              </div>
            </div>
            <div class="form-group">
              <label class="form-label">Fondo de Widgets / Cards (Oscuro)</label>
              <div class="color-picker-row">
                <input type="color" id="p-widget-bg-dark" value="${s.widget_bg_dark}" ${disabledAttr} />
                <input type="text" id="p-widget-bg-dark-txt" value="${s.widget_bg_dark}" readonly />
              </div>
            </div>
            <div class="form-group">
              <label class="form-label">Borde de Widgets (Oscuro)</label>
              <div class="color-picker-row">
                <input type="color" id="p-widget-border-dark" value="${s.widget_border_dark}" ${disabledAttr} />
                <input type="text" id="p-widget-border-dark-txt" value="${s.widget_border_dark}" readonly />
              </div>
            </div>
            <div class="form-group" style="grid-column: 1 / -1;">
              <label class="form-label">Color de Acento de Widgets e Indicadores (Oscuro)</label>
              <div class="color-picker-row">
                <input type="color" id="p-widget-accent-dark" value="${s.widget_accent_dark}" ${disabledAttr} />
                <input type="text" id="p-widget-accent-dark-txt" value="${s.widget_accent_dark}" readonly />
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- 3. IDENTIDAD PWA: SUBIR FAVICON Y LOGO DE PWA -->
      <div class="crm-widget">
        <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:1rem;margin-bottom:1rem;">
          <div>
            <h3 style="font-size:1.08rem;display:flex;align-items:center;gap:0.5rem;">
              ${svgIcon('smartphone', 18)}
              <span>Identidad Visual y Archivos PWA (Favicon y Logo Instalable)</span>
            </h3>
            <p style="font-size:0.82rem;color:var(--text-muted);">
              Suba el Favicon del navegador y el Logo oficial de la aplicación PWA. El manifiesto <code>/manifest.webmanifest</code> se actualiza en caliente.
            </p>
          </div>
          <a href="/manifest.webmanifest" target="_blank" class="btn btn-secondary btn-sm">
            ${svgIcon('externalLink', 14)}
            <span>Ver Manifiesto PWA en Vivo</span>
          </a>
        </div>

        <div class="config-grid-2">
          <div class="pwa-file-upload-card" style="display:flex;align-items:center;gap:0.85rem;padding:0.95rem;border-radius:0.85rem;background:var(--surface-subtle);border:1px solid var(--widget-border);">
            <img id="preview-favicon-img" src="${s.favicon_url || '/default-icon.svg'}" alt="Favicon"
              style="width:48px;height:48px;border-radius:10px;object-fit:contain;background:var(--widget-bg);padding:4px;border:1px solid var(--widget-border);flex-shrink:0;" />
            <div style="flex:1;min-width:0;">
              <strong style="display:block;font-size:0.88rem;">Favicon del Sistema</strong>
              <span style="display:block;font-size:0.74rem;color:var(--text-muted);margin-bottom:0.4rem;">SVG, PNG o ICO (64x64px).</span>
              <input type="file" id="upload-favicon-input" accept="image/*" class="form-control" style="padding:0.35rem;font-size:0.78rem;" ${disabledAttr} />
            </div>
          </div>

          <div class="pwa-file-upload-card" style="display:flex;align-items:center;gap:0.85rem;padding:0.95rem;border-radius:0.85rem;background:var(--surface-subtle);border:1px solid var(--widget-border);">
            <img id="preview-pwa-logo-img" src="${s.pwa_logo_url || '/default-icon.svg'}" alt="Logo PWA"
              style="width:56px;height:56px;border-radius:12px;object-fit:cover;background:var(--widget-bg);border:1px solid var(--widget-border);flex-shrink:0;" />
            <div style="flex:1;min-width:0;">
              <strong style="display:block;font-size:0.88rem;">Logo de Aplicación PWA (192px / 512px)</strong>
              <span style="display:block;font-size:0.74rem;color:var(--text-muted);margin-bottom:0.4rem;">Usado al instalar la app en móvil y en Sidebar.</span>
              <input type="file" id="upload-pwa-logo-input" accept="image/*" class="form-control" style="padding:0.35rem;font-size:0.78rem;" ${disabledAttr} />
            </div>
          </div>
        </div>
      </div>

      <!-- 4. TIPOGRAFÍA Y TAMAÑO DE FUENTE GLOBAL -->
      <div class="crm-widget">
        <h3 style="font-size:1.08rem;margin-bottom:0.25rem;display:flex;align-items:center;gap:0.5rem;">
          ${svgIcon('type', 18)}
          <span>Tipografía Oficial y Tamaño de Letra Global</span>
        </h3>
        <p style="font-size:0.82rem;color:var(--text-muted);margin-bottom:1rem;">
          Seleccione la combinación tipográfica (incluyendo <strong>Space Grotesk</strong> e <strong>Inter</strong>) y la escala de tamaño para todo el sistema.
        </p>

        <div class="config-grid-2">
          <div>
            <label class="form-label" style="margin-bottom:0.55rem;">Familia Tipográfica Global</label>
            <div class="option-cards-grid">
              ${[
                { id: 'space-grotesk-inter', title: 'Space Grotesk + Inter', desc: 'Títulos en Space Grotesk y cuerpo en Inter (Recomendado SaaS)' },
                { id: 'space-grotesk', title: 'Space Grotesk Full', desc: 'Personalidad geométrica tecnológica en todo el sistema' },
                { id: 'inter', title: 'Inter UI Completa', desc: 'Máxima neutralidad y densidad para lectura de datos' },
                { id: 'plus-jakarta', title: 'Plus Jakarta Sans', desc: 'Estilo ejecutivo moderno de alta legibilidad' },
              ]
                .map(
                  (f) => `
                  <button type="button" class="option-card js-pick-option ${s.font_family === f.id ? 'selected' : ''}"
                    data-field="font_family" data-value="${f.id}">
                    <strong>${f.title}</strong>
                    <span>${f.desc}</span>
                  </button>
                `
                )
                .join('')}
            </div>
          </div>

          <div>
            <label class="form-label" style="margin-bottom:0.55rem;">Tamaño de Tipografía Global</label>
            <div class="option-cards-grid">
              ${[
                { id: 'compact', title: 'Compacto (13px)', desc: 'Ideal para pantallas pequeñas o alta densidad de tablas' },
                { id: 'normal', title: 'Estándar SaaS (14px)', desc: 'Balance óptimo para laptops y monitores de escritorio' },
                { id: 'comfortable', title: 'Confortable (15px)', desc: 'Lectura descansada con mayor espacio visual' },
                { id: 'large', title: 'Amplio (16px)', desc: 'Máxima accesibilidad y tamaño en controles' },
              ]
                .map(
                  (sc) => `
                  <button type="button" class="option-card js-pick-option ${s.font_scale === sc.id ? 'selected' : ''}"
                    data-field="font_scale" data-value="${sc.id}">
                    <strong>${sc.title}</strong>
                    <span>${sc.desc}</span>
                  </button>
                `
                )
                .join('')}
            </div>
          </div>
        </div>
      </div>

      <!-- 5. ESTILOS Y POSICIÓN DE NOTIFICACIONES (TOASTS) Y MODALES DE CONFIRMACIÓN -->
      <div class="config-grid-2">
        <div class="crm-widget">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:0.85rem;">
            <div>
              <h3 style="font-size:1.05rem;display:flex;align-items:center;gap:0.45rem;">
                ${svgIcon('bell', 17)}
                <span>Notificaciones del Sistema (Toasts)</span>
              </h3>
              <p style="font-size:0.78rem;color:var(--text-muted);">Elija el diseño visual y dónde aparecerán en pantalla.</p>
            </div>
            <button type="button" class="btn btn-primary btn-sm" id="btn-test-toast">
              ${svgIcon('zap', 14)}
              <span>Probar Notificación</span>
            </button>
          </div>

          <label class="form-label" style="margin-bottom:0.45rem;">Estilo Visual de Notificación</label>
          <div class="option-cards-grid" style="margin-bottom:1rem;">
            ${[
              { id: 'glass', title: 'Glassmorphism', desc: 'Translúcido con desenfoque moderno' },
              { id: 'minimal', title: 'Minimal Clean', desc: 'Superficie limpia con borde sutil' },
              { id: 'filled', title: 'Sólido Intenso', desc: 'Fondo con el color primario del botón' },
              { id: 'bordered-accent', title: 'Barra Lateral Acento', desc: 'Franja izquierda destacada' },
              { id: 'pill', title: 'Cápsula (Pill)', desc: 'Bordes completamente redondeados' },
            ]
              .map(
                (st) => `
                <button type="button" class="option-card js-pick-option ${s.toast_style === st.id ? 'selected' : ''}"
                  data-field="toast_style" data-value="${st.id}">
                  <strong>${st.title}</strong>
                  <span>${st.desc}</span>
                </button>
              `
              )
              .join('')}
          </div>

          <label class="form-label" style="margin-bottom:0.45rem;">Ubicación en Escritorio (PC)</label>
          <div class="option-cards-grid" style="margin-bottom:1rem;">
            ${[
              { id: 'top-right', title: 'Superior Derecha', desc: 'Clásico SaaS escritorio (Recomendado)' },
              { id: 'top-left', title: 'Superior Izquierda', desc: 'Sobre el área de navegación' },
              { id: 'top-center', title: 'Superior Central', desc: 'Notificación centrada arriba' },
              { id: 'bottom-right', title: 'Inferior Derecha', desc: 'Discreto en esquina inferior' },
              { id: 'bottom-left', title: 'Inferior Izquierda', desc: 'Esquina inferior izquierda' },
              { id: 'bottom-center', title: 'Inferior Central', desc: 'Estilo snackbar inferior' },
            ]
              .map(
                (pos) => `
                <button type="button" class="option-card js-pick-option ${s.toast_position === pos.id ? 'selected' : ''}"
                  data-field="toast_position" data-value="${pos.id}">
                  <strong>${pos.title}</strong>
                  <span>${pos.desc}</span>
                </button>
              `
              )
              .join('')}
          </div>

          <label class="form-label" style="margin-bottom:0.45rem;">Ubicación en Tablet</label>
          <div class="option-cards-grid" style="margin-bottom:1rem;">
            ${[
              { id: 'top-right', title: 'Superior Derecha', desc: 'Recomendado para iPad / Tablets' },
              { id: 'top-center', title: 'Superior Central', desc: 'Visible centrado en la parte superior' },
              { id: 'top-left', title: 'Superior Izquierda', desc: 'Esquina superior izquierda' },
              { id: 'bottom-right', title: 'Inferior Derecha', desc: 'Discreto al pie de la tablet' },
              { id: 'bottom-center', title: 'Inferior Central', desc: 'Snackbar al pie de tablet' },
              { id: 'bottom-left', title: 'Inferior Izquierda', desc: 'Esquina inferior izquierda' },
            ]
              .map(
                (pos) => `
                <button type="button" class="option-card js-pick-option ${(s.toast_position_tablet || 'top-right') === pos.id ? 'selected' : ''}"
                  data-field="toast_position_tablet" data-value="${pos.id}">
                  <strong>${pos.title}</strong>
                  <span>${pos.desc}</span>
                </button>
              `
              )
              .join('')}
          </div>

          <label class="form-label" style="margin-bottom:0.45rem;">Ubicación en Móvil (Smartphones)</label>
          <div class="option-cards-grid">
            ${[
              { id: 'top-center', title: 'Superior Central', desc: 'Recomendado móvil (Banner tipo notificación push)' },
              { id: 'bottom-center', title: 'Inferior Central', desc: 'Snackbar inferior estilo WhatsApp' },
              { id: 'top-right', title: 'Superior Derecha', desc: 'Esquina superior derecha móvil' },
              { id: 'top-left', title: 'Superior Izquierda', desc: 'Esquina superior izquierda móvil' },
              { id: 'bottom-right', title: 'Inferior Derecha', desc: 'Flotante inferior derecho' },
              { id: 'bottom-left', title: 'Inferior Izquierda', desc: 'Flotante inferior izquierdo' },
            ]
              .map(
                (pos) => `
                <button type="button" class="option-card js-pick-option ${(s.toast_position_mobile || 'top-center') === pos.id ? 'selected' : ''}"
                  data-field="toast_position_mobile" data-value="${pos.id}">
                  <strong>${pos.title}</strong>
                  <span>${pos.desc}</span>
                </button>
              `
              )
              .join('')}
          </div>
        </div>

        <div class="crm-widget">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:0.85rem;">
            <div>
              <h3 style="font-size:1.05rem;display:flex;align-items:center;gap:0.45rem;">
                ${svgIcon('sliders', 17)}
                <span>Modales de Confirmación</span>
              </h3>
              <p style="font-size:0.78rem;color:var(--text-muted);">Personalice el estilo y dónde emergen los diálogos de confirmación.</p>
            </div>
            <button type="button" class="btn btn-primary btn-sm" id="btn-test-confirm-modal">
              ${svgIcon('checkCircle', 14)}
              <span>Probar Modal</span>
            </button>
          </div>

          <label class="form-label" style="margin-bottom:0.45rem;">Estilo Visual del Modal</label>
          <div class="option-cards-grid" style="margin-bottom:1rem;">
            ${[
              { id: 'modern-clean', title: 'Modern Clean', desc: 'Bordes suaves y sombra ejecutiva' },
              { id: 'glassmorphism', title: 'Glass Translúcido', desc: 'Efecto cristal esmerilado' },
              { id: 'corporate-bordered', title: 'Corporativo Superior', desc: 'Borde superior con color de acento' },
              { id: 'elevated-bold', title: 'Elevado Degradado', desc: 'Superficie con degradado de marca' },
            ]
              .map(
                (ms) => `
                <button type="button" class="option-card js-pick-option ${s.modal_style === ms.id ? 'selected' : ''}"
                  data-field="modal_style" data-value="${ms.id}">
                  <strong>${ms.title}</strong>
                  <span>${ms.desc}</span>
                </button>
              `
              )
              .join('')}
          </div>

          <label class="form-label" style="margin-bottom:0.45rem;">Ubicación del Modal en Pantalla</label>
          <div class="option-cards-grid">
            ${[
              { id: 'center', title: 'Centro Exacto', desc: 'Posición modal estándar' },
              { id: 'top-center', title: 'Superior Central', desc: 'Estilo Spotlight ejecutivo' },
              { id: 'bottom-sheet', title: 'Inferior Central', desc: 'Accesible en pantallas táctiles' },
              { id: 'top-right', title: 'Superior Derecha', desc: 'Panel de confirmación flotante' },
              { id: 'bottom-right', title: 'Inferior Derecha', desc: 'Confirmación rápida en esquina' },
            ]
              .map(
                (mp) => `
                <button type="button" class="option-card js-pick-option ${s.modal_position === mp.id ? 'selected' : ''}"
                  data-field="modal_position" data-value="${mp.id}">
                  <strong>${mp.title}</strong>
                  <span>${mp.desc}</span>
                </button>
              `
              )
              .join('')}
          </div>
        </div>
      </div>

      <!-- 6. MODELO GLOBAL DE TABLAS Y CARDS RESPONSIVAS DESGLOSABLES -->
      <div class="crm-widget">
        <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:1rem;margin-bottom:1rem;">
          <div>
            <h3 style="font-size:1.08rem;display:flex;align-items:center;gap:0.5rem;">
              ${svgIcon('table', 18)}
              <span>Modelo Global de Tablas y Regla Responsiva de Cards Desglosables</span>
            </h3>
            <p style="font-size:0.82rem;color:var(--text-muted);">
              Elija el diseño de tablas para todo el sistema. En pantallas pequeñas (o al activar el simulador), las filas se convierten en <strong>Cards Modernas</strong> y si tienen muchos elementos se vuelven <strong>desglosables</strong>.
            </p>
          </div>
          <div style="display:flex;align-items:center;gap:0.6rem;">
            <button type="button" class="btn ${state.simulateMobileTableCards ? 'btn-primary' : 'btn-secondary'} btn-sm" id="btn-toggle-mobile-table-sim">
              ${svgIcon('smartphone', 15)}
              <span>${state.simulateMobileTableCards ? 'Viendo como Cards Móviles Desglosables (Clic para vista Escritorio)' : 'Simular Vista Móvil (Cards Desglosables)'}</span>
            </button>
          </div>
        </div>

        <div class="option-cards-grid" style="margin-bottom:1.25rem;">
          ${[
            { id: 'modern-minimal', title: 'Modern Minimal', desc: 'Líneas limpias y resaltado sutil al pasar el cursor' },
            { id: 'striped-corporate', title: 'Striped Corporate', desc: 'Filas alternadas para lectura rápida de registros' },
            { id: 'bordered-grid', title: 'Bordered Grid', desc: 'Cuadrícula estructurada tipo hoja financiera' },
            { id: 'floating-rows', title: 'Floating Rows', desc: 'Filas separadas como tarjetas horizontales flotantes' },
          ]
            .map(
              (tm) => `
              <button type="button" class="option-card js-pick-option ${s.table_model === tm.id ? 'selected' : ''}"
                data-field="table_model" data-value="${tm.id}">
                <strong>${tm.title}</strong>
                <span>${tm.desc}</span>
              </button>
            `
            )
            .join('')}
        </div>

        <div class="responsive-cards-toolbar" style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:1rem;padding:0.9rem 1rem;border-radius:0.75rem;background:var(--surface-subtle);margin-bottom:1.25rem;">
          <label style="display:flex;align-items:center;gap:0.65rem;font-size:0.88rem;font-weight:600;cursor:pointer;">
            <input type="checkbox" id="p-table-responsive-cards" switch ${s.table_responsive_cards ? 'checked' : ''} ${disabledAttr} />
            <span>Convertir tablas automáticamente en Cards Modernas Desglosables en pantallas pequeñas (Regla General)</span>
          </label>
          <div style="display:flex;align-items:center;gap:0.5rem;">
            <label for="p-collapse-threshold" style="font-size:0.82rem;color:var(--text-secondary);">Campos visibles antes de desglosar:</label>
            <select id="p-collapse-threshold" class="form-select" style="width:auto;padding:0.35rem 0.65rem;" ${disabledAttr}>
              <option value="3" ${s.table_card_collapse_threshold === 3 ? 'selected' : ''}>3 campos principales</option>
              <option value="4" ${s.table_card_collapse_threshold === 4 ? 'selected' : ''}>4 campos principales</option>
              <option value="5" ${s.table_card_collapse_threshold === 5 ? 'selected' : ''}>5 campos principales</option>
            </select>
          </div>
        </div>

        ${previewTableHtml}
      </div>

      <div style="display:flex;justify-content:flex-end;gap:0.75rem;">
        <button type="submit" class="btn btn-primary crm-mobile-btn-full" ${disabledAttr}>
          ${svgIcon('save', 16)}
          <span>Guardar y Aplicar Reglas de Personalización a Todo el Sistema</span>
        </button>
      </div>
    </form>
  `;
}

// ============================================================================
// PESTAÑA 3: ROLES CON MICRO-PERMISOS Y GESTIÓN DE USUARIOS
// ============================================================================
function renderTabRolesAndUsers(): string {
  const canCreate = hasModulePermission('configuracion', 'can_create');
  const canEdit = hasModulePermission('configuracion', 'can_edit');
  const canDelete = hasModulePermission('configuracion', 'can_delete');

  const rolesCardsHtml = state.roles
    .map((role) => {
      const modulesPermsHtml = role.permissions
        .map(
          (p) => `
          <div style="display:flex;align-items:center;justify-content:space-between;gap:0.5rem;padding:0.55rem 0;border-bottom:1px dashed var(--widget-border);">
            <div>
              <strong style="font-size:0.84rem;display:block;">${p.module_name}</strong>
              <span style="font-size:0.72rem;color:var(--text-muted);">${p.category}</span>
            </div>
            <div style="display:flex;flex-wrap:wrap;gap:0.3rem;justify-content:flex-end;">
              <span class="micro-perm-pill ${p.can_view ? 'on' : 'off'}" title="Permiso para Ver">
                ${svgIcon('eye', 12)} <span>Ver</span>
              </span>
              <span class="micro-perm-pill ${p.can_create ? 'on' : 'off'}" title="Permiso para Crear">
                ${svgIcon('plus', 12)} <span>Crear</span>
              </span>
              <span class="micro-perm-pill ${p.can_edit ? 'on' : 'off'}" title="Permiso para Editar">
                ${svgIcon('edit', 12)} <span>Editar</span>
              </span>
              <span class="micro-perm-pill ${p.can_delete ? 'on' : 'off'}" title="Permiso para Eliminar">
                ${svgIcon('trash', 12)} <span>Eliminar</span>
              </span>
            </div>
          </div>
        `
        )
        .join('');

      return `
        <div class="crm-widget" style="border-top:4px solid ${role.badge_color};display:flex;flex-direction:column;justify-content:space-between;gap:1rem;">
          <div>
            <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:0.5rem;margin-bottom:0.5rem;">
              <div>
                <h4 style="font-size:1.05rem;display:flex;align-items:center;gap:0.5rem;">
                  <span style="width:10px;height:10px;border-radius:50%;background:${role.badge_color};display:inline-block;"></span>
                  <span>${role.name}</span>
                </h4>
                <p style="font-size:0.78rem;color:var(--text-muted);margin-top:0.2rem;">${role.description || 'Sin descripción'}</p>
              </div>
              <span class="badge">${role.user_count || 0} usuarios</span>
            </div>

            <div style="margin-top:0.75rem;">
              <span style="font-size:0.72rem;font-weight:700;text-transform:uppercase;color:var(--text-muted);letter-spacing:0.05em;">
                Módulos con Micro-Permisos en este Rol
              </span>
              <div style="margin-top:0.35rem;">
                ${modulesPermsHtml}
              </div>
            </div>
          </div>

          <div style="display:flex;justify-content:flex-end;gap:0.5rem;padding-top:0.5rem;">
            ${
              canEdit
                ? `<button type="button" class="btn btn-secondary btn-sm js-edit-role" data-role-id="${role.id}">
                    ${svgIcon('edit', 14)}
                    <span>Editar Micro-Permisos</span>
                  </button>`
                : ''
            }
            ${
              canDelete && !role.is_system
                ? `<button type="button" class="btn btn-danger btn-sm js-delete-role" data-role-id="${role.id}" data-role-name="${role.name}">
                    ${svgIcon('trash', 14)}
                    <span>Eliminar</span>
                  </button>`
                : ''
            }
          </div>
        </div>
      `;
    })
    .join('');

  const usersTableHtml = renderGlobalDataTable<UserItem>({
    ariaLabel: 'Directorio de Usuarios del Sistema y Roles Asignados',
    forceMobilePreview: state.simulateMobileTableCards,
    columns: [
      {
        key: 'full_name',
        label: 'Usuario',
        render: (u) => `
          <div style="display:flex;align-items:center;gap:0.65rem;">
            <img src="${u.avatar_url}" alt="${u.full_name}" style="width:34px;height:34px;border-radius:50%;object-fit:cover;border:1.5px solid var(--widget-accent);" />
            <div style="text-align:left;">
              <strong style="display:block;font-size:0.88rem;">${u.full_name}</strong>
              <span style="font-size:0.75rem;color:var(--text-muted);">${u.email}</span>
            </div>
          </div>
        `,
      },
      {
        key: 'role_name',
        label: 'Rol Asignado',
        render: (u) => `
          <span class="badge" style="border-color:${u.role_color || 'var(--widget-accent)'};color:${u.role_color || 'var(--widget-accent)'};background:color-mix(in srgb, ${u.role_color || 'var(--widget-accent)'} 12%, transparent);">
            ${svgIcon('shield', 12)}
            <span>${u.role_name || 'Sin Rol'}</span>
          </span>
        `,
      },
      {
        key: 'tags_json',
        label: 'Etiquetas del Usuario',
        render: (u) => {
          const uTags = parseTagsJson(u.tags_json);
          if (uTags.length === 0) {
            return `<span style="font-size:0.74rem;color:var(--text-muted);">Sin etiquetas</span>`;
          }
          return `<div style="display:flex;flex-wrap:wrap;gap:0.28rem;">${uTags
            .map((t) => renderMinimalTagPill(t, state.omnichannel.tags))
            .join('')}</div>`;
        },
      },
      {
        key: 'status',
        label: 'Estado',
        render: (u) =>
          u.status === 'active'
            ? `<span class="micro-perm-pill on"><span class="status-dot"></span><span>Activo</span></span>`
            : `<span class="micro-perm-pill off"><span class="status-dot"></span><span>Inactivo</span></span>`,
      },
      {
        key: 'monthly_quota',
        label: `Asignación (${state.settings?.currency})`,
        render: (u) => `<strong class="heading-font">${formatSystemCurrency(u.monthly_quota)}</strong>`,
      },
      {
        key: 'department',
        label: 'Departamento / Cargo',
        render: (u) => `${u.department} • <span style="color:var(--text-muted);">${u.job_title}</span>`,
      },
      {
        key: 'phone',
        label: 'Teléfono',
        render: (u) => u.phone || '—',
      },
      {
        key: 'permisos_config',
        label: 'Módulos Habilitados',
        render: (u) => {
          const r = state.roles.find((role) => role.id === u.role_id);
          const activeMods = r?.permissions.filter((perm) => perm.can_view).map((p) => p.module_name) || [];
          return `<span>${activeMods.join(', ') || 'Ninguno'}</span>`;
        },
      },
      {
        key: 'actions',
        label: 'Acciones',
        isActions: true,
        render: (u) => `
          <div style="display:flex;gap:0.4rem;justify-content:flex-end;">
            ${
              canEdit
                ? `<button type="button" class="btn btn-secondary btn-sm js-edit-user" data-user-id="${u.id}">
                    ${svgIcon('edit', 14)}
                    <span>Editar</span>
                  </button>`
                : ''
            }
            ${
              canDelete && u.id !== state.user?.id
                ? `<button type="button" class="btn btn-danger btn-sm js-delete-user" data-user-id="${u.id}" data-user-name="${u.full_name}" aria-label="Eliminar usuario ${u.full_name}">
                    ${svgIcon('trash', 14)}
                  </button>`
                : ''
            }
          </div>
        `,
      },
    ],
    rows: state.users,
  });

  return `
    <div style="display:flex;flex-direction:column;gap:2rem;">
      <div>
        <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:1rem;margin-bottom:1.1rem;">
          <div>
            <h3 style="font-size:1.2rem;display:flex;align-items:center;gap:0.5rem;">
              ${svgIcon('shield', 20)}
              <span>Roles y Matriz de Micro-Permisos por Módulo</span>
            </h3>
            <p style="font-size:0.84rem;color:var(--text-muted);">
              Defina para cada rol los micro-permisos granulares de <strong>Ver</strong>, <strong>Crear</strong>, <strong>Editar</strong> o <strong>Eliminar</strong>.
            </p>
          </div>
          ${
            canCreate
              ? `<button type="button" class="btn btn-primary crm-mobile-btn-full" id="btn-new-role">
                  ${svgIcon('plus', 16)}
                  <span>Crear Nuevo Rol con Micro-Permisos</span>
                </button>`
              : ''
          }
        </div>

        <div class="role-card-grid">
          ${rolesCardsHtml}
        </div>
      </div>

      <div class="crm-widget">
        <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:1rem;margin-bottom:1.15rem;">
          <div>
            <h3 style="font-size:1.18rem;display:flex;align-items:center;gap:0.5rem;">
              ${svgIcon('users', 20)}
              <span>Usuarios del Sistema y Asignación de Roles</span>
            </h3>
            <p style="font-size:0.82rem;color:var(--text-muted);">
              Esta tabla utiliza el modelo global <code>${state.settings?.table_model}</code> y se transforma automáticamente en Cards Desglosables en pantallas pequeñas.
            </p>
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:0.6rem;">
            <button type="button" class="btn btn-secondary btn-sm" id="btn-manage-users-tags">
              ${svgIcon('tag', 14)}
              <span>Gestionar Etiquetas</span>
            </button>
            <button type="button" class="btn btn-secondary btn-sm" id="btn-users-mobile-sim">
              ${svgIcon('smartphone', 14)}
              <span>${state.simulateMobileTableCards ? 'Ver como Tabla Escritorio' : 'Probar Vista Cards Desglosables'}</span>
            </button>
            ${
              canCreate
                ? `<button type="button" class="btn btn-primary btn-sm" id="btn-new-user">
                    ${svgIcon('plus', 14)}
                    <span>Agregar Usuario</span>
                  </button>`
                : ''
            }
          </div>
        </div>

        ${usersTableHtml}
      </div>
    </div>
  `;
}

// ============================================================================
// MODALES DE FORMULARIO PARA CREAR/EDITAR ROLES Y USUARIOS
// ============================================================================
function openRoleFormModal(existingRole?: RoleItem): void {
  const dialog = document.getElementById('global-form-dialog') as HTMLDialogElement | null;
  if (!dialog) return;

  const isEdit = Boolean(existingRole);
  const permsByModule = state.modulesCatalog.map((m) => {
    const found = existingRole?.permissions.find((p) => p.module_key === m.module_key);
    return {
      module_key: m.module_key,
      module_name: m.name,
      category: m.category,
      can_view: found ? found.can_view : true,
      can_create: found ? found.can_create : false,
      can_edit: found ? found.can_edit : false,
      can_delete: found ? found.can_delete : false,
    };
  });

  dialog.innerHTML = `
    <form id="role-modal-form" class="crm-form-modal-surface">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:1.1rem;">
        <div>
          <h3 id="form-dialog-title" style="font-size:1.2rem;">
            ${isEdit ? `Editar Rol: ${existingRole!.name}` : 'Crear Nuevo Rol con Micro-Permisos'}
          </h3>
          <p style="font-size:0.82rem;color:var(--text-muted);">Configure los permisos granulares (Ver, Crear, Editar, Eliminar) por módulo.</p>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" id="close-role-modal" aria-label="Cerrar modal">
          ${svgIcon('close', 16)}
        </button>
      </div>

      <div class="config-grid-2" style="margin-bottom:1rem;">
        <div class="form-group">
          <label class="form-label" for="role-name">Nombre del Rol *</label>
          <input type="text" id="role-name" class="form-control" value="${existingRole?.name || ''}" placeholder="Ej. Supervisor Omnicanal" required />
        </div>
        <div class="form-group">
          <label class="form-label" for="role-color">Color Distintivo</label>
          <div class="color-picker-row">
            <input type="color" id="role-color" value="${existingRole?.badge_color || '#4f46e5'}" />
            <input type="text" id="role-color-txt" value="${existingRole?.badge_color || '#4f46e5'}" readonly />
          </div>
        </div>
      </div>

      <div class="form-group" style="margin-bottom:1.25rem;">
        <label class="form-label" for="role-desc">Descripción de Responsabilidades</label>
        <input type="text" id="role-desc" class="form-control" value="${existingRole?.description || ''}" placeholder="Alcance operativo de este rol en el sistema..." />
      </div>

      <div style="margin-bottom:1.35rem;">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:0.5rem;">
          <label class="form-label">Matriz de Micro-Permisos por Módulo</label>
          <div style="display:flex;gap:0.4rem;">
            <button type="button" class="btn btn-secondary btn-sm" id="role-grant-all">Marcar Todo</button>
            <button type="button" class="btn btn-secondary btn-sm" id="role-view-only">Solo Ver</button>
          </div>
        </div>

        <div style="border:1px solid var(--widget-border);border-radius:0.75rem;overflow:hidden;">
          <table class="crm-global-table">
            <thead>
              <tr>
                <th>Módulo del Sistema</th>
                <th style="text-align:center;">Ver</th>
                <th style="text-align:center;">Crear</th>
                <th style="text-align:center;">Editar</th>
                <th style="text-align:center;">Eliminar</th>
              </tr>
            </thead>
            <tbody>
              ${permsByModule
                .map(
                  (p) => `
                  <tr data-perm-module="${p.module_key}">
                    <td>
                      <strong style="font-size:0.86rem;display:block;">${p.module_name}</strong>
                      <span style="font-size:0.72rem;color:var(--text-muted);">${p.category}</span>
                    </td>
                    <td style="text-align:center;">
                      <input type="checkbox" class="perm-check" data-action="can_view" ${p.can_view ? 'checked' : ''} />
                    </td>
                    <td style="text-align:center;">
                      <input type="checkbox" class="perm-check" data-action="can_create" ${p.can_create ? 'checked' : ''} />
                    </td>
                    <td style="text-align:center;">
                      <input type="checkbox" class="perm-check" data-action="can_edit" ${p.can_edit ? 'checked' : ''} />
                    </td>
                    <td style="text-align:center;">
                      <input type="checkbox" class="perm-check" data-action="can_delete" ${p.can_delete ? 'checked' : ''} />
                    </td>
                  </tr>
                `
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </div>

      <div style="display:flex;justify-content:flex-end;gap:0.65rem;">
        <button type="button" class="btn btn-secondary" id="cancel-role-modal">Cancelar</button>
        <button type="submit" class="btn btn-primary">
          ${svgIcon('save', 15)}
          <span>${isEdit ? 'Guardar Cambios del Rol' : 'Crear Rol'}</span>
        </button>
      </div>
    </form>
  `;

  const colorInput = dialog.querySelector('#role-color') as HTMLInputElement;
  const colorTxt = dialog.querySelector('#role-color-txt') as HTMLInputElement;
  colorInput?.addEventListener('input', () => {
    if (colorTxt) colorTxt.value = colorInput.value;
  });

  dialog.querySelector('#role-grant-all')?.addEventListener('click', () => {
    dialog.querySelectorAll<HTMLInputElement>('.perm-check').forEach((c) => (c.checked = true));
  });

  dialog.querySelector('#role-view-only')?.addEventListener('click', () => {
    dialog.querySelectorAll<HTMLInputElement>('.perm-check').forEach((c) => {
      c.checked = c.getAttribute('data-action') === 'can_view';
    });
  });

  const close = () => dialog.close();
  dialog.querySelector('#close-role-modal')?.addEventListener('click', close);
  dialog.querySelector('#cancel-role-modal')?.addEventListener('click', close);

  dialog.querySelector('#role-modal-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = (dialog.querySelector('#role-name') as HTMLInputElement).value.trim();
    const description = (dialog.querySelector('#role-desc') as HTMLInputElement).value.trim();
    const badge_color = colorInput.value;

    const permissions: Partial<ModulePermission>[] = [];
    dialog.querySelectorAll<HTMLTableRowElement>('tr[data-perm-module]').forEach((tr) => {
      const module_key = tr.getAttribute('data-perm-module')!;
      const can_view = (tr.querySelector('[data-action="can_view"]') as HTMLInputElement).checked;
      const can_create = (tr.querySelector('[data-action="can_create"]') as HTMLInputElement).checked;
      const can_edit = (tr.querySelector('[data-action="can_edit"]') as HTMLInputElement).checked;
      const can_delete = (tr.querySelector('[data-action="can_delete"]') as HTMLInputElement).checked;
      permissions.push({ module_key, can_view, can_create, can_edit, can_delete });
    });

    try {
      if (isEdit) {
        await apiFetch(`/api/roles/${existingRole!.id}`, {
          method: 'PUT',
          body: JSON.stringify({ name, description, badge_color, permissions }),
        });
        showSystemToast('Rol actualizado', `Se actualizaron los micro-permisos de "${name}".`, 'success');
      } else {
        await apiFetch('/api/roles', {
          method: 'POST',
          body: JSON.stringify({ name, description, badge_color, permissions }),
        });
        showSystemToast('Rol creado', `El rol "${name}" fue registrado con éxito.`, 'success');
      }
      close();
      await loadRbacData();
      renderMainWorkspace();
    } catch (err) {
      showSystemToast('Error al guardar rol', (err as Error).message, 'danger');
    }
  });

  dialog.showModal();
}

function openUserFormModal(existingUser?: UserItem): void {
  const dialog = document.getElementById('global-form-dialog') as HTMLDialogElement | null;
  if (!dialog) return;

  const isEdit = Boolean(existingUser);
  let uploadedAvatarUrl = existingUser?.avatar_url || '';
  let selectedUserTags = parseTagsJson(existingUser?.tags_json);

  const rolesOptionsHtml = state.roles
    .map(
      (r) =>
        `<option value="${r.id}" ${existingUser?.role_id === r.id ? 'selected' : ''}>${r.name}</option>`
    )
    .join('');

  const renderUserTagsPicker = () =>
    state.omnichannel.tags
      .map((t) => {
        const isActive = selectedUserTags.some((ut) => ut.toLowerCase() === t.name.toLowerCase());
        return renderMinimalTagPill(
          t.name,
          state.omnichannel.tags,
          `interactive ${isActive ? 'active-filter' : ''} js-toggle-user-modal-tag`,
          `data-tag="${t.name}"`
        );
      })
      .join('');

  dialog.innerHTML = `
    <form id="user-modal-form" class="crm-form-modal-surface">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:1.1rem;">
        <div>
          <h3 id="form-dialog-title" style="font-size:1.2rem;">
            ${isEdit ? `Editar Usuario: ${existingUser!.full_name}` : 'Agregar Nuevo Usuario al Sistema'}
          </h3>
          <p style="font-size:0.82rem;color:var(--text-muted);">Asigne rol, etiquetas minimalistas, credenciales y asignación en ${state.settings?.currency}.</p>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" id="close-user-modal" aria-label="Cerrar modal">
          ${svgIcon('close', 16)}
        </button>
      </div>

      <div class="config-grid-2" style="margin-bottom:1rem;">
        <div class="form-group">
          <label class="form-label" for="u-full-name">Nombre Completo *</label>
          <input type="text" id="u-full-name" class="form-control" value="${existingUser?.full_name || ''}" placeholder="Ej. Andrea Vargas" required />
        </div>
        <div class="form-group">
          <label class="form-label" for="u-email">Correo Electrónico (Login) *</label>
          <input type="email" id="u-email" class="form-control" value="${existingUser?.email || ''}" placeholder="andrea@nexuscrm.pe" required />
        </div>
      </div>

      <div class="config-grid-2" style="margin-bottom:1rem;">
        <div class="form-group">
          <label class="form-label" for="u-role">Rol y Micro-Permisos *</label>
          <select id="u-role" class="form-select" required>
            ${rolesOptionsHtml}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label" for="u-password">
            ${isEdit ? 'Nueva Contraseña (Opcional)' : 'Contraseña Inicial *'}
          </label>
          <input type="password" id="u-password" class="form-control" placeholder="${
            isEdit ? 'Dejar en blanco para mantener actual' : 'Mínimo 6 caracteres'
          }" ${isEdit ? '' : 'value="Nexus2026!" required'} />
        </div>
      </div>

      <div class="config-grid-3" style="margin-bottom:1rem;">
        <div class="form-group">
          <label class="form-label" for="u-phone">Teléfono</label>
          <input type="tel" id="u-phone" class="form-control" value="${existingUser?.phone || '+51 900 000 000'}" />
        </div>
        <div class="form-group">
          <label class="form-label" for="u-department">Departamento</label>
          <input type="text" id="u-department" class="form-control" value="${existingUser?.department || 'Operaciones SaaS'}" />
        </div>
        <div class="form-group">
          <label class="form-label" for="u-job-title">Cargo</label>
          <input type="text" id="u-job-title" class="form-control" value="${existingUser?.job_title || 'Especialista'}" />
        </div>
      </div>

      <div class="config-grid-3" style="margin-bottom:1rem;">
        <div class="form-group">
          <label class="form-label" for="u-quota">Asignación Mensual (${state.settings?.currency})</label>
          <input type="number" step="0.01" id="u-quota" class="form-control" value="${existingUser?.monthly_quota ?? 20000}" />
        </div>
        <div class="form-group">
          <label class="form-label" for="u-status">Estado de Cuenta</label>
          <select id="u-status" class="form-select">
            <option value="active" ${existingUser?.status !== 'inactive' ? 'selected' : ''}>Activo</option>
            <option value="inactive" ${existingUser?.status === 'inactive' ? 'selected' : ''}>Inactivo</option>
          </select>
        </div>
        <div class="form-group">
          <label class="form-label" for="u-avatar-file">Foto de Perfil (Opcional)</label>
          <input type="file" id="u-avatar-file" accept="image/*" class="form-control" style="padding:0.4rem;font-size:0.8rem;" />
        </div>
      </div>

      <div class="form-group" style="margin-bottom:1.25rem;">
        <label class="form-label">Etiquetas Asignadas al Usuario (Toque para activar/desactivar)</label>
        <div id="u-modal-tags-box" style="display:flex;flex-wrap:wrap;gap:0.4rem;padding:0.65rem;border-radius:0.65rem;background:var(--surface-subtle);border:1px solid var(--widget-border);">
          ${renderUserTagsPicker()}
        </div>
      </div>

      <div style="display:flex;justify-content:flex-end;gap:0.65rem;">
        <button type="button" class="btn btn-secondary" id="cancel-user-modal">Cancelar</button>
        <button type="submit" class="btn btn-primary">
          ${svgIcon('save', 15)}
          <span>${isEdit ? 'Actualizar Usuario' : 'Registrar Usuario'}</span>
        </button>
      </div>
    </form>
  `;

  const bindTagPillsInModal = () => {
    dialog.querySelectorAll('.js-toggle-user-modal-tag').forEach((pill) => {
      pill.addEventListener('click', () => {
        const tag = pill.getAttribute('data-tag') || '';
        const exists = selectedUserTags.some((t) => t.toLowerCase() === tag.toLowerCase());
        selectedUserTags = exists
          ? selectedUserTags.filter((t) => t.toLowerCase() !== tag.toLowerCase())
          : [...selectedUserTags, tag];
        const box = dialog.querySelector('#u-modal-tags-box');
        if (box) {
          box.innerHTML = renderUserTagsPicker();
          bindTagPillsInModal();
        }
      });
    });
  };
  bindTagPillsInModal();

  const avatarInput = dialog.querySelector('#u-avatar-file') as HTMLInputElement | null;
  avatarInput?.addEventListener('change', async () => {
    const file = avatarInput.files?.[0];
    if (file) {
      uploadedAvatarUrl = await readFileAsDataUrl(file);
      showSystemToast('Foto cargada', 'La foto de perfil se aplicará al guardar.', 'info');
    }
  });

  const close = () => dialog.close();
  dialog.querySelector('#close-user-modal')?.addEventListener('click', close);
  dialog.querySelector('#cancel-user-modal')?.addEventListener('click', close);

  dialog.querySelector('#user-modal-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = {
      full_name: (dialog.querySelector('#u-full-name') as HTMLInputElement).value.trim(),
      email: (dialog.querySelector('#u-email') as HTMLInputElement).value.trim(),
      role_id: Number((dialog.querySelector('#u-role') as HTMLSelectElement).value),
      password: (dialog.querySelector('#u-password') as HTMLInputElement).value,
      phone: (dialog.querySelector('#u-phone') as HTMLInputElement).value.trim(),
      department: (dialog.querySelector('#u-department') as HTMLInputElement).value.trim(),
      job_title: (dialog.querySelector('#u-job-title') as HTMLInputElement).value.trim(),
      monthly_quota: Number((dialog.querySelector('#u-quota') as HTMLInputElement).value || 0),
      status: (dialog.querySelector('#u-status') as HTMLSelectElement).value,
      avatar_url: uploadedAvatarUrl || undefined,
      tags_json: JSON.stringify(selectedUserTags),
    };

    try {
      if (isEdit) {
        await apiFetch(`/api/users/${existingUser!.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        showSystemToast('Usuario actualizado', `Datos y etiquetas de ${payload.full_name} guardados.`, 'success');
      } else {
        await apiFetch('/api/users', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        showSystemToast('Usuario agregado', `${payload.full_name} ya puede iniciar sesión.`, 'success');
      }
      close();
      await Promise.all([loadRbacData(), loadInboxAndConnections()]);
      renderMainWorkspace();
    } catch (err) {
      showSystemToast('Error al guardar usuario', (err as Error).message, 'danger');
    }
  });

  dialog.showModal();
}

// ============================================================================
// ENLACE DE EVENTOS INTERACTIVOS DEL WORKSPACE
// ============================================================================
function bindWorkspaceEvents(): void {
  const s = state.settings!;

  // Mobile drawer controls
  const toggleMobileSidebar = () => {
    state.mobileSidebarOpen = !state.mobileSidebarOpen;
    renderMainWorkspace();
  };
  document.getElementById('mobile-header-menu-btn')?.addEventListener('click', toggleMobileSidebar);
  document.querySelectorAll('.js-mobile-open-sidebar').forEach((b) => b.addEventListener('click', toggleMobileSidebar));

  document.getElementById('mobile-header-theme-btn')?.addEventListener('click', () => {
    const next = toggleColorScheme();
    showSystemToast(
      `Modo ${next === 'dark' ? 'Oscuro' : 'Claro'} activado`,
      'Tema adaptado para la interfaz móvil y de escritorio.',
      'info'
    );
    renderMainWorkspace();
  });

  document.getElementById('mobile-header-sync-btn')?.addEventListener('click', () => {
    checkForSystemUpdates(true);
  });

  document.querySelectorAll('.js-mobile-nav').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mod = btn.getAttribute('data-module') as AppState['activeModule'];
      if (mod) {
        state.activeModule = mod;
        state.mobileSidebarOpen = false;
        renderMainWorkspace();
      }
    });
  });

  // Mobile sidebar trigger
  document.getElementById('mobile-sidebar-trigger')?.addEventListener('click', () => {
    state.mobileSidebarOpen = !state.mobileSidebarOpen;
    renderMainWorkspace();
  });

  document.getElementById('sidebar-backdrop')?.addEventListener('click', () => {
    state.mobileSidebarOpen = false;
    renderMainWorkspace();
  });

  // Navegación entre Bandeja de Mensajes y Configuración
  document.querySelectorAll('.js-nav-module').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mod = btn.getAttribute('data-module') as AppState['activeModule'];
      if (mod) {
        state.activeModule = mod;
        state.mobileSidebarOpen = false;
        renderMainWorkspace();
      }
    });
  });

  // Instalación PWA
  document.getElementById('pwa-install-btn')?.addEventListener('click', async () => {
    if (!state.deferredPwaPrompt) return;
    state.deferredPwaPrompt.prompt();
    await state.deferredPwaPrompt.userChoice;
    state.deferredPwaPrompt = null;
    renderMainWorkspace();
  });

  // Subir avatar rápido desde el card inferior del sidebar
  const quickAvatarInput = document.getElementById('quick-avatar-upload') as HTMLInputElement | null;
  quickAvatarInput?.addEventListener('change', async () => {
    const file = quickAvatarInput.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const res = await apiFetch<{ user: UserItem }>('/api/auth/profile', {
        method: 'PUT',
        body: JSON.stringify({ avatar_url: dataUrl }),
      });
      if (state.user) {
        state.user.avatar_url = res.user.avatar_url;
      }
      await loadRbacData();
      showSystemToast('Foto actualizada', 'Su foto de perfil del sidebar ha sido actualizada.', 'success');
      renderMainWorkspace();
    } catch (err) {
      showSystemToast('Error subiendo imagen', (err as Error).message, 'danger');
    }
  });

  // Switcher Modo Claro / Modo Oscuro en el Card inferior del Sidebar
  document.getElementById('sidebar-theme-switcher')?.addEventListener('click', () => {
    const next = toggleColorScheme();
    showSystemToast(
      `Modo ${next === 'dark' ? 'Oscuro' : 'Claro'} activado`,
      'El fondo y los colores globales de botones y widgets se adaptaron automáticamente.',
      'info'
    );
    renderMainWorkspace();
  });

  // Botón Cerrar Sesión en el Card inferior del Sidebar
  document.getElementById('sidebar-logout-btn')?.addEventListener('click', async () => {
    const confirmed = await showSystemConfirmModal({
      title: '¿Cerrar sesión ahora?',
      description: `Está a punto de salir de la cuenta de ${state.user?.full_name}. Podrá volver a ingresar en cualquier momento.`,
      confirmLabel: 'Sí, cerrar sesión',
      cancelLabel: 'Permanecer aquí',
      danger: true,
    });

    if (confirmed) {
      state.token = null;
      state.user = null;
      localStorage.removeItem('nexus_crm_token');
      showSystemToast('Sesión finalizada', 'Ha cerrado sesión correctamente.', 'info');
      renderLoginScreen();
    }
  });

  // Si estamos en el módulo Bandeja de Mensajes, enlazar sus eventos
  if (state.activeModule === 'mensajes') {
    bindOmnichannelInboxEvents({
      sub: state.omnichannel,
      apiFetch,
      refreshInbox: async () => {
        await loadInboxAndConnections();
        renderMainWorkspace();
      },
      goToConnectionsTab: () => {
        state.activeModule = 'configuracion';
        state.activeConfigTab = 'connections';
        renderMainWorkspace();
      },
      rerender: () => renderMainWorkspace(),
    });
    return;
  }

  // Cambio de pestañas internas en Configuración
  document.querySelectorAll('.js-switch-config-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tab = btn.getAttribute('data-tab') as AppState['activeConfigTab'];
      if (tab) {
        state.activeConfigTab = tab;
        renderMainWorkspace();
      }
    });
  });

  // Asegurar que la pestaña activa en móvil se desplace automáticamente al campo visual
  const activeTabInBar = document.querySelector('.tabs-bar .tab-btn.active') as HTMLElement | null;
  if (activeTabInBar) {
    activeTabInBar.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
  }

  // Si estamos en la Pestaña 4: Conexiones
  if (state.activeConfigTab === 'connections') {
    bindTabConnectionsEvents({
      sub: state.omnichannel,
      apiFetch,
      rerender: () => renderMainWorkspace(),
    });
    return;
  }

  // ==========================================================================
  // EVENTOS PESTAÑA 1: CONFIGURACIÓN GLOBAL
  // ==========================================================================
  const currencySelect = document.getElementById('cfg-currency') as HTMLSelectElement | null;
  currencySelect?.addEventListener('change', () => {
    const newCurr = currencySelect.value;
    const badge = document.getElementById('preview-currency-badge');
    if (badge) {
      badge.textContent = `${newCurr} (${CURRENCY_CATALOG[newCurr]?.symbol})`;
    }
    document.querySelectorAll<HTMLElement>('[data-sample-amount]').forEach((el) => {
      const raw = Number(el.getAttribute('data-sample-amount') || 0);
      el.textContent = formatSystemCurrency(raw, newCurr);
    });
  });

  document.getElementById('form-global-company')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const payload = {
        commercial_name: (document.getElementById('cfg-commercial-name') as HTMLInputElement).value.trim(),
        legal_name: (document.getElementById('cfg-legal-name') as HTMLInputElement).value.trim(),
        ruc: (document.getElementById('cfg-ruc') as HTMLInputElement).value.trim(),
        phone: (document.getElementById('cfg-phone') as HTMLInputElement).value.trim(),
        email: (document.getElementById('cfg-email') as HTMLInputElement).value.trim(),
        currency: (document.getElementById('cfg-currency') as HTMLSelectElement).value,
      };

      const res = await apiFetch<{ settings: SystemSettings }>('/api/settings', {
        method: 'PUT',
        body: JSON.stringify(payload),
      });

      state.settings = res.settings;
      applyGlobalSystemRules(res.settings);
      showSystemToast(
        'Configuración Global Guardada',
        `Empresa ${res.settings.commercial_name} y regla de moneda (${res.settings.currency}) actualizadas en todo el sistema.`,
        'success'
      );
      renderMainWorkspace();
    } catch (err) {
      showSystemToast('Error al guardar', (err as Error).message, 'danger');
    }
  });

  // ==========================================================================
  // EVENTOS PESTAÑA 2: PERSONALIZACIÓN (FONDOS CLARO/OSCURO, COLORES, TABLAS, PWA)
  // ==========================================================================
  const colorMappings: Array<{ inputId: string; txtId: string; key: keyof SystemSettings }> = [
    { inputId: 'p-page-bg-light', txtId: 'p-page-bg-light-txt', key: 'page_bg_light' },
    { inputId: 'p-page-bg-dark', txtId: 'p-page-bg-dark-txt', key: 'page_bg_dark' },
    { inputId: 'p-btn-bg-light', txtId: 'p-btn-bg-light-txt', key: 'btn_bg_light' },
    { inputId: 'p-btn-text-light', txtId: 'p-btn-text-light-txt', key: 'btn_text_light' },
    { inputId: 'p-widget-bg-light', txtId: 'p-widget-bg-light-txt', key: 'widget_bg_light' },
    { inputId: 'p-widget-border-light', txtId: 'p-widget-border-light-txt', key: 'widget_border_light' },
    { inputId: 'p-widget-accent-light', txtId: 'p-widget-accent-light-txt', key: 'widget_accent_light' },
    { inputId: 'p-btn-bg-dark', txtId: 'p-btn-bg-dark-txt', key: 'btn_bg_dark' },
    { inputId: 'p-btn-text-dark', txtId: 'p-btn-text-dark-txt', key: 'btn_text_dark' },
    { inputId: 'p-widget-bg-dark', txtId: 'p-widget-bg-dark-txt', key: 'widget_bg_dark' },
    { inputId: 'p-widget-border-dark', txtId: 'p-widget-border-dark-txt', key: 'widget_border_dark' },
    { inputId: 'p-widget-accent-dark', txtId: 'p-widget-accent-dark-txt', key: 'widget_accent_dark' },
  ];

  colorMappings.forEach(({ inputId, txtId, key }) => {
    const picker = document.getElementById(inputId) as HTMLInputElement | null;
    const txt = document.getElementById(txtId) as HTMLInputElement | null;
    picker?.addEventListener('input', () => {
      if (txt) txt.value = picker.value;
      (s as any)[key] = picker.value;
      applyGlobalSystemRules(s);
    });
  });

  document.querySelectorAll('.js-bg-preset').forEach((chip) => {
    chip.addEventListener('click', () => {
      if (!hasModulePermission('configuracion', 'can_edit')) return;
      const target = chip.getAttribute('data-target') as 'page_bg_light' | 'page_bg_dark';
      const color = chip.getAttribute('data-color')!;
      s[target] = color;
      applyGlobalSystemRules(s);
      renderMainWorkspace();
    });
  });

  document.querySelectorAll('.js-force-scheme-preview').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.getAttribute('data-scheme') as 'light' | 'dark';
      if (getCurrentResolvedScheme() !== target) {
        toggleColorScheme();
        renderMainWorkspace();
      }
    });
  });

  document.querySelectorAll('.js-pick-option').forEach((card) => {
    card.addEventListener('click', () => {
      if (!hasModulePermission('configuracion', 'can_edit')) return;
      const field = card.getAttribute('data-field') as keyof SystemSettings;
      const value = card.getAttribute('data-value')!;
      (s as any)[field] = value;
      applyGlobalSystemRules(s);
      renderMainWorkspace();
    });
  });

  const favInput = document.getElementById('upload-favicon-input') as HTMLInputElement | null;
  favInput?.addEventListener('change', async () => {
    const file = favInput.files?.[0];
    if (!file) return;
    s.favicon_url = await readFileAsDataUrl(file);
    applyGlobalSystemRules(s);
    const preview = document.getElementById('preview-favicon-img') as HTMLImageElement | null;
    if (preview) preview.src = s.favicon_url;
    showSystemToast('Favicon cargado', 'Vista previa del Favicon aplicada al navegador.', 'info');
  });

  const pwaLogoInput = document.getElementById('upload-pwa-logo-input') as HTMLInputElement | null;
  pwaLogoInput?.addEventListener('change', async () => {
    const file = pwaLogoInput.files?.[0];
    if (!file) return;
    s.pwa_logo_url = await readFileAsDataUrl(file);
    applyGlobalSystemRules(s);
    const preview = document.getElementById('preview-pwa-logo-img') as HTMLImageElement | null;
    if (preview) preview.src = s.pwa_logo_url;
    showSystemToast('Logo PWA cargado', 'Logo listo para guardar y actualizar el manifiesto PWA.', 'info');
  });

  document.getElementById('btn-test-toast')?.addEventListener('click', () => {
    const activePos = getResolvedToastPosition();
    showSystemToast(
      `Notificación (${s.toast_style})`,
      `Mostrándose en posición adaptativa: "${activePos}" (PC: ${s.toast_position} | Tablet: ${s.toast_position_tablet || 'top-right'} | Móvil: ${s.toast_position_mobile || 'top-center'}).`,
      'success'
    );
  });

  document.getElementById('btn-test-confirm-modal')?.addEventListener('click', async () => {
    const ok = await showSystemConfirmModal({
      title: 'Prueba de Modal de Confirmación',
      description: `Este modal utiliza el estilo "${s.modal_style}" y emerge en la posición "${s.modal_position}". ¿Desea confirmar la prueba?`,
      confirmLabel: 'Confirmar Prueba',
      cancelLabel: 'Cerrar',
    });
    if (ok) {
      showSystemToast('Acción Confirmada', 'El modal global respondió correctamente.', 'success');
    }
  });

  document.getElementById('btn-toggle-mobile-table-sim')?.addEventListener('click', () => {
    state.simulateMobileTableCards = !state.simulateMobileTableCards;
    renderMainWorkspace();
  });

  document.getElementById('p-table-responsive-cards')?.addEventListener('change', (e) => {
    s.table_responsive_cards = (e.target as HTMLInputElement).checked;
    applyGlobalSystemRules(s);
  });

  document.getElementById('p-collapse-threshold')?.addEventListener('change', (e) => {
    s.table_card_collapse_threshold = Number((e.target as HTMLSelectElement).value);
    renderMainWorkspace();
  });

  document.getElementById('form-personalization')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ settings: SystemSettings }>('/api/settings', {
        method: 'PUT',
        body: JSON.stringify(s),
      });
      state.settings = res.settings;
      applyGlobalSystemRules(res.settings);
      showSystemToast(
        'Personalización Guardada',
        'Fondos y colores Claro/Oscuro, tipografía, tablas, modales, notificaciones y PWA actualizados globalmente.',
        'success'
      );
      renderMainWorkspace();
    } catch (err) {
      showSystemToast('Error al guardar personalización', (err as Error).message, 'danger');
    }
  });

  // ==========================================================================
  // EVENTOS PESTAÑA 3: ROLES, MICRO-PERMISOS Y USUARIOS
  // ==========================================================================
  document.getElementById('btn-new-role')?.addEventListener('click', () => openRoleFormModal());

  document.querySelectorAll('.js-edit-role').forEach((btn) => {
    btn.addEventListener('click', () => {
      const roleId = Number(btn.getAttribute('data-role-id'));
      const role = state.roles.find((r) => r.id === roleId);
      if (role) openRoleFormModal(role);
    });
  });

  document.querySelectorAll('.js-delete-role').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const roleId = Number(btn.getAttribute('data-role-id'));
      const roleName = btn.getAttribute('data-role-name') || 'este rol';
      const confirmed = await showSystemConfirmModal({
        title: `¿Eliminar el rol "${roleName}"?`,
        description: 'Esta acción eliminará el rol y su matriz de micro-permisos de forma permanente.',
        confirmLabel: 'Sí, eliminar rol',
        danger: true,
      });
      if (!confirmed) return;

      try {
        await apiFetch(`/api/roles/${roleId}`, { method: 'DELETE' });
        showSystemToast('Rol eliminado', `El rol "${roleName}" fue eliminado.`, 'info');
        await loadRbacData();
        renderMainWorkspace();
      } catch (err) {
        showSystemToast('No se pudo eliminar', (err as Error).message, 'danger');
      }
    });
  });

  document.getElementById('btn-users-mobile-sim')?.addEventListener('click', () => {
    state.simulateMobileTableCards = !state.simulateMobileTableCards;
    renderMainWorkspace();
  });

  document.getElementById('btn-manage-users-tags')?.addEventListener('click', () => {
    openTagsManagerModal({
      sub: state.omnichannel,
      apiFetch,
      refreshInbox: async () => {
        await Promise.all([loadRbacData(), loadInboxAndConnections()]);
        renderMainWorkspace();
      },
    });
  });

  document.getElementById('btn-new-user')?.addEventListener('click', () => openUserFormModal());

  document.querySelectorAll('.js-edit-user').forEach((btn) => {
    btn.addEventListener('click', () => {
      const userId = Number(btn.getAttribute('data-user-id'));
      const user = state.users.find((u) => u.id === userId);
      if (user) openUserFormModal(user);
    });
  });

  document.querySelectorAll('.js-delete-user').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const userId = Number(btn.getAttribute('data-user-id'));
      const userName = btn.getAttribute('data-user-name') || 'este usuario';
      const confirmed = await showSystemConfirmModal({
        title: `¿Eliminar a ${userName}?`,
        description: `Se revocará inmediatamente el acceso de ${userName} al sistema SaaS.`,
        confirmLabel: 'Sí, eliminar usuario',
        danger: true,
      });
      if (!confirmed) return;

      try {
        await apiFetch(`/api/users/${userId}`, { method: 'DELETE' });
        showSystemToast('Usuario eliminado', `${userName} fue removido del sistema.`, 'info');
        await loadRbacData();
        renderMainWorkspace();
      } catch (err) {
        showSystemToast('Error al eliminar', (err as Error).message, 'danger');
      }
    });
  });
}

// ============================================================================
// ATAJO GLOBAL PC: TECLA 'ESC' CIERRA MODALES Y CHAT ACTIVO (VUELVE A LA PANTALLA DE INICIO DE CHATS)
// ============================================================================
function setupGlobalEscLockShortcut(): void {
  window.addEventListener('keydown', (event: KeyboardEvent) => {
    if (event.key === 'Escape' || event.key === 'Esc') {
      // 1. Si el visor de medios (lightbox) está abierto, cerrarlo
      const mediaViewer = document.getElementById('chat-media-viewer-modal');
      if (mediaViewer) {
        mediaViewer.remove();
        return;
      }

      // 2. Si el editor de fotos está abierto, dejar que su propio botón de cancelar actúe o cerrarlo si no hay input enfocado
      const photoEditor = document.getElementById('wa-photo-editor-modal');
      if (photoEditor) {
        return;
      }

      // 3. Si hay un modal activo del sistema, cerrarlo
      const activeModal = document.querySelector(
        '#system-confirm-modal, #modal-quick-replies, #modal-broadcast, #modal-tags, #modal-manage-quick-replies, #inbox-new-contact-modal'
      );
      if (activeModal) {
        activeModal.remove();
        return;
      }

      // 4. Si hay un menú desplegable de PC o bottom sheet móvil abierto, cerrarlo
      const openMenu = document.getElementById('inbox-pc-dropdown-menu');
      if (openMenu?.classList.contains('show')) {
        openMenu.classList.remove('show');
        return;
      }
      const openSheet = document.getElementById('inbox-mobile-sheet-overlay');
      if (openSheet?.classList.contains('show')) {
        openSheet.classList.remove('show');
        return;
      }

      // 5. Si estamos en el módulo de Mensajes y hay un chat abierto, deseleccionarlo para mostrar la pantalla de bienvenida estilo WhatsApp
      if (state.activeModule === 'mensajes' && state.omnichannel.selectedConversationId !== null) {
        state.omnichannel.selectedConversationId = null;
        renderMainWorkspace();
        return;
      }
    }
  });
}

// ============================================================================
// ARRANQUE INICIAL DE LA APLICACIÓN
// ============================================================================
async function bootstrapApp(): Promise<void> {
  registerPwaServiceWorker();
  setupGlobalEscLockShortcut();

  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (state.settings) applyGlobalSystemRules(state.settings);
  });

  try {
    const boot = await apiFetch<{ settings: SystemSettings; dbEngine: string }>('/api/bootstrap');
    state.settings = boot.settings || DEFAULT_SYSTEM_SETTINGS;
    state.dbEngine = boot.dbEngine;
    applyGlobalSystemRules(state.settings);

    if (state.token) {
      try {
        const me = await apiFetch<{ user: UserItem; settings: SystemSettings }>('/api/auth/me');
        state.user = me.user;
        state.settings = me.settings || DEFAULT_SYSTEM_SETTINGS;
        applyGlobalSystemRules(state.settings);
        await Promise.all([loadRbacData(), loadInboxAndConnections()]);
        renderMainWorkspace();
        checkForSystemUpdates();
        window.setInterval(() => checkForSystemUpdates(), 60000);
        window.addEventListener('online', () => checkForSystemUpdates());
        return;
      } catch {
        state.token = null;
        localStorage.removeItem('nexus_crm_token');
      }
    }

    renderLoginScreen();
    checkForSystemUpdates();
    window.setInterval(() => checkForSystemUpdates(), 60000);
    window.addEventListener('online', () => checkForSystemUpdates());
  } catch (err) {
    console.error('Error iniciando aplicación:', err);
    const app = document.getElementById('app');
    if (app) {
      app.innerHTML = `
        <div style="min-height:100dvh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:0.85rem;padding:2rem;text-align:center;background:#090d16;color:#f8fafc;font-family:sans-serif;">
          <div style="width:44px;height:44px;border-radius:12px;background:#4f46e5;display:flex;align-items:center;justify-content:center;">
            ${svgIcon('refresh', 22)}
          </div>
          <h2 style="font-size:1.15rem;margin:0;">Reconectando con el Servidor CRM...</h2>
          <p style="font-size:0.85rem;color:#94a3b8;max-width:420px;margin:0;">
            Esperando respuesta de <code>http://localhost:3000</code>. La interfaz se cargará automáticamente en unos instantes.
          </p>
        </div>
      `;
    }
    window.setTimeout(() => {
      bootstrapApp();
    }, 1500);
  }
}

bootstrapApp();
