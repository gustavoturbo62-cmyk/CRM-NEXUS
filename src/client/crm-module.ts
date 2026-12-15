import { CrmStageItem, CrmDealItem, CrmContactItem, CrmTicketItem, UserItem } from './types';
import { svgIcon } from './icons';
import {
  formatSystemCurrency,
  showSystemToast,
  showSystemConfirmModal,
  showSystemFormModal,
  renderGlobalDataTable,
} from './theme-engine';

export interface CrmModuleState {
  activeSubTab: 'pipeline' | 'contacts';
  pipelineView: 'kanban' | 'table';
  stages: CrmStageItem[];
  deals: CrmDealItem[];
  contacts: CrmContactItem[];
  users: UserItem[];
  searchQuery: string;
  stageFilter: string;
  selectedContactId: number | null;
  contact360Tab: 'activity' | 'deals' | 'tickets';
  contact360Data: {
    contact: CrmContactItem;
    deals: CrmDealItem[];
    tickets: CrmTicketItem[];
  } | null;
  loading: boolean;
}

export function createInitialCrmState(): CrmModuleState {
  return {
    activeSubTab: 'pipeline',
    pipelineView: 'kanban',
    stages: [],
    deals: [],
    contacts: [],
    users: [],
    searchQuery: '',
    stageFilter: 'all',
    selectedContactId: null,
    contact360Tab: 'activity',
    contact360Data: null,
    loading: false,
  };
}

function escapeHtml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export function renderCrmModuleHtml(crm: CrmModuleState, currency: string, canEdit: boolean): string {
  const q = crm.searchQuery.trim().toLowerCase();
  const filteredDeals = crm.deals.filter((d) => {
    const matchStage = crm.stageFilter === 'all' || String(d.stage_id) === crm.stageFilter;
    const matchQ =
      !q ||
      d.title.toLowerCase().includes(q) ||
      String(d.contact_name || '').toLowerCase().includes(q) ||
      String(d.contact_company || '').toLowerCase().includes(q);
    return matchStage && matchQ;
  });

  const filteredContacts = crm.contacts.filter((c) => {
    if (!q) return true;
    return (
      c.full_name.toLowerCase().includes(q) ||
      c.company.toLowerCase().includes(q) ||
      c.email.toLowerCase().includes(q) ||
      c.phone.toLowerCase().includes(q)
    );
  });

  return `
    <div class="cx-page-wrap">
      <!-- Barra de sub-navegación CRM con Tabs M3 oficiales (.tabs-bar / .tab-btn) -->
      <div class="cx-module-toolbar">
        <div class="tabs-bar cx-tabs-compact" role="tablist">
          <button type="button" role="tab" aria-selected="${crm.activeSubTab === 'pipeline'}" class="tab-btn ${crm.activeSubTab === 'pipeline' ? 'active' : ''} js-crm-subtab" data-tab="pipeline">
            ${svgIcon('kanban', 15)}
            <span>Pipeline de Ventas</span>
            <span class="badge">${crm.deals.length}</span>
          </button>
          <button type="button" role="tab" aria-selected="${crm.activeSubTab === 'contacts'}" class="tab-btn ${crm.activeSubTab === 'contacts' ? 'active' : ''} js-crm-subtab" data-tab="contacts">
            ${svgIcon('users', 15)}
            <span>Contactos 360</span>
            <span class="badge">${crm.contacts.length}</span>
          </button>
        </div>

        <div class="cx-toolbar-actions">
          <div class="cx-search-box">
            ${svgIcon('search', 14)}
            <input type="text" id="crm-search-input" class="form-control cx-search-input" placeholder="Buscar lead, empresa o contacto..." value="${escapeHtml(crm.searchQuery)}" />
          </div>

          ${
            crm.activeSubTab === 'pipeline'
              ? `
                <select id="crm-stage-filter" class="form-select cx-select-sm">
                  <option value="all">Todas las etapas</option>
                  ${crm.stages
                    .map(
                      (st) =>
                        `<option value="${st.id}" ${crm.stageFilter === String(st.id) ? 'selected' : ''}>${escapeHtml(st.name)}</option>`
                    )
                    .join('')}
                </select>
                <div class="tabs-bar cx-tabs-compact">
                  <button type="button" class="tab-btn ${crm.pipelineView === 'kanban' ? 'active' : ''} js-crm-view" data-view="kanban" title="Vista Kanban">
                    ${svgIcon('kanban', 14)}
                  </button>
                  <button type="button" class="tab-btn ${crm.pipelineView === 'table' ? 'active' : ''} js-crm-view" data-view="table" title="Vista Tabla">
                    ${svgIcon('table', 14)}
                  </button>
                </div>
                ${
                  canEdit
                    ? `<button type="button" class="btn btn-primary btn-sm js-crm-new-deal">
                        ${svgIcon('plus', 14)}
                        <span>Nuevo Lead</span>
                      </button>`
                    : ''
                }
              `
              : `
                ${
                  canEdit
                    ? `<button type="button" class="btn btn-primary btn-sm js-crm-new-contact">
                        ${svgIcon('plus', 14)}
                        <span>Nuevo Contacto</span>
                      </button>`
                    : ''
                }
              `
          }
        </div>
      </div>

      <!-- Contenido principal -->
      ${
        crm.activeSubTab === 'pipeline'
          ? crm.pipelineView === 'kanban'
            ? `
            <div class="cx-kanban-board">
              ${crm.stages
                .map((stage) => {
                  const stageDeals = filteredDeals.filter((d) => Number(d.stage_id) === Number(stage.id));
                  const stageSum = stageDeals.reduce((acc, d) => acc + Number(d.amount || 0), 0);
                  return `
                    <div class="cx-kanban-col" data-stage-id="${stage.id}">
                      <div class="cx-kanban-col-head">
                        <div class="cx-kanban-col-title">
                          <span class="cx-kanban-stage-pill" style="background:${stage.color}18;color:${stage.color};border-color:${stage.color}40;">
                            <span class="cx-stage-dot" style="background:${stage.color};"></span>
                            ${escapeHtml(stage.name)}
                          </span>
                          <span class="cx-kanban-count">${stageDeals.length}</span>
                        </div>
                        <span class="cx-kanban-sum">${formatSystemCurrency(stageSum, currency)}</span>
                      </div>

                      <div class="cx-kanban-cards js-kanban-dropzone" data-stage-id="${stage.id}">
                        ${
                          stageDeals.length === 0
                            ? `<div class="cx-kanban-empty">Arrastra leads aquí</div>`
                            : stageDeals
                                .map(
                                  (deal) => `
                                  <div class="cx-deal-card" draggable="${canEdit ? 'true' : 'false'}" data-deal-id="${deal.id}">
                                    <div class="cx-deal-card-top">
                                      <strong>${escapeHtml(deal.title)}</strong>
                                      ${
                                        canEdit
                                          ? `<button type="button" class="cx-icon-mini js-crm-delete-deal" data-deal-id="${deal.id}" title="Eliminar">${svgIcon('trash', 13)}</button>`
                                          : ''
                                      }
                                    </div>
                                    <div class="cx-deal-metrics">
                                      <div>
                                        <span>Monto</span>
                                        <strong>${formatSystemCurrency(Number(deal.amount || 0), currency)}</strong>
                                      </div>
                                      <div>
                                        <span>Cierre</span>
                                        <strong>${escapeHtml(deal.close_date || 'Sin fecha')}</strong>
                                      </div>
                                    </div>
                                    <div class="cx-deal-footer">
                                      <button type="button" class="cx-deal-contact-btn js-crm-open-contact" data-contact-id="${deal.contact_id || ''}">
                                        ${svgIcon('user', 13)}
                                        <span>${escapeHtml(deal.contact_name || 'Sin contacto')}</span>
                                      </button>
                                      ${
                                        canEdit
                                          ? `<select class="cx-deal-stage-select js-deal-move-select" data-deal-id="${deal.id}" title="Mover etapa">
                                              ${crm.stages
                                                .map(
                                                  (s2) =>
                                                    `<option value="${s2.id}" ${Number(s2.id) === Number(deal.stage_id) ? 'selected' : ''}>${escapeHtml(s2.name)}</option>`
                                                )
                                                .join('')}
                                            </select>`
                                          : ''
                                      }
                                    </div>
                                  </div>
                                `
                                )
                                .join('')
                        }
                      </div>
                    </div>
                  `;
                })
                .join('')}
            </div>
            `
            : `
            <div class="crm-widget">
              ${renderGlobalDataTable<CrmDealItem>({
                ariaLabel: 'Tabla de oportunidades CRM',
                rows: filteredDeals,
                columns: [
                  { key: 'title', label: 'Oportunidad', render: (d) => `<strong>${escapeHtml(d.title)}</strong>` },
                  {
                    key: 'stage',
                    label: 'Etapa',
                    render: (d) => {
                      const st = crm.stages.find((s) => s.id === d.stage_id);
                      return `<span class="cx-kanban-stage-pill" style="background:${st?.color || '#6366f1'}18;color:${st?.color || '#6366f1'};">${escapeHtml(st?.name || 'Etapa')}</span>`;
                    },
                  },
                  {
                    key: 'amount',
                    label: 'Monto',
                    render: (d) => `<strong>${formatSystemCurrency(Number(d.amount || 0), currency)}</strong>`,
                  },
                  { key: 'contact', label: 'Contacto', render: (d) => escapeHtml(d.contact_name || '—') },
                  { key: 'close_date', label: 'Fecha Cierre', render: (d) => escapeHtml(d.close_date || '—') },
                  { key: 'assigned', label: 'Responsable', render: (d) => escapeHtml(d.assigned_name || '—') },
                ],
              })}
            </div>
            `
          : `
          <!-- Vista Contactos 360 -->
          <div class="cx-contacts-layout">
            <div class="crm-widget" style="flex:1;min-width:0;">
              ${renderGlobalDataTable<CrmContactItem>({
                ariaLabel: 'Tabla de contactos CRM',
                rows: filteredContacts,
                columns: [
                  {
                    key: 'full_name',
                    label: 'Contacto',
                    render: (c) => `
                      <button type="button" class="cx-link-btn js-crm-open-contact" data-contact-id="${c.id}">
                        <strong>${escapeHtml(c.full_name)}</strong>
                        ${c.company ? `<span class="cx-muted-sub">${escapeHtml(c.company)}</span>` : ''}
                      </button>
                    `,
                  },
                  { key: 'phone', label: 'Teléfono', render: (c) => escapeHtml(c.phone || '—') },
                  { key: 'email', label: 'Correo', render: (c) => escapeHtml(c.email || '—') },
                  { key: 'job_position', label: 'Cargo', render: (c) => escapeHtml(c.job_position || '—') },
                  { key: 'country', label: 'País', render: (c) => escapeHtml(c.country || '—') },
                  {
                    key: 'actions',
                    label: 'Ficha 360',
                    isActions: true,
                    render: (c) => `
                      <button type="button" class="btn btn-secondary btn-sm js-crm-open-contact" data-contact-id="${c.id}">
                        ${svgIcon('eye', 13)}
                        <span>Ver 360</span>
                      </button>
                    `,
                  },
                ],
              })}
            </div>

            ${
              crm.contact360Data
                ? renderContact360DrawerHtml(crm.contact360Data, crm.contact360Tab, currency, canEdit)
                : ''
            }
          </div>
          `
      }

      ${
        crm.activeSubTab === 'pipeline' && crm.contact360Data
          ? `<div class="cx-drawer-overlay">${renderContact360DrawerHtml(crm.contact360Data, crm.contact360Tab, currency, canEdit)}</div>`
          : ''
      }
    </div>
  `;
}

function renderContact360DrawerHtml(
  data: NonNullable<CrmModuleState['contact360Data']>,
  activeTab: CrmModuleState['contact360Tab'],
  currency: string,
  canEdit: boolean
): string {
  const c = data.contact;
  return `
    <aside class="cx-contact360-panel">
      <div class="cx-contact360-head">
        <div>
          <span class="cx-badge-soft">${c.contact_type === 'company' ? 'Empresa' : 'Individual'}</span>
          <h3>${escapeHtml(c.full_name)}</h3>
          <p>${escapeHtml(c.company || 'Sin empresa')} • ${escapeHtml(c.phone || c.email || 'Sin datos')}</p>
        </div>
        <button type="button" class="btn btn-secondary btn-sm js-crm-close-360">${svgIcon('close', 14)}</button>
      </div>

      <div class="tabs-bar cx-tabs-compact" role="tablist">
        <button type="button" role="tab" aria-selected="${activeTab === 'activity'}" class="tab-btn ${activeTab === 'activity' ? 'active' : ''} js-crm-360-tab" data-tab="activity">
          ${svgIcon('user', 13)} Detalle
        </button>
        <button type="button" role="tab" aria-selected="${activeTab === 'deals'}" class="tab-btn ${activeTab === 'deals' ? 'active' : ''} js-crm-360-tab" data-tab="deals">
          ${svgIcon('kanban', 13)} Deals (${data.deals.length})
        </button>
        <button type="button" role="tab" aria-selected="${activeTab === 'tickets'}" class="tab-btn ${activeTab === 'tickets' ? 'active' : ''} js-crm-360-tab" data-tab="tickets">
          ${svgIcon('ticket', 13)} Tickets (${data.tickets.length})
        </button>
      </div>

      <div class="cx-360-body">
        ${
          activeTab === 'activity'
            ? `
            <div class="cx-360-grid">
              <div><span>Correo</span><strong>${escapeHtml(c.email || '—')}</strong></div>
              <div><span>Teléfono</span><strong>${escapeHtml(c.phone || '—')}</strong></div>
              <div><span>Cargo</span><strong>${escapeHtml(c.job_position || '—')}</strong></div>
              <div><span>RUC / Tax ID</span><strong>${escapeHtml(c.tax_id || '—')}</strong></div>
              <div><span>País</span><strong>${escapeHtml(c.country || '—')}</strong></div>
              <div><span>Idioma</span><strong>${escapeHtml(c.language || 'Español')}</strong></div>
            </div>
            <div class="form-group" style="margin-top:0.85rem;">
              <label class="form-label">Nota Interna del Contacto</label>
              <textarea id="crm-360-note-input" class="form-control" rows="3" ${canEdit ? '' : 'disabled'}>${escapeHtml(c.internal_note || '')}</textarea>
            </div>
            ${
              canEdit
                ? `<button type="button" class="btn btn-primary btn-sm js-crm-save-360-note" data-contact-id="${c.id}">
                    ${svgIcon('save', 13)} Guardar Nota
                  </button>`
                : ''
            }
            `
            : activeTab === 'deals'
            ? data.deals.length === 0
              ? `<div class="cx-empty-mini">Este contacto aún no tiene oportunidades registradas.</div>`
              : data.deals
                  .map(
                    (d) => `
                  <div class="cx-360-mini-card">
                    <strong>${escapeHtml(d.title)}</strong>
                    <div class="cx-360-mini-meta">
                      <span>${escapeHtml(d.stage_name || 'Etapa')}</span>
                      <strong>${formatSystemCurrency(Number(d.amount || 0), currency)}</strong>
                    </div>
                  </div>
                `
                  )
                  .join('')
            : data.tickets.length === 0
            ? `<div class="cx-empty-mini">Este contacto no tiene tickets registrados.</div>`
            : data.tickets
                .map(
                  (t) => `
                <div class="cx-360-mini-card">
                  <div style="display:flex;justify-content:space-between;align-items:center;">
                    <strong>${escapeHtml(t.ticket_code)} • ${escapeHtml(t.subject)}</strong>
                    <span class="cx-prio-pill is-${escapeHtml(t.priority)}">${escapeHtml(t.priority)}</span>
                  </div>
                  <div class="cx-360-mini-meta">
                    <span>Estado: ${escapeHtml(t.status)}</span>
                    <span>${escapeHtml(t.category)}</span>
                  </div>
                </div>
              `
                )
                .join('')
        }
      </div>
    </aside>
  `;
}

export function bindCrmModuleEvents(
  crm: CrmModuleState,
  apiFetch: <T>(url: string, opts?: RequestInit) => Promise<T>,
  rerender: () => void,
  reloadCrm: () => Promise<void>
): void {
  document.querySelectorAll('.js-crm-subtab').forEach((btn) => {
    btn.addEventListener('click', () => {
      crm.activeSubTab = (btn.getAttribute('data-tab') as 'pipeline' | 'contacts') || 'pipeline';
      rerender();
    });
  });

  document.querySelectorAll('.js-crm-view').forEach((btn) => {
    btn.addEventListener('click', () => {
      crm.pipelineView = (btn.getAttribute('data-view') as 'kanban' | 'table') || 'kanban';
      rerender();
    });
  });

  document.getElementById('crm-search-input')?.addEventListener('input', (e) => {
    crm.searchQuery = (e.target as HTMLInputElement).value;
    rerender();
  });

  document.getElementById('crm-stage-filter')?.addEventListener('change', (e) => {
    crm.stageFilter = (e.target as HTMLSelectElement).value;
    rerender();
  });

  // Drag & Drop en Kanban
  let draggedDealId: number | null = null;
  document.querySelectorAll('.cx-deal-card[draggable="true"]').forEach((card) => {
    card.addEventListener('dragstart', () => {
      draggedDealId = Number(card.getAttribute('data-deal-id'));
      card.classList.add('is-dragging');
    });
    card.addEventListener('dragend', () => {
      card.classList.remove('is-dragging');
      draggedDealId = null;
    });
  });

  document.querySelectorAll('.js-kanban-dropzone').forEach((zone) => {
    zone.addEventListener('dragover', (e) => {
      e.preventDefault();
      zone.classList.add('is-drag-over');
    });
    zone.addEventListener('dragleave', () => zone.classList.remove('is-drag-over'));
    zone.addEventListener('drop', async (e) => {
      e.preventDefault();
      zone.classList.remove('is-drag-over');
      const targetStageId = Number(zone.getAttribute('data-stage-id'));
      if (!draggedDealId || !targetStageId) return;
      try {
        await apiFetch(`/api/crm/deals/${draggedDealId}`, {
          method: 'PUT',
          body: JSON.stringify({ stage_id: targetStageId }),
        });
        await reloadCrm();
        showSystemToast('Lead movido', 'Se actualizó la etapa en el pipeline.', 'success');
      } catch (err) {
        showSystemToast('Error', (err as Error).message, 'danger');
      }
    });
  });

  // Cambio de etapa por select (ideal para móvil/touch)
  document.querySelectorAll('.js-deal-move-select').forEach((sel) => {
    sel.addEventListener('change', async () => {
      const dealId = Number(sel.getAttribute('data-deal-id'));
      const stageId = Number((sel as HTMLSelectElement).value);
      try {
        await apiFetch(`/api/crm/deals/${dealId}`, {
          method: 'PUT',
          body: JSON.stringify({ stage_id: stageId }),
        });
        await reloadCrm();
      } catch (err) {
        showSystemToast('Error', (err as Error).message, 'danger');
      }
    });
  });

  document.querySelector('.js-crm-new-deal')?.addEventListener('click', async () => {
    const form = await showSystemFormModal({
      title: 'Nueva Oportunidad / Lead',
      subtitle: 'Registra un nuevo negocio en tu pipeline Kanban',
      icon: 'kanban',
      confirmLabel: 'Crear Lead',
      fields: [
        { name: 'title', label: 'Título de la oportunidad', placeholder: 'Ej. Implementación CRM', required: true },
        {
          name: 'stage_id',
          label: 'Etapa inicial',
          type: 'select',
          value: String(crm.stages[0]?.id || ''),
          options: crm.stages.map((s) => ({ value: String(s.id), label: s.name })),
        },
        { name: 'amount', label: 'Monto estimado', type: 'number', value: '0', placeholder: '1500' },
        { name: 'close_date', label: 'Fecha estimada de cierre', type: 'date', value: new Date().toISOString().slice(0, 10) },
        {
          name: 'contact_id',
          label: 'Contacto asociado (opcional)',
          type: 'select',
          value: crm.contacts[0] ? String(crm.contacts[0].id) : '',
          options: [
            { value: '', label: 'Sin contacto específico' },
            ...crm.contacts.map((c) => ({ value: String(c.id), label: c.company ? `${c.full_name} • ${c.company}` : c.full_name })),
          ],
        },
      ],
    });
    if (!form || !form.title) return;
    try {
      await apiFetch('/api/crm/deals', {
        method: 'POST',
        body: JSON.stringify({
          title: form.title,
          amount: Number(form.amount || 0),
          close_date: form.close_date || '',
          stage_id: Number(form.stage_id) || crm.stages[0]?.id,
          contact_id: form.contact_id ? Number(form.contact_id) : null,
        }),
      });
      await reloadCrm();
      showSystemToast('Lead creado', `Se añadió "${form.title}" al pipeline.`, 'success');
    } catch (err) {
      showSystemToast('Error', (err as Error).message, 'danger');
    }
  });

  document.querySelectorAll('.js-crm-delete-deal').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const id = Number(btn.getAttribute('data-deal-id'));
      const ok = await showSystemConfirmModal({
        title: 'Eliminar Oportunidad',
        description: '¿Seguro que deseas eliminar esta oportunidad del pipeline?',
        confirmLabel: 'Eliminar',
        cancelLabel: 'Cancelar',
        danger: true,
      });
      if (!ok) return;
      try {
        await apiFetch(`/api/crm/deals/${id}`, { method: 'DELETE' });
        await reloadCrm();
        showSystemToast('Eliminado', 'Oportunidad eliminada.', 'info');
      } catch (err) {
        showSystemToast('Error', (err as Error).message, 'danger');
      }
    });
  });

  document.querySelector('.js-crm-new-contact')?.addEventListener('click', async () => {
    const form = await showSystemFormModal({
      title: 'Nuevo Contacto 360',
      subtitle: 'Agrega un cliente o prospecto a tu base CRM',
      icon: 'users',
      confirmLabel: 'Crear Contacto',
      fields: [
        { name: 'full_name', label: 'Nombre completo', placeholder: 'Ej. María González', required: true },
        { name: 'company', label: 'Empresa', placeholder: 'Ej. Tech Solutions S.A.C.' },
        { name: 'phone', label: 'Teléfono / WhatsApp', type: 'tel', placeholder: '+51 999 888 777' },
        { name: 'email', label: 'Correo electrónico', type: 'email', placeholder: 'correo@empresa.com' },
        { name: 'job_position', label: 'Cargo', placeholder: 'Ej. Gerente Comercial' },
      ],
    });
    if (!form || !form.full_name) return;
    try {
      await apiFetch('/api/crm/contacts', {
        method: 'POST',
        body: JSON.stringify({
          full_name: form.full_name,
          company: form.company || '',
          phone: form.phone || '',
          email: form.email || '',
          job_position: form.job_position || '',
        }),
      });
      await reloadCrm();
      showSystemToast('Contacto creado', `Se registró a ${form.full_name}.`, 'success');
    } catch (err) {
      showSystemToast('Error', (err as Error).message, 'danger');
    }
  });

  document.querySelectorAll('.js-crm-open-contact').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = Number(btn.getAttribute('data-contact-id'));
      if (!id) return;
      try {
        const res = await apiFetch<{
          contact: CrmContactItem;
          deals: CrmDealItem[];
          tickets: CrmTicketItem[];
        }>(`/api/crm/contacts/${id}/360`);
        crm.selectedContactId = id;
        crm.contact360Data = res;
        crm.contact360Tab = 'activity';
        rerender();
      } catch (err) {
        showSystemToast('Error', (err as Error).message, 'danger');
      }
    });
  });

  document.querySelector('.js-crm-close-360')?.addEventListener('click', () => {
    crm.contact360Data = null;
    crm.selectedContactId = null;
    rerender();
  });

  document.querySelectorAll('.js-crm-360-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      crm.contact360Tab = (btn.getAttribute('data-tab') as CrmModuleState['contact360Tab']) || 'activity';
      rerender();
    });
  });

  document.querySelector('.js-crm-save-360-note')?.addEventListener('click', async (e) => {
    const id = Number((e.currentTarget as HTMLElement).getAttribute('data-contact-id'));
    const ta = document.getElementById('crm-360-note-input') as HTMLTextAreaElement | null;
    if (!id || !ta) return;
    try {
      await apiFetch(`/api/crm/contacts/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ internal_note: ta.value }),
      });
      if (crm.contact360Data) crm.contact360Data.contact.internal_note = ta.value;
      showSystemToast('Nota guardada', 'Se actualizó la nota interna del contacto.', 'success');
    } catch (err) {
      showSystemToast('Error', (err as Error).message, 'danger');
    }
  });
}
