import { SurveyDashboardData, SurveyMetricBreakdown } from './types';
import { svgIcon } from './icons';
import { showSystemToast, showSystemConfirmModal, showSystemFormModal, renderGlobalDataTable } from './theme-engine';

export interface SurveysModuleState {
  activeSubTab: 'dashboard' | 'list';
  data: SurveyDashboardData | null;
  loading: boolean;
}

export function createInitialSurveysState(): SurveysModuleState {
  return {
    activeSubTab: 'dashboard',
    data: null,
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

function renderMetricCardHtml(title: string, bigValue: string, subLabel: string, m: SurveyMetricBreakdown): string {
  return `
    <div class="crm-widget cx-survey-metric-card">
      <div class="cx-survey-metric-head">
        <strong>${title}</strong>
        <span class="cx-badge-soft">${m.count} resp.</span>
      </div>
      <div class="cx-survey-metric-grid">
        <div class="cx-survey-big-box">
          <span>${subLabel}</span>
          <strong>${bigValue}</strong>
        </div>
        <div class="cx-survey-bar-box">
          <span>Promotores (9-10)</span>
          <strong style="color:#10b981;">${m.promotersPct}%</strong>
          <div class="cx-progress-track"><div class="cx-progress-fill" style="width:${m.promotersPct}%;background:#10b981;"></div></div>
        </div>
        <div class="cx-survey-bar-box">
          <span>Pasivos (7-8)</span>
          <strong style="color:#f59e0b;">${m.passivePct}%</strong>
          <div class="cx-progress-track"><div class="cx-progress-fill" style="width:${m.passivePct}%;background:#f59e0b;"></div></div>
        </div>
        <div class="cx-survey-bar-box">
          <span>Detractores (0-6)</span>
          <strong style="color:#ef4444;">${m.detractorsPct}%</strong>
          <div class="cx-progress-track"><div class="cx-progress-fill" style="width:${m.detractorsPct}%;background:#ef4444;"></div></div>
        </div>
      </div>
    </div>
  `;
}

export function renderSurveysModuleHtml(st: SurveysModuleState, canEdit: boolean): string {
  const d = st.data;
  const summary = d?.summary || {
    total: 0,
    answered: 0,
    skipped: 0,
    pending: 0,
    nps: { count: 0, avg: 0, npsPct: 0, promotersPct: 0, passivePct: 0, detractorsPct: 0 },
    ces: { count: 0, avg: 0, npsPct: 0, promotersPct: 0, passivePct: 0, detractorsPct: 0 },
    csat: { count: 0, avg: 0, npsPct: 0, promotersPct: 0, passivePct: 0, detractorsPct: 0 },
  };

  return `
    <div class="cx-page-wrap">
      <div class="cx-module-toolbar">
        <div class="tabs-bar cx-tabs-compact" role="tablist">
          <button type="button" role="tab" aria-selected="${st.activeSubTab === 'dashboard'}" class="tab-btn ${st.activeSubTab === 'dashboard' ? 'active' : ''} js-survey-tab" data-tab="dashboard">
            ${svgIcon('barChart', 15)}
            <span>Dashboard CSAT / NPS</span>
          </button>
          <button type="button" role="tab" aria-selected="${st.activeSubTab === 'list'}" class="tab-btn ${st.activeSubTab === 'list' ? 'active' : ''} js-survey-tab" data-tab="list">
            ${svgIcon('listChecks', 15)}
            <span>Encuestas y Respuestas</span>
            <span class="badge">${d?.surveys.length || 0}</span>
          </button>
        </div>

        <div class="cx-toolbar-actions">
          ${
            canEdit
              ? `<button type="button" class="btn btn-primary btn-sm js-survey-new">
                  ${svgIcon('plus', 14)}
                  <span>Nueva Encuesta</span>
                </button>`
              : ''
          }
        </div>
      </div>

      ${
        st.activeSubTab === 'dashboard'
          ? `
          <!-- 4 KPI Cards Superiores (estilo CX Hub Survey) -->
          <div class="cx-kpi-grid-4">
            <div class="crm-widget cx-kpi-card">
              <span>Total Enviadas</span>
              <strong>${summary.total}</strong>
              <small>Historial omnicanal</small>
            </div>
            <div class="crm-widget cx-kpi-card">
              <span>Respondidas</span>
              <strong style="color:#10b981;">${summary.answered}</strong>
              <small>${summary.total > 0 ? Math.round((summary.answered / summary.total) * 100) : 0}% tasa de respuesta</small>
            </div>
            <div class="crm-widget cx-kpi-card">
              <span>Pendientes</span>
              <strong style="color:#3b82f6;">${summary.pending}</strong>
              <small>Esperando calificación</small>
            </div>
            <div class="crm-widget cx-kpi-card">
              <span>Omitidas</span>
              <strong style="color:#f59e0b;">${summary.skipped}</strong>
              <small>Sin respuesta</small>
            </div>
          </div>

          <!-- 3 Tarjetas de Desglose: NPS, CES, CSAT -->
          <div class="cx-survey-metrics-row">
            ${renderMetricCardHtml('Net Promoter Score (NPS)', `${summary.nps.npsPct}%`, 'NPS Global', summary.nps)}
            ${renderMetricCardHtml('Customer Effort Score (CES)', `${summary.ces.avg} / 10`, 'CES Promedio', summary.ces)}
            ${renderMetricCardHtml('Customer Satisfaction (CSAT)', `${summary.csat.avg} / 10`, 'CSAT Promedio', summary.csat)}
          </div>
          `
          : `
          <!-- Configuración de Encuestas -->
          <div class="crm-widget" style="margin-bottom:1rem;">
            <h3 style="margin:0 0 0.75rem;font-size:1rem;">Encuestas Configuradas</h3>
            ${renderGlobalDataTable({
              ariaLabel: 'Tabla de encuestas configuradas',
              rows: d?.surveys || [],
              columns: [
                { key: 'title', label: 'Encuesta', render: (s) => `<strong>${escapeHtml(s.title)}</strong>` },
                { key: 'type', label: 'Tipo', render: (s) => `<span class="cx-badge-soft">${escapeHtml(s.type.toUpperCase())}</span>` },
                { key: 'question', label: 'Pregunta', render: (s) => escapeHtml(s.question_text) },
                {
                  key: 'trigger_on_close',
                  label: 'Auto al Cerrar Ticket',
                  render: (s) =>
                    canEdit
                      ? `<button type="button" class="btn btn-secondary btn-sm js-survey-toggle-auto" data-id="${s.id}" data-val="${s.trigger_on_close ? '1' : '0'}">${s.trigger_on_close ? 'Activado' : 'Desactivado'}</button>`
                      : s.trigger_on_close
                      ? 'Activado'
                      : 'Desactivado',
                },
                {
                  key: 'actions',
                  label: 'Acciones',
                  isActions: true,
                  render: (s) =>
                    canEdit
                      ? `<div style="display:flex;gap:0.35rem;">
                          <button type="button" class="btn btn-secondary btn-sm js-survey-demo-vote" data-id="${s.id}" title="Registrar respuesta manual">${svgIcon('plus', 13)} Respuesta</button>
                          <button type="button" class="btn btn-danger btn-sm js-survey-delete" data-id="${s.id}" title="Eliminar">${svgIcon('trash', 13)}</button>
                         </div>`
                      : '—',
                },
              ],
            })}
          </div>

          <!-- Últimas Respuestas -->
          <div class="crm-widget">
            <h3 style="margin:0 0 0.75rem;font-size:1rem;">Últimas Respuestas</h3>
            ${renderGlobalDataTable({
              ariaLabel: 'Tabla de respuestas de encuestas',
              rows: d?.responses || [],
              columns: [
                { key: 'survey', label: 'Encuesta', render: (r) => `<strong>${escapeHtml(r.survey_title)}</strong>` },
                { key: 'contact', label: 'Cliente', render: (r) => escapeHtml(r.contact_name || 'Cliente') },
                {
                  key: 'score',
                  label: 'Calificación',
                  render: (r) => (r.score !== null ? `<strong>${r.score} / 10</strong>` : 'Pendiente'),
                },
                { key: 'status', label: 'Estado', render: (r) => `<span class="cx-badge-soft">${escapeHtml(r.status)}</span>` },
                { key: 'comment', label: 'Comentario', render: (r) => escapeHtml(r.comment || '—') },
              ],
            })}
          </div>
          `
      }
    </div>
  `;
}

export function bindSurveysModuleEvents(
  st: SurveysModuleState,
  apiFetch: <T>(url: string, opts?: RequestInit) => Promise<T>,
  rerender: () => void,
  reloadSurveys: () => Promise<void>
): void {
  document.querySelectorAll('.js-survey-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      st.activeSubTab = (btn.getAttribute('data-tab') as 'dashboard' | 'list') || 'dashboard';
      rerender();
    });
  });

  document.querySelector('.js-survey-new')?.addEventListener('click', async () => {
    const form = await showSystemFormModal({
      title: 'Nueva Encuesta CSAT / NPS / CES',
      subtitle: 'Mide automáticamente la satisfacción de tus clientes',
      icon: 'barChart',
      confirmLabel: 'Crear Encuesta',
      fields: [
        { name: 'title', label: 'Título de la encuesta', value: 'Satisfacción Post-Venta', required: true },
        {
          name: 'type',
          label: 'Tipo de métrica',
          type: 'select',
          value: 'csat',
          options: [
            { value: 'csat', label: 'CSAT — Customer Satisfaction' },
            { value: 'nps', label: 'NPS — Net Promoter Score' },
            { value: 'ces', label: 'CES — Customer Effort Score' },
          ],
        },
        {
          name: 'question_text',
          label: 'Pregunta a enviar al cliente',
          type: 'textarea',
          value: 'Del 1 al 10, ¿qué tan satisfecho estás con nuestra atención?',
          required: true,
        },
      ],
    });
    if (!form || !form.title) return;
    try {
      await apiFetch('/api/surveys', {
        method: 'POST',
        body: JSON.stringify({
          title: form.title,
          type: ['csat', 'nps', 'ces'].includes(form.type) ? form.type : 'csat',
          question_text: form.question_text || 'Del 1 al 10, ¿qué tan satisfecho estás con nuestra atención?',
          is_active: true,
          trigger_on_close: false,
        }),
      });
      await reloadSurveys();
      showSystemToast('Encuesta creada', `Se creó "${form.title}".`, 'success');
    } catch (err) {
      showSystemToast('Error', (err as Error).message, 'danger');
    }
  });

  document.querySelectorAll('.js-survey-toggle-auto').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = Number(btn.getAttribute('data-id'));
      const cur = btn.getAttribute('data-val') === '1';
      try {
        await apiFetch(`/api/surveys/${id}`, {
          method: 'PUT',
          body: JSON.stringify({ trigger_on_close: !cur }),
        });
        await reloadSurveys();
        showSystemToast(
          'Configuración actualizada',
          !cur ? 'Se enviará automáticamente al resolver tickets.' : 'Envío automático desactivado.',
          'info'
        );
      } catch (err) {
        showSystemToast('Error', (err as Error).message, 'danger');
      }
    });
  });

  document.querySelectorAll('.js-survey-demo-vote').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = Number(btn.getAttribute('data-id'));
      const form = await showSystemFormModal({
        title: 'Registrar Respuesta de Encuesta',
        subtitle: 'Ingresa la calificación recibida del cliente (0 a 10)',
        icon: 'barChart',
        confirmLabel: 'Guardar Respuesta',
        fields: [
          { name: 'score', label: 'Calificación (0 a 10)', type: 'number', value: '10', min: 0, max: 10, required: true },
          { name: 'comment', label: 'Comentario del cliente (opcional)', type: 'textarea', placeholder: 'Excelente atención...' },
        ],
      });
      if (!form) return;
      const score = Math.max(0, Math.min(10, Number(form.score)));
      try {
        await apiFetch(`/api/surveys/${id}/respond`, {
          method: 'POST',
          body: JSON.stringify({ score, comment: form.comment || '', status: 'answered' }),
        });
        await reloadSurveys();
        showSystemToast('Respuesta registrada', `Calificación ${score}/10 guardada.`, 'success');
      } catch (err) {
        showSystemToast('Error', (err as Error).message, 'danger');
      }
    });
  });

  document.querySelectorAll('.js-survey-delete').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = Number(btn.getAttribute('data-id'));
      const ok = await showSystemConfirmModal({
        title: 'Eliminar Encuesta',
        description: '¿Seguro que deseas eliminar esta encuesta y sus respuestas?',
        confirmLabel: 'Eliminar',
        cancelLabel: 'Cancelar',
        danger: true,
      });
      if (!ok) return;
      try {
        await apiFetch(`/api/surveys/${id}`, { method: 'DELETE' });
        await reloadSurveys();
        showSystemToast('Eliminada', 'Encuesta eliminada.', 'info');
      } catch (err) {
        showSystemToast('Error', (err as Error).message, 'danger');
      }
    });
  });
}
