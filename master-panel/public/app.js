const root = document.getElementById('master-root');
const toastStack = document.getElementById('master-toast-stack');

const state = {
  token: localStorage.getItem('master_panel_token') || '',
  overview: null,
  theme: localStorage.getItem('master_panel_theme') || 'light',
  modal: null, // 'new-instance' | 'pool-settings' | 'god-mode'
  selectedInstanceId: null,
  godTab: 'diagnostico', // 'diagnostico' | 'plan' | 'archivos' | 'conexion'
  remoteFiles: [],
  loadingFiles: false,
  sse: null,
};

document.documentElement.setAttribute('data-theme', state.theme);

function toast(title, msg, tone = 'info') {
  const el = document.createElement('div');
  el.className = `toast ${tone}`;
  el.innerHTML = `<strong>${title}</strong><div class="muted" style="margin-top:0.15rem;">${msg}</div>`;
  toastStack.appendChild(el);
  setTimeout(() => el.remove(), 4200);
}

function fmtBytes(bytes) {
  const b = Number(bytes || 0);
  if (b <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(b) / Math.log(1024)));
  const v = b / Math.pow(1024, i);
  return `${v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2)} ${units[i]}`;
}

function fmtDate(iso) {
  if (!iso) return 'Sin fecha';
  const p = String(iso).split('-');
  return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : iso;
}

async function api(url, opts = {}) {
  const headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
  if (state.token) headers.Authorization = `Bearer ${state.token}`;
  const resp = await fetch(url, { ...opts, headers });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    if (resp.status === 401) {
      state.token = '';
      localStorage.removeItem('master_panel_token');
      render();
    }
    throw new Error(data.error || `HTTP ${resp.status}`);
  }
  return data;
}

function connectSSE() {
  if (state.sse) {
    state.sse.close();
    state.sse = null;
  }
  if (!state.token) return;
  const es = new EventSource(`/api/master/events?token=${encodeURIComponent(state.token)}`);
  state.sse = es;
  es.addEventListener('overview.updated', (ev) => {
    try {
      state.overview = JSON.parse(ev.data);
      if (!state.modal) render();
    } catch {}
  });
}

async function loadOverview() {
  state.overview = await api('/api/master/overview');
  render();
}

function renderLogin() {
  root.innerHTML = `
    <div class="login-wrap">
      <div class="login-card">
        <div class="brand-box" style="margin-bottom:1.25rem;">
          <div class="brand-icon">M</div>
          <div>
            <h2 style="margin:0;font-size:1.2rem;">Panel Maestro CRM</h2>
            <span class="muted" style="font-size:0.78rem;">Control Plane • Administración Global</span>
          </div>
        </div>
        <form id="login-form" style="display:flex;flex-direction:column;gap:0.9rem;">
          <div>
            <label class="form-label" for="login-email">Correo de Administrador</label>
            <input type="email" id="login-email" class="form-control" placeholder="admin@tuempresa.com" required />
          </div>
          <div>
            <label class="form-label" for="login-password">Contraseña</label>
            <input type="password" id="login-password" class="form-control" placeholder="••••••••••••" required />
          </div>
          <button type="submit" class="btn btn-primary" style="width:100%;padding:0.72rem;margin-top:0.25rem;">
            Entrar al Panel Maestro
          </button>
        </form>
      </div>
    </div>
  `;

  document.getElementById('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const email = document.getElementById('login-email').value.trim();
      const password = document.getElementById('login-password').value;
      const res = await api('/api/master/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      state.token = res.token;
      localStorage.setItem('master_panel_token', res.token);
      connectSSE();
      await loadOverview();
    } catch (err) {
      toast('Error de acceso', err.message, 'danger');
    }
  });
}

function buildPairingKey(inst) {
  const json = JSON.stringify({ u: window.location.origin, k: inst.instance_key });
  const b64 = btoa(unescape(encodeURIComponent(json)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  return `NCRM-${b64}`;
}

function buildEnvSnippet(inst, settings) {
  const masterOrigin = window.location.origin;
  return [
    `APP_PORT=3000`,
    `CRM_PUBLIC_URL=${inst.subdomain_url || `https://${inst.slug}.midominio.com`}`,
    `MASTER_PANEL_URL=${masterOrigin}`,
    `MASTER_INSTANCE_KEY=${inst.instance_key}`,
    `R2_PREFIX=${inst.r2_prefix || `tenants/${inst.slug}`}`,
    ...(settings.r2_account_id
      ? [
          `R2_ACCOUNT_ID=${settings.r2_account_id}`,
          `R2_BUCKET_NAME=${settings.r2_bucket_name}`,
          `R2_ACCESS_KEY_ID=${settings.r2_access_key_id}`,
          `R2_SECRET_ACCESS_KEY=${settings.r2_secret_access_key}`,
        ]
      : [`# Configura Cloudflare R2 en "Pool Global R2" para inyectarlo automáticamente`]),
  ].join('\n');
}

function renderModal() {
  if (!state.modal || !state.overview) return '';
  const { settings, instances } = state.overview;

  if (state.modal === 'new-instance') {
    const today = new Date().toISOString().slice(0, 10);
    const nextMonth = new Date(Date.now() + 30 * 86400 * 1000).toISOString().slice(0, 10);
    return `
      <div class="modal-backdrop" id="modal-backdrop">
        <div class="modal-panel" style="width:min(560px,100%);">
          <div class="modal-header">
            <h3 style="margin:0;">Registrar Nuevo CRM Cliente</h3>
            <button type="button" class="btn btn-sm" id="btn-close-modal">Cerrar</button>
          </div>
          <form class="modal-body" id="form-new-instance">
            <div class="grid-2">
              <div>
                <label class="form-label">Nombre de la Empresa / Cliente *</label>
                <input type="text" id="ni-name" class="form-control" placeholder="Ej. Clínica Dental Sur" required />
              </div>
              <div>
                <label class="form-label">URL del Subdominio del Cliente</label>
                <input type="url" id="ni-url" class="form-control" placeholder="https://clinica.midominio.com" />
              </div>
              <div>
                <label class="form-label">Nombre del Plan</label>
                <input type="text" id="ni-plan" class="form-control" value="Plan Emprendedor" />
              </div>
              <div>
                <label class="form-label">Precio Mensual (USD)</label>
                <input type="number" step="0.01" id="ni-price" class="form-control" value="19" />
              </div>
              <div>
                <label class="form-label">Fecha de Inicio</label>
                <input type="date" id="ni-start" class="form-control" value="${today}" />
              </div>
              <div>
                <label class="form-label">Fecha de Vencimiento</label>
                <input type="date" id="ni-renewal" class="form-control" value="${nextMonth}" />
              </div>
              <div>
                <label class="form-label">Cuota de Almacenamiento (GB)</label>
                <input type="number" step="0.5" min="0.5" id="ni-quota" class="form-control" value="${settings.default_quota_gb || 3}" />
              </div>
              <div>
                <label class="form-label">Precio Extra Almacenamiento (USD)</label>
                <input type="number" step="0.5" min="0" id="ni-extra" class="form-control" value="${settings.extra_storage_price_usd || 2}" />
              </div>
            </div>
            <div style="display:flex;justify-content:flex-end;gap:0.5rem;">
              <button type="button" class="btn" id="btn-cancel-modal">Cancelar</button>
              <button type="submit" class="btn btn-primary">Crear Instancia y Generar Llave</button>
            </div>
          </form>
        </div>
      </div>
    `;
  }

  if (state.modal === 'pool-settings') {
    return `
      <div class="modal-backdrop" id="modal-backdrop">
        <div class="modal-panel" style="width:min(640px,100%);">
          <div class="modal-header">
            <h3 style="margin:0;">Pool Global de Almacenamiento (Un solo Cloudflare R2)</h3>
            <button type="button" class="btn btn-sm" id="btn-close-modal">Cerrar</button>
          </div>
          <form class="modal-body" id="form-pool-settings">
            <div class="grid-2">
              <div>
                <label class="form-label">Capacidad Total del Pool (GB)</label>
                <input type="number" step="1" min="1" id="ps-pool-gb" class="form-control" value="${settings.global_pool_gb}" />
              </div>
              <div>
                <label class="form-label">Cuota por Defecto por Cliente (GB)</label>
                <input type="number" step="0.5" min="0.5" id="ps-default-gb" class="form-control" value="${settings.default_quota_gb}" />
              </div>
              <div>
                <label class="form-label">Dominio del Panel Maestro</label>
                <input type="text" id="ps-domain" class="form-control" value="${settings.panel_domain || 'app.midominio.com'}" />
              </div>
              <div>
                <label class="form-label">WhatsApp de Renovaciones / Ampliaciones</label>
                <input type="text" id="ps-wa" class="form-control" value="${settings.support_whatsapp || '51998289752'}" />
              </div>
            </div>
            <hr style="border:none;border-top:1px solid var(--border);margin:0.2rem 0;" />
            <strong style="font-size:0.9rem;">Credenciales Únicas de Cloudflare R2 (repartidas automáticamente por carpeta a cada CRM)</strong>
            <div class="grid-2">
              <div>
                <label class="form-label">Cloudflare Account ID</label>
                <input type="text" id="ps-r2-acc" class="form-control" value="${settings.r2_account_id || ''}" placeholder="8377e46e521..." />
              </div>
              <div>
                <label class="form-label">Nombre del Bucket Único</label>
                <input type="text" id="ps-r2-bucket" class="form-control" value="${settings.r2_bucket_name || ''}" placeholder="crmnecxus" />
              </div>
              <div>
                <label class="form-label">Access Key ID</label>
                <input type="text" id="ps-r2-key" class="form-control" value="${settings.r2_access_key_id || ''}" />
              </div>
              <div>
                <label class="form-label">Secret Access Key</label>
                <input type="password" id="ps-r2-secret" class="form-control" value="${settings.r2_secret_access_key || ''}" />
              </div>
            </div>
            <div>
              <label class="form-label">Dominio Público CDN (Opcional)</label>
              <input type="url" id="ps-r2-pub" class="form-control" value="${settings.r2_public_url || ''}" placeholder="https://media.midominio.com" />
            </div>
            <hr style="border:none;border-top:1px solid var(--border);margin:0.2rem 0;" />
            <strong style="font-size:0.9rem;">Publicación de Versiones (Notifica a todos los CRM en Configuración → 6. Actualización)</strong>
            <div class="grid-2">
              <div>
                <label class="form-label">Última Versión Disponible</label>
                <input type="text" id="ps-latest-ver" class="form-control" value="${settings.latest_version || '1.0.0'}" placeholder="Ej. 1.1.0" />
              </div>
              <div>
                <label class="form-label">Notas de la Versión (Changelog)</label>
                <input type="text" id="ps-release-notes" class="form-control" value="${settings.release_notes || ''}" placeholder="Mejoras de rendimiento y nuevas funciones." />
              </div>
            </div>
            <div style="display:flex;justify-content:flex-end;gap:0.5rem;">
              <button type="button" class="btn" id="btn-cancel-modal">Cancelar</button>
              <button type="submit" class="btn btn-primary">Guardar Pool Global y R2</button>
            </div>
          </form>
        </div>
      </div>
    `;
  }

  if (state.modal === 'god-mode') {
    const inst = instances.find((x) => x.id === state.selectedInstanceId);
    if (!inst) return '';
    const tel = inst.telemetry_json || {};
    const counts = tel.counts || {};

    let tabBody = '';
    if (state.godTab === 'diagnostico') {
      tabBody = `
        <div class="kpi-grid" style="margin:0;">
          <div class="card kpi-card" style="padding:0.9rem;">
            <span class="muted" style="font-size:0.74rem;">ESTADO EN VIVO</span>
            <strong>${inst.is_online ? 'Conectado (Online)' : 'Desconectado'}</strong>
            <span class="muted" style="font-size:0.74rem;">${inst.last_seen_at ? `Último latido: ${new Date(inst.last_seen_at).toLocaleTimeString()}` : 'Esperando conexión del agente'}</span>
          </div>
          <div class="card kpi-card" style="padding:0.9rem;">
            <span class="muted" style="font-size:0.74rem;">ALMACENAMIENTO</span>
            <strong>${fmtBytes(inst.used_bytes)} / ${inst.storage_quota_gb} GB</strong>
            <span class="muted" style="font-size:0.74rem;">${inst.file_count} archivos • Ahorro: ${fmtBytes(inst.saved_bytes)}</span>
          </div>
          <div class="card kpi-card" style="padding:0.9rem;">
            <span class="muted" style="font-size:0.74rem;">MOTOR / RAM</span>
            <strong>${tel.rssMb ? `${tel.rssMb} MB` : '—'}</strong>
            <span class="muted" style="font-size:0.74rem;">${tel.dbEngine || 'Sin telemetría aún'}</span>
          </div>
        </div>
        <div class="mini-stats">
          <div class="mini-stat"><span class="muted">Usuarios</span><strong>${counts.users ?? 0}</strong></div>
          <div class="mini-stat"><span class="muted">Conversaciones</span><strong>${counts.conversations ?? 0}</strong></div>
          <div class="mini-stat"><span class="muted">Mensajes</span><strong>${counts.messages ?? 0}</strong></div>
        </div>
        <div style="display:flex;gap:0.55rem;flex-wrap:wrap;">
          <button type="button" class="btn btn-primary" id="btn-god-sso">Entrar al CRM en 1 clic (SSO)</button>
          <button type="button" class="btn" id="btn-god-backup">Descargar Backup Completo (.json)</button>
        </div>
      `;
    } else if (state.godTab === 'plan') {
      tabBody = `
        <form id="form-god-plan" style="display:flex;flex-direction:column;gap:0.85rem;">
          <div class="grid-2">
            <div>
              <label class="form-label">Nombre de la Empresa</label>
              <input type="text" id="gp-name" class="form-control" value="${inst.name}" />
            </div>
            <div>
              <label class="form-label">URL Pública del CRM</label>
              <input type="url" id="gp-url" class="form-control" value="${inst.subdomain_url || ''}" placeholder="https://cliente.midominio.com" />
            </div>
            <div>
              <label class="form-label">Plan Asignado</label>
              <input type="text" id="gp-plan" class="form-control" value="${inst.plan_name}" />
            </div>
            <div>
              <label class="form-label">Precio (USD/mes)</label>
              <input type="number" step="0.01" id="gp-price" class="form-control" value="${inst.plan_price_usd}" />
            </div>
            <div>
              <label class="form-label">Estado de la Cuenta</label>
              <select id="gp-status" class="form-control">
                <option value="active" ${inst.plan_status === 'active' ? 'selected' : ''}>Activo</option>
                <option value="trial" ${inst.plan_status === 'trial' ? 'selected' : ''}>Prueba (Trial)</option>
                <option value="suspended" ${inst.plan_status === 'suspended' ? 'selected' : ''}>Suspendido (Bloquea CRM)</option>
              </select>
            </div>
            <div>
              <label class="form-label">Cuota Asignada del Pool (GB)</label>
              <input type="number" step="0.5" min="0.5" id="gp-quota" class="form-control" value="${inst.storage_quota_gb}" />
            </div>
            <div>
              <label class="form-label">Fecha de Inicio</label>
              <input type="date" id="gp-start" class="form-control" value="${inst.plan_start_date || ''}" />
            </div>
            <div>
              <label class="form-label">Fecha de Vencimiento</label>
              <input type="date" id="gp-renewal" class="form-control" value="${inst.plan_renewal_date || ''}" />
            </div>
          </div>
          <div style="display:flex;gap:0.4rem;flex-wrap:wrap;">
            <button type="button" class="btn btn-sm js-gp-preset" data-gb="3">3 GB</button>
            <button type="button" class="btn btn-sm js-gp-preset" data-gb="6">6 GB (+$2)</button>
            <button type="button" class="btn btn-sm js-gp-preset" data-gb="10">10 GB</button>
            <button type="button" class="btn btn-sm js-gp-add" data-add="3">+3 GB</button>
          </div>
          <div style="display:flex;justify-content:flex-end;gap:0.5rem;">
            <button type="submit" class="btn btn-primary">Guardar y Sincronizar en Tiempo Real</button>
          </div>
        </form>
      `;
    } else if (state.godTab === 'archivos') {
      tabBody = `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;flex-wrap:wrap;">
          <span class="muted" style="font-size:0.82rem;">Carpeta aislada en R2: <code>${inst.r2_prefix}</code></span>
          <div style="display:flex;gap:0.4rem;flex-wrap:wrap;">
            <button type="button" class="btn btn-sm js-remote-cleanup" data-days="30">Limpiar &gt; 30 días</button>
            <button type="button" class="btn btn-sm js-remote-cleanup" data-days="90">Limpiar &gt; 90 días</button>
            <button type="button" class="btn btn-sm btn-danger js-remote-cleanup" data-all="true">Vaciar Todo</button>
          </div>
        </div>
        ${
          state.loadingFiles
            ? `<div class="muted" style="text-align:center;padding:1.5rem;">Consultando archivos en vivo...</div>`
            : state.remoteFiles.length === 0
            ? `<div class="muted" style="text-align:center;padding:1.5rem;">No se encontraron archivos o la instancia aún no está accesible por URL pública.</div>`
            : `<div style="display:flex;flex-direction:column;gap:0.45rem;max-height:320px;overflow-y:auto;">
                ${state.remoteFiles
                  .map(
                    (f) => `
                  <div class="file-row">
                    <div style="min-width:0;flex:1;">
                      <strong style="font-size:0.82rem;display:block;word-break:break-all;">${f.filename || f.object_key}</strong>
                      <span class="muted" style="font-size:0.74rem;">${f.mime_type} • ${fmtBytes(f.size_bytes)}</span>
                    </div>
                    <button type="button" class="btn btn-sm btn-danger js-remote-del-file" data-file-id="${f.id}">Eliminar</button>
                  </div>
                `
                  )
                  .join('')}
              </div>`
        }
      `;
    } else if (state.godTab === 'conexion') {
      const pairingKey = buildPairingKey(inst);
      const envText = buildEnvSnippet(inst, settings);
      tabBody = `
        <div class="card" style="padding:1rem;background:var(--surface-subtle);">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;flex-wrap:wrap;margin-bottom:0.5rem;">
            <strong style="font-size:0.9rem;">Opción 1 (Recomendada): Conectar con 1 Llave API sin reiniciar</strong>
            <button type="button" class="btn btn-primary btn-sm" id="btn-copy-pairing-key">Copiar Llave API</button>
          </div>
          <p class="muted" style="margin:0 0 0.6rem;font-size:0.78rem;">
            Abre el CRM cliente → <strong>Configuración → 6. Actualización</strong>, pega esta llave y haz clic en <strong>Vincular Ahora</strong>.
          </p>
          <div class="code-block" id="pairing-key-box" style="word-break:break-all;white-space:pre-wrap;">${pairingKey}</div>
        </div>

        <div>
          <div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;margin-bottom:0.4rem;">
            <strong style="font-size:0.84rem;" class="muted">Opción 2 (Avanzada): Variables para Docker (.env)</strong>
            <button type="button" class="btn btn-sm" id="btn-copy-env">Copiar .env</button>
          </div>
          <div class="code-block" id="env-snippet-box">${envText}</div>
        </div>

        <div style="display:flex;justify-content:flex-start;">
          <button type="button" class="btn btn-danger btn-sm" id="btn-delete-instance">Eliminar instancia del Panel</button>
        </div>
      `;
    }

    return `
      <div class="modal-backdrop" id="modal-backdrop">
        <div class="modal-panel">
          <div class="modal-header">
            <div>
              <h3 style="margin:0;">Modo Dios Remoto — ${inst.name}</h3>
              <span class="muted" style="font-size:0.76rem;">${inst.subdomain_url || 'Sin subdominio asignado'} • Prefijo R2: ${inst.r2_prefix}</span>
            </div>
            <button type="button" class="btn btn-sm" id="btn-close-modal">Cerrar</button>
          </div>
          <div class="modal-body">
            <div class="tabs-bar">
              <button type="button" class="tab-btn ${state.godTab === 'diagnostico' ? 'active' : ''} js-gm-tab" data-tab="diagnostico">1. Diagnóstico</button>
              <button type="button" class="tab-btn ${state.godTab === 'plan' ? 'active' : ''} js-gm-tab" data-tab="plan">2. Plan y Cuota</button>
              <button type="button" class="tab-btn ${state.godTab === 'archivos' ? 'active' : ''} js-gm-tab" data-tab="archivos">3. Archivos y Limpieza</button>
              <button type="button" class="tab-btn ${state.godTab === 'conexion' ? 'active' : ''} js-gm-tab" data-tab="conexion">4. Conectar (.env)</button>
            </div>
            ${tabBody}
          </div>
        </div>
      </div>
    `;
  }

  return '';
}

function renderDashboard() {
  const { settings, pool, instances } = state.overview;
  root.innerHTML = `
    <div class="master-shell">
      <header class="topbar">
        <div class="brand-box">
          <div class="brand-icon">M</div>
          <div>
            <div style="display:flex;align-items:center;gap:0.5rem;">
              <h2 style="margin:0;font-size:1.15rem;">${settings.panel_title || 'Panel Maestro CRM'}</h2>
              <span class="badge badge-success"><span class="dot dot-online"></span>En vivo</span>
            </div>
            <span class="muted" style="font-size:0.76rem;">${settings.panel_domain || window.location.host} • Pool Único R2</span>
          </div>
        </div>
        <div class="topbar-actions">
          <button type="button" class="btn" id="btn-open-pool">Pool Global R2</button>
          <button type="button" class="btn btn-primary" id="btn-open-new">+ Nuevo CRM Cliente</button>
          <button type="button" class="btn" id="btn-toggle-theme">${state.theme === 'dark' ? 'Claro' : 'Oscuro'}</button>
          <button type="button" class="btn btn-danger" id="btn-logout">Salir</button>
        </div>
      </header>

      <section class="kpi-grid">
        <div class="card kpi-card">
          <span class="muted" style="font-size:0.74rem;font-weight:700;">INSTANCIAS CRM</span>
          <strong>${pool.totalInstances} clientes</strong>
          <span class="muted" style="font-size:0.78rem;">${pool.onlineCount} online • ${pool.expiredCount} vencidos/susp.</span>
        </div>
        <div class="card kpi-card">
          <span class="muted" style="font-size:0.74rem;font-weight:700;">POOL GLOBAL ASIGNADO</span>
          <strong>${pool.totalAllocatedGb} / ${pool.globalPoolGb} GB</strong>
          <span class="muted" style="font-size:0.78rem;">${pool.availableToAllocateGb} GB libres para repartir</span>
        </div>
        <div class="card kpi-card">
          <span class="muted" style="font-size:0.74rem;font-weight:700;">CONSUMO REAL EN R2</span>
          <strong>${fmtBytes(pool.totalUsedBytes)}</strong>
          <span class="muted" style="font-size:0.78rem;">${pool.usedPercentOfPool}% del pool • Ahorro: ${fmtBytes(pool.totalSavedBytes)}</span>
        </div>
        <div class="card kpi-card">
          <span class="muted" style="font-size:0.74rem;font-weight:700;">ALMACENAMIENTO MAESTRO</span>
          <strong>${settings.r2_configured ? settings.r2_bucket_name : 'Sin configurar'}</strong>
          <span class="muted" style="font-size:0.78rem;">${settings.r2_configured ? 'Bucket único activo' : 'Configura en Pool Global R2'}</span>
        </div>
      </section>

      <section class="card" style="margin-bottom:1.15rem;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;flex-wrap:wrap;">
          <strong>Distribución del Pool Global de Almacenamiento (${pool.globalPoolGb} GB)</strong>
          <span class="muted" style="font-size:0.8rem;">Asignado: ${pool.allocatedPercentOfPool}% • Real usado: ${pool.usedPercentOfPool}%</span>
        </div>
        <div class="pool-bar">
          <div class="pool-bar-allocated" style="width:${pool.allocatedPercentOfPool}%;"></div>
          <div class="pool-bar-used" style="width:${Math.max(pool.usedPercentOfPool, pool.totalUsedBytes > 0 ? 1.5 : 0)}%;"></div>
        </div>
      </section>

      <section>
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <h3 style="margin:0;">Instancias CRM Administradas</h3>
          <button type="button" class="btn btn-sm" id="btn-refresh-all">Actualizar</button>
        </div>

        ${
          instances.length === 0
            ? `<div class="card" style="text-align:center;padding:2.5rem;margin-top:0.85rem;">
                <strong>Aún no has registrado ningún CRM cliente</strong>
                <p class="muted" style="margin:0.35rem 0 1rem;font-size:0.84rem;">Crea tu primera instancia para generar su llave de conexión en tiempo real y asignarle 3 GB de tu pool.</p>
                <button type="button" class="btn btn-primary" id="btn-empty-new">+ Crear Primer CRM Cliente</button>
              </div>`
            : `<div class="instances-grid">
                ${instances
                  .map((inst) => {
                    const counts = inst.telemetry_json?.counts || {};
                    const statusBadge =
                      inst.plan_status === 'suspended'
                        ? `<span class="badge badge-danger">Suspendido</span>`
                        : inst.is_expired
                        ? `<span class="badge badge-danger">Vencido</span>`
                        : inst.plan_status === 'trial'
                        ? `<span class="badge badge-warning">Prueba</span>`
                        : `<span class="badge badge-success">Activo</span>`;
                    return `
                      <article class="card instance-card ${inst.is_expired ? 'is-expired' : ''}">
                        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:0.5rem;">
                          <div style="min-width:0;">
                            <div style="display:flex;align-items:center;gap:0.45rem;">
                              <span class="dot ${inst.is_online ? 'dot-online' : 'dot-offline'}" title="${inst.is_online ? 'Online' : 'Offline'}"></span>
                              <strong style="font-size:1rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${inst.name}</strong>
                            </div>
                            <span class="muted" style="font-size:0.76rem;display:block;margin-top:0.15rem;">${inst.subdomain_url || 'Sin subdominio'} • ${inst.plan_name} ($${inst.plan_price_usd}/mes)</span>
                          </div>
                          ${statusBadge}
                        </div>

                        <div>
                          <div style="display:flex;justify-content:space-between;font-size:0.78rem;">
                            <span><strong>${fmtBytes(inst.used_bytes)}</strong> usados</span>
                            <span class="muted">Cuota: <strong>${inst.storage_quota_gb} GB</strong> (${inst.percent_used}%)</span>
                          </div>
                          <div class="pool-bar" style="height:8px;margin:0.35rem 0 0;">
                            <div class="pool-bar-used" style="width:${Math.max(inst.percent_used, inst.used_bytes > 0 ? 2 : 0)}%;background:${inst.percent_used >= 90 ? 'var(--danger)' : inst.percent_used >= 75 ? 'var(--warning)' : 'var(--accent)'};"></div>
                          </div>
                        </div>

                        <div class="mini-stats">
                          <div class="mini-stat"><span class="muted">Inicio</span><strong>${fmtDate(inst.plan_start_date)}</strong></div>
                          <div class="mini-stat"><span class="muted">Vence</span><strong>${fmtDate(inst.plan_renewal_date)}</strong></div>
                          <div class="mini-stat"><span class="muted">Chats / Msgs</span><strong>${counts.conversations ?? 0} / ${counts.messages ?? 0}</strong></div>
                        </div>

                        <div style="display:flex;gap:0.45rem;flex-wrap:wrap;margin-top:auto;">
                          <button type="button" class="btn btn-primary btn-sm js-open-god" data-id="${inst.id}" style="flex:1;">Modo Dios Remoto</button>
                          <button type="button" class="btn btn-sm js-quick-sso" data-id="${inst.id}">Entrar</button>
                          <button type="button" class="btn btn-sm ${inst.plan_status === 'suspended' ? '' : 'btn-danger'} js-quick-suspend" data-id="${inst.id}" data-next="${inst.plan_status === 'suspended' ? 'active' : 'suspended'}">
                            ${inst.plan_status === 'suspended' ? 'Reactivar' : 'Suspender'}
                          </button>
                        </div>
                      </article>
                    `;
                  })
                  .join('')}
              </div>`
        }
      </section>
    </div>
    ${renderModal()}
  `;

  bindEvents();
}

async function openRemoteFiles(id) {
  state.loadingFiles = true;
  state.remoteFiles = [];
  render();
  try {
    const res = await api(`/api/master/instances/${id}/files`);
    state.remoteFiles = res.files || [];
  } catch (err) {
    toast('Aviso', err.message, 'danger');
  } finally {
    state.loadingFiles = false;
    render();
  }
}

function bindEvents() {
  document.getElementById('btn-toggle-theme')?.addEventListener('click', () => {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    localStorage.setItem('master_panel_theme', state.theme);
    document.documentElement.setAttribute('data-theme', state.theme);
    render();
  });

  document.getElementById('btn-logout')?.addEventListener('click', () => {
    state.token = '';
    localStorage.removeItem('master_panel_token');
    if (state.sse) state.sse.close();
    render();
  });

  document.getElementById('btn-refresh-all')?.addEventListener('click', loadOverview);
  document.getElementById('btn-open-pool')?.addEventListener('click', () => {
    state.modal = 'pool-settings';
    render();
  });
  const openNew = () => {
    state.modal = 'new-instance';
    render();
  };
  document.getElementById('btn-open-new')?.addEventListener('click', openNew);
  document.getElementById('btn-empty-new')?.addEventListener('click', openNew);

  const closeModal = () => {
    state.modal = null;
    render();
  };
  document.getElementById('btn-close-modal')?.addEventListener('click', closeModal);
  document.getElementById('btn-cancel-modal')?.addEventListener('click', closeModal);
  document.getElementById('modal-backdrop')?.addEventListener('click', (e) => {
    if (e.target.id === 'modal-backdrop') closeModal();
  });

  document.querySelectorAll('.js-open-god').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedInstanceId = Number(btn.getAttribute('data-id'));
      state.godTab = 'diagnostico';
      state.modal = 'god-mode';
      render();
    });
  });

  document.querySelectorAll('.js-quick-suspend').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = Number(btn.getAttribute('data-id'));
      const next = btn.getAttribute('data-next');
      try {
        const res = await api(`/api/master/instances/${id}`, {
          method: 'PUT',
          body: JSON.stringify({ plan_status: next }),
        });
        state.overview = res.overview;
        toast(
          next === 'suspended' ? 'Cuenta Suspendida' : 'Cuenta Reactivada',
          res.pushedLive
            ? 'Sincronizado en tiempo real con el CRM del cliente.'
            : 'Guardado (se aplicará en el próximo latido del agente).',
          'success'
        );
        render();
      } catch (err) {
        toast('Error', err.message, 'danger');
      }
    });
  });

  const triggerSso = async (id) => {
    try {
      const res = await api(`/api/master/instances/${id}/sso`, { method: 'POST' });
      window.open(res.ssoUrl, '_blank', 'noopener,noreferrer');
    } catch (err) {
      toast('Error SSO', err.message, 'danger');
    }
  };

  document.querySelectorAll('.js-quick-sso').forEach((btn) => {
    btn.addEventListener('click', () => triggerSso(Number(btn.getAttribute('data-id'))));
  });
  document.getElementById('btn-god-sso')?.addEventListener('click', () => {
    if (state.selectedInstanceId) triggerSso(state.selectedInstanceId);
  });

  document.getElementById('btn-god-backup')?.addEventListener('click', async () => {
    if (!state.selectedInstanceId) return;
    try {
      toast('Generando Backup', 'Descargando respaldo desde la instancia cliente...', 'info');
      const resp = await fetch(`/api/master/instances/${state.selectedInstanceId}/backup`, {
        headers: { Authorization: `Bearer ${state.token}` },
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `backup-crm-${state.selectedInstanceId}-${Date.now()}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast('Backup Listo', 'Respaldo descargado correctamente.', 'success');
    } catch (err) {
      toast('Error Backup', err.message, 'danger');
    }
  });

  // Tabs Modo Dios Remoto
  document.querySelectorAll('.js-gm-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.godTab = btn.getAttribute('data-tab');
      if (state.godTab === 'archivos' && state.selectedInstanceId) {
        openRemoteFiles(state.selectedInstanceId);
      } else {
        render();
      }
    });
  });

  // Crear nueva instancia
  document.getElementById('form-new-instance')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const res = await api('/api/master/instances', {
        method: 'POST',
        body: JSON.stringify({
          name: document.getElementById('ni-name').value.trim(),
          subdomain_url: document.getElementById('ni-url').value.trim(),
          plan_name: document.getElementById('ni-plan').value.trim(),
          plan_price_usd: Number(document.getElementById('ni-price').value || 19),
          plan_start_date: document.getElementById('ni-start').value,
          plan_renewal_date: document.getElementById('ni-renewal').value,
          storage_quota_gb: Number(document.getElementById('ni-quota').value || 3),
          storage_extra_price_usd: Number(document.getElementById('ni-extra').value || 2),
        }),
      });
      state.overview = res.overview;
      state.selectedInstanceId = res.instance.id;
      state.godTab = 'conexion';
      state.modal = 'god-mode';
      toast('Instancia Creada', 'Copia el bloque .env para conectarla en tiempo real.', 'success');
      render();
    } catch (err) {
      toast('Error', err.message, 'danger');
    }
  });

  // Guardar Pool Global R2
  document.getElementById('form-pool-settings')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      state.overview = await api('/api/master/settings', {
        method: 'PUT',
        body: JSON.stringify({
          global_pool_gb: Number(document.getElementById('ps-pool-gb').value || 10),
          default_quota_gb: Number(document.getElementById('ps-default-gb').value || 3),
          panel_domain: document.getElementById('ps-domain').value.trim(),
          support_whatsapp: document.getElementById('ps-wa').value.trim(),
          r2_account_id: document.getElementById('ps-r2-acc').value.trim(),
          r2_bucket_name: document.getElementById('ps-r2-bucket').value.trim(),
          r2_access_key_id: document.getElementById('ps-r2-key').value.trim(),
          r2_secret_access_key: document.getElementById('ps-r2-secret').value.trim(),
          r2_public_url: document.getElementById('ps-r2-pub').value.trim(),
          latest_version: document.getElementById('ps-latest-ver').value.trim(),
          release_notes: document.getElementById('ps-release-notes').value.trim(),
        }),
      });
      state.modal = null;
      toast('Pool Global Guardado', 'Las credenciales R2 se sincronizarán automáticamente con cada CRM.', 'success');
      render();
    } catch (err) {
      toast('Error', err.message, 'danger');
    }
  });

  // Presets cuota
  document.querySelectorAll('.js-gp-preset').forEach((b) => {
    b.addEventListener('click', () => {
      document.getElementById('gp-quota').value = b.getAttribute('data-gb');
    });
  });
  document.querySelectorAll('.js-gp-add').forEach((b) => {
    b.addEventListener('click', () => {
      const inp = document.getElementById('gp-quota');
      inp.value = String((Number(inp.value || 0) + Number(b.getAttribute('data-add') || 0)).toFixed(1));
    });
  });

  // Guardar plan y cuota remota
  document.getElementById('form-god-plan')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!state.selectedInstanceId) return;
    try {
      const res = await api(`/api/master/instances/${state.selectedInstanceId}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: document.getElementById('gp-name').value.trim(),
          subdomain_url: document.getElementById('gp-url').value.trim(),
          plan_name: document.getElementById('gp-plan').value.trim(),
          plan_price_usd: Number(document.getElementById('gp-price').value || 0),
          plan_status: document.getElementById('gp-status').value,
          storage_quota_gb: Number(document.getElementById('gp-quota').value || 3),
          plan_start_date: document.getElementById('gp-start').value,
          plan_renewal_date: document.getElementById('gp-renewal').value,
        }),
      });
      state.overview = res.overview;
      toast(
        'Plan Actualizado',
        res.pushedLive
          ? 'Aplicado en tiempo real en el CRM del cliente.'
          : 'Guardado y encolado para el próximo latido del agente.',
        'success'
      );
      render();
    } catch (err) {
      toast('Error', err.message, 'danger');
    }
  });

  // Limpieza remota
  document.querySelectorAll('.js-remote-cleanup').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!state.selectedInstanceId) return;
      const all = btn.getAttribute('data-all') === 'true';
      const days = btn.getAttribute('data-days');
      if (!confirm(all ? '¿Vaciar TODOS los archivos de esta instancia?' : `¿Eliminar archivos > ${days} días?`)) return;
      try {
        const res = await api(`/api/master/instances/${state.selectedInstanceId}/cleanup`, {
          method: 'POST',
          body: JSON.stringify(all ? { all: true } : { olderThanDays: Number(days) }),
        });
        toast('Limpieza', res.message || `Eliminados ${res.deletedCount || 0} archivos.`, 'success');
        openRemoteFiles(state.selectedInstanceId);
      } catch (err) {
        toast('Error', err.message, 'danger');
      }
    });
  });

  document.querySelectorAll('.js-remote-del-file').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!state.selectedInstanceId) return;
      const fid = Number(btn.getAttribute('data-file-id'));
      try {
        await api(`/api/master/instances/${state.selectedInstanceId}/files/${fid}`, { method: 'DELETE' });
        toast('Archivo Eliminado', 'Se liberó espacio en el cliente.', 'success');
        openRemoteFiles(state.selectedInstanceId);
      } catch (err) {
        toast('Error', err.message, 'danger');
      }
    });
  });

  document.getElementById('btn-copy-pairing-key')?.addEventListener('click', async () => {
    const txt = document.getElementById('pairing-key-box')?.textContent || '';
    await navigator.clipboard.writeText(txt);
    toast('Llave API Copiada', 'Pégala en Configuración → 6. Actualización del CRM cliente.', 'success');
  });

  document.getElementById('btn-copy-env')?.addEventListener('click', async () => {
    const txt = document.getElementById('env-snippet-box')?.textContent || '';
    await navigator.clipboard.writeText(txt);
    toast('Copiado', 'Variables .env copiadas al portapapeles.', 'success');
  });

  document.getElementById('btn-delete-instance')?.addEventListener('click', async () => {
    if (!state.selectedInstanceId) return;
    if (!confirm('¿Quitar esta instancia del Panel Maestro?')) return;
    try {
      const res = await api(`/api/master/instances/${state.selectedInstanceId}`, { method: 'DELETE' });
      state.overview = res.overview;
      state.modal = null;
      toast('Eliminada', 'Instancia removida del Panel Maestro.', 'success');
      render();
    } catch (err) {
      toast('Error', err.message, 'danger');
    }
  });
}

function render() {
  if (!state.token) {
    renderLogin();
    return;
  }
  if (!state.overview) {
    root.innerHTML = `<div class="login-wrap"><div class="card">Cargando Panel Maestro...</div></div>`;
    return;
  }
  renderDashboard();
}

(async function init() {
  render();
  if (state.token) {
    connectSSE();
    try {
      await loadOverview();
    } catch {
      render();
    }
  }
})();
