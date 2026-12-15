import { CrmTicketItem, UserItem } from './types';
import { svgIcon, filledBrandIcon, BrandChannelName } from './icons';
import { showSystemToast, showSystemConfirmModal, showSystemFormModal } from './theme-engine';

export interface TicketsModuleState {
  tickets: CrmTicketItem[];
  users: UserItem[];
  conversations: Array<{ id: number; contact_name: string; channel: string; contact_handle: string }>;
  selectedTicketId: number | null;
  statusFilter: string;
  searchQuery: string;
  loading: boolean;
}

export function createInitialTicketsState(): TicketsModuleState {
  return {
    tickets: [],
    users: [],
    conversations: [],
    selectedTicketId: null,
    statusFilter: 'all',
    searchQuery: '',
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

const STATUS_STEPS: Array<{ key: CrmTicketItem['status']; label: string }> = [
  { key: 'open', label: 'Abierto' },
  { key: 'in_progress', label: 'En Proceso' },
  { key: 'resolved', label: 'Resuelto' },
  { key: 'closed', label: 'Cerrado' },
  { key: 'on_hold', label: 'En Espera' },
];

export function renderTicketsModuleHtml(st: TicketsModuleState, canEdit: boolean): string {
  const q = st.searchQuery.trim().toLowerCase();
  const filtered = st.tickets.filter((t) => {
    const matchStatus = st.statusFilter === 'all' || t.status === st.statusFilter;
    const matchQ =
      !q ||
      t.ticket_code.toLowerCase().includes(q) ||
      t.subject.toLowerCase().includes(q) ||
      String(t.contact_name || t.conv_contact_name || '').toLowerCase().includes(q);
    return matchStatus && matchQ;
  });

  const activeTicket =
    filtered.find((t) => t.id === st.selectedTicketId) ||
    st.tickets.find((t) => t.id === st.selectedTicketId) ||
    filtered[0] ||
    null;

  const activeIdx = activeTicket ? STATUS_STEPS.findIndex((s) => s.key === activeTicket.status) : -1;

  return `
    <div class="cx-module-shell cx-tickets-shell">
      <!-- Lista izquierda de Tickets (estilo CX Hub) -->
      <aside class="cx-ticket-list-pane">
        <div class="cx-sub-sidebar-header">
          <div style="display:flex;align-items:center;gap:0.45rem;">
            ${svgIcon('ticket', 18)}
            <strong>Tickets</strong>
            <span class="cx-tab-count">${filtered.length}</span>
          </div>
          ${
            canEdit
              ? `<button type="button" class="btn btn-primary btn-sm js-ticket-create">
                  ${svgIcon('plus', 14)}
                  <span>Nuevo</span>
                </button>`
              : ''
          }
        </div>

        <div class="cx-ticket-filters">
          <div class="cx-search-box" style="flex:1;">
            ${svgIcon('search', 14)}
            <input type="text" id="tickets-search-input" class="form-control cx-search-input" placeholder="Buscar #código o asunto..." value="${escapeHtml(st.searchQuery)}" />
          </div>
          <select id="tickets-status-filter" class="form-select cx-select-sm">
            <option value="all">Todos</option>
            ${STATUS_STEPS.map(
              (step) => `<option value="${step.key}" ${st.statusFilter === step.key ? 'selected' : ''}>${step.label}</option>`
            ).join('')}
          </select>
        </div>

        <div class="cx-ticket-cards-scroll">
          ${
            filtered.length === 0
              ? `<div class="cx-empty-mini">No hay tickets que coincidan con el filtro.</div>`
              : filtered
                  .map((t) => {
                    const isSel = activeTicket?.id === t.id;
                    const ch = (['whatsapp', 'facebook', 'instagram', 'tiktok'].includes(t.source_channel)
                      ? t.source_channel
                      : 'all') as BrandChannelName;
                    return `
                      <button type="button" class="cx-ticket-list-card ${isSel ? 'active' : ''} js-ticket-select" data-ticket-id="${t.id}">
                        <div class="cx-ticket-list-top">
                          <span class="cx-ticket-code-badge">${escapeHtml(t.ticket_code.replace('#', ''))}</span>
                          <div class="cx-ticket-list-title">
                            <strong>${escapeHtml(t.subject)}</strong>
                            <div class="cx-ticket-list-pills">
                              <span class="cx-prio-pill is-${escapeHtml(t.priority)}">${escapeHtml(t.priority)}</span>
                              <span class="cx-cat-pill">${escapeHtml(t.category)}</span>
                            </div>
                          </div>
                          <span class="cx-channel-mini is-${ch}">${filledBrandIcon(ch, 15)}</span>
                        </div>
                        <p class="cx-ticket-list-desc">${escapeHtml(t.description || 'Sin descripción')}</p>
                        <div class="cx-ticket-list-foot">
                          <span>${escapeHtml(t.contact_name || t.conv_contact_name || 'Cliente')}</span>
                          <span>${new Date(t.created_at).toLocaleDateString()}</span>
                        </div>
                      </button>
                    `;
                  })
                  .join('')
          }
        </div>
      </aside>

      <!-- Panel de Detalle del Ticket -->
      <section class="cx-ticket-detail-pane">
        ${
          !activeTicket
            ? `<div class="cx-empty-state">
                ${svgIcon('headphones', 36)}
                <h3>Helpdesk Omnicanal</h3>
                <p>Selecciona un ticket de la izquierda o crea uno nuevo desde aquí o desde cualquier chat.</p>
               </div>`
            : `
          <div class="cx-ticket-detail-head">
            <div>
              <div class="cx-ticket-detail-title">
                <span class="cx-ticket-code-lg">${escapeHtml(activeTicket.ticket_code)}</span>
                <h2>${escapeHtml(activeTicket.subject)}</h2>
              </div>
              <div class="cx-ticket-sla-row">
                <span>${svgIcon('clock', 13)} SLA límite: <strong>${activeTicket.sla_due_at ? new Date(activeTicket.sla_due_at).toLocaleString() : '24h'}</strong></span>
                <span>Creado por: <strong>${escapeHtml(activeTicket.created_by_name)}</strong></span>
              </div>
            </div>

            <div class="cx-ticket-head-actions">
              ${
                activeTicket.conversation_id
                  ? `<button type="button" class="btn btn-secondary btn-sm js-ticket-open-chat" data-conv-id="${activeTicket.conversation_id}">
                      ${svgIcon('messageSquare', 14)}
                      <span>Ir al Chat</span>
                    </button>`
                  : ''
              }
              ${
                canEdit && activeTicket.status !== 'resolved'
                  ? `<button type="button" class="btn btn-primary btn-sm js-ticket-mark-solved" data-ticket-id="${activeTicket.id}">
                      ${svgIcon('checkCircle', 14)}
                      <span>Marcar Resuelto</span>
                    </button>`
                  : ''
              }
              ${
                canEdit
                  ? `<button type="button" class="btn btn-danger btn-sm js-ticket-delete" data-ticket-id="${activeTicket.id}" title="Eliminar ticket">
                      ${svgIcon('trash', 14)}
                    </button>`
                  : ''
              }
            </div>
          </div>

          <!-- Barra de Progreso Horizontal de Estados (Stepper CX Hub) -->
          <div class="cx-ticket-stepper">
            ${STATUS_STEPS.map((step, idx) => {
              const isCurrent = activeTicket.status === step.key;
              const isDone = activeIdx > idx && activeTicket.status !== 'on_hold';
              return `
                <button
                  type="button"
                  class="cx-step-item ${isCurrent ? 'is-current' : ''} ${isDone ? 'is-done' : ''} js-ticket-set-status"
                  data-ticket-id="${activeTicket.id}"
                  data-status="${step.key}"
                  ${canEdit ? '' : 'disabled'}
                >
                  ${isDone ? svgIcon('checkCircle', 14) : ''}
                  <span>${step.label}</span>
                </button>
              `;
            }).join('')}
          </div>

          <!-- Tarjeta de Detalles (Campos M3) -->
          <div class="crm-widget" style="margin-bottom:1rem;">
            <div class="cx-ticket-info-grid">
              <div class="form-group">
                <label class="form-label">Asignado a</label>
                <select id="ticket-assign-select" class="form-select" data-ticket-id="${activeTicket.id}" ${canEdit ? '' : 'disabled'}>
                  <option value="">Sin asignar</option>
                  ${st.users
                    .map(
                      (u) =>
                        `<option value="${u.id}" ${Number(activeTicket.assigned_user_id) === u.id ? 'selected' : ''}>${escapeHtml(u.full_name)}</option>`
                    )
                    .join('')}
                </select>
              </div>
              <div class="form-group">
                <label class="form-label">Prioridad</label>
                <select id="ticket-priority-select" class="form-select" data-ticket-id="${activeTicket.id}" ${canEdit ? '' : 'disabled'}>
                  <option value="low" ${activeTicket.priority === 'low' ? 'selected' : ''}>Baja</option>
                  <option value="medium" ${activeTicket.priority === 'medium' ? 'selected' : ''}>Media</option>
                  <option value="high" ${activeTicket.priority === 'high' ? 'selected' : ''}>Alta</option>
                  <option value="critical" ${activeTicket.priority === 'critical' ? 'selected' : ''}>Crítica</option>
                </select>
              </div>
              <div class="form-group">
                <label class="form-label">Categoría</label>
                <input type="text" id="ticket-category-input" class="form-control" value="${escapeHtml(activeTicket.category)}" ${canEdit ? '' : 'disabled'} />
              </div>
              <div class="form-group">
                <label class="form-label">Canal de Origen</label>
                <input type="text" class="form-control" value="${escapeHtml(activeTicket.source_channel)}" disabled />
              </div>
            </div>

            <div class="form-group" style="margin-top:0.85rem;">
              <label class="form-label">Descripción del Caso</label>
              <textarea id="ticket-desc-input" class="form-control" rows="4" ${canEdit ? '' : 'disabled'}>${escapeHtml(activeTicket.description)}</textarea>
            </div>

            ${
              canEdit
                ? `<div style="display:flex;justify-content:flex-end;margin-top:0.75rem;">
                    <button type="button" class="btn btn-primary btn-sm js-ticket-save-details" data-ticket-id="${activeTicket.id}">
                      ${svgIcon('save', 14)}
                      <span>Guardar Cambios</span>
                    </button>
                   </div>`
                : ''
            }
          </div>
        `
        }
      </section>
    </div>
  `;
}

export function bindTicketsModuleEvents(
  st: TicketsModuleState,
  apiFetch: <T>(url: string, opts?: RequestInit) => Promise<T>,
  rerender: () => void,
  reloadTickets: () => Promise<void>,
  openConversationInInbox: (convId: number) => void
): void {
  document.getElementById('tickets-search-input')?.addEventListener('input', (e) => {
    st.searchQuery = (e.target as HTMLInputElement).value;
    rerender();
  });

  document.getElementById('tickets-status-filter')?.addEventListener('change', (e) => {
    st.statusFilter = (e.target as HTMLSelectElement).value;
    rerender();
  });

  document.querySelectorAll('.js-ticket-select').forEach((btn) => {
    btn.addEventListener('click', () => {
      st.selectedTicketId = Number(btn.getAttribute('data-ticket-id'));
      rerender();
    });
  });

  document.querySelector('.js-ticket-create')?.addEventListener('click', async () => {
    const form = await showSystemFormModal({
      title: 'Nuevo Ticket de Soporte',
      subtitle: 'Registra un caso con seguimiento de SLA y prioridad',
      icon: 'ticket',
      confirmLabel: 'Crear Ticket',
      fields: [
        { name: 'subject', label: 'Asunto del ticket', placeholder: 'Ej. Error al acceder al documento', required: true },
        { name: 'category', label: 'Categoría', value: 'Soporte', placeholder: 'Soporte, Facturación, Ventas...' },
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
        { name: 'description', label: 'Descripción del caso', type: 'textarea', placeholder: 'Detalla la solicitud del cliente...' },
      ],
    });
    if (!form || !form.subject) return;
    try {
      const res = await apiFetch<{ ticket: CrmTicketItem }>('/api/tickets', {
        method: 'POST',
        body: JSON.stringify({
          subject: form.subject,
          description: form.description || '',
          category: form.category || 'Soporte',
          priority: form.priority || 'medium',
          source_channel: 'whatsapp',
        }),
      });
      st.selectedTicketId = res.ticket.id;
      await reloadTickets();
      showSystemToast('Ticket creado', `Se creó el ticket ${res.ticket.ticket_code}.`, 'success');
    } catch (err) {
      showSystemToast('Error', (err as Error).message, 'danger');
    }
  });

  const updateTicketStatus = async (ticketId: number, status: string) => {
    try {
      await apiFetch(`/api/tickets/${ticketId}`, {
        method: 'PUT',
        body: JSON.stringify({ status }),
      });
      await reloadTickets();
      showSystemToast('Estado actualizado', `El ticket cambió a "${status}".`, 'success');
    } catch (err) {
      showSystemToast('Error', (err as Error).message, 'danger');
    }
  };

  document.querySelectorAll('.js-ticket-set-status').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = Number(btn.getAttribute('data-ticket-id'));
      const status = btn.getAttribute('data-status') || 'open';
      updateTicketStatus(id, status);
    });
  });

  document.querySelector('.js-ticket-mark-solved')?.addEventListener('click', (e) => {
    const id = Number((e.currentTarget as HTMLElement).getAttribute('data-ticket-id'));
    updateTicketStatus(id, 'resolved');
  });

  document.querySelector('.js-ticket-save-details')?.addEventListener('click', async (e) => {
    const id = Number((e.currentTarget as HTMLElement).getAttribute('data-ticket-id'));
    const assignEl = document.getElementById('ticket-assign-select') as HTMLSelectElement | null;
    const prioEl = document.getElementById('ticket-priority-select') as HTMLSelectElement | null;
    const catEl = document.getElementById('ticket-category-input') as HTMLInputElement | null;
    const descEl = document.getElementById('ticket-desc-input') as HTMLTextAreaElement | null;
    try {
      await apiFetch(`/api/tickets/${id}`, {
        method: 'PUT',
        body: JSON.stringify({
          assigned_user_id: assignEl?.value ? Number(assignEl.value) : null,
          priority: prioEl?.value || 'medium',
          category: catEl?.value || 'Soporte',
          description: descEl?.value || '',
        }),
      });
      await reloadTickets();
      showSystemToast('Ticket guardado', 'Los cambios del ticket fueron guardados.', 'success');
    } catch (err) {
      showSystemToast('Error', (err as Error).message, 'danger');
    }
  });

  document.querySelector('.js-ticket-delete')?.addEventListener('click', async (e) => {
    const id = Number((e.currentTarget as HTMLElement).getAttribute('data-ticket-id'));
    const ok = await showSystemConfirmModal({
      title: 'Eliminar Ticket',
      description: '¿Seguro que deseas eliminar este ticket permanentemente?',
      confirmLabel: 'Eliminar',
      cancelLabel: 'Cancelar',
      danger: true,
    });
    if (!ok) return;
    try {
      await apiFetch(`/api/tickets/${id}`, { method: 'DELETE' });
      st.selectedTicketId = null;
      await reloadTickets();
      showSystemToast('Eliminado', 'Ticket eliminado.', 'info');
    } catch (err) {
      showSystemToast('Error', (err as Error).message, 'danger');
    }
  });

  document.querySelector('.js-ticket-open-chat')?.addEventListener('click', (e) => {
    const convId = Number((e.currentTarget as HTMLElement).getAttribute('data-conv-id'));
    if (convId) openConversationInInbox(convId);
  });
}
