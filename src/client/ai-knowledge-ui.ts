import { AiBotAgentItem, AiKnowledgeBaseItem, AiKnowledgeDocumentItem } from './types';
import { svgIcon } from './icons';
import { showSystemConfirmModal, showSystemToast } from './theme-engine';

export interface RetrievedChunkView {
  chunkId: number;
  documentId: number;
  kbId: number;
  kbName: string;
  documentTitle: string;
  sourceType: string;
  content: string;
  score: number;
  semanticScore: number;
  lexicalScore: number;
}

export interface AiSimulatorTurn {
  role: 'user' | 'assistant';
  content: string;
  citations?: RetrievedChunkView[];
  handoffTriggered?: boolean;
  latencyMs?: number;
  model?: string;
}

export interface AiBotWorkspaceState {
  loaded: boolean;
  loading: boolean;
  bases: AiKnowledgeBaseItem[];
  documents: AiKnowledgeDocumentItem[];
  agents: AiBotAgentItem[];
  selectedKbId: number | null;
  selectedAgentId: number | null;
  docSourceTab: 'text' | 'faq' | 'file' | 'url';
  ragTestQuery: string;
  ragTestResults: RetrievedChunkView[];
  ragSearching: boolean;
  simMessages: AiSimulatorTurn[];
  simSending: boolean;
  aiStatus: {
    enabled: boolean;
    configured: boolean;
    provider: string;
    model: string;
  };
}

export function createInitialAiBotWorkspaceState(): AiBotWorkspaceState {
  return {
    loaded: false,
    loading: false,
    bases: [],
    documents: [],
    agents: [],
    selectedKbId: null,
    selectedAgentId: null,
    docSourceTab: 'text',
    ragTestQuery: '',
    ragTestResults: [],
    ragSearching: false,
    simMessages: [],
    simSending: false,
    aiStatus: {
      enabled: false,
      configured: false,
      provider: 'gemini',
      model: 'gemini-3.5-flash-lite',
    },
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

function parseNumArray(raw: unknown): number[] {
  if (Array.isArray(raw)) return raw.map(Number).filter((n) => Number.isFinite(n) && n > 0);
  if (typeof raw === 'string') {
    try {
      const p = JSON.parse(raw);
      return Array.isArray(p) ? p.map(Number).filter((n) => Number.isFinite(n) && n > 0) : [];
    } catch {
      return [];
    }
  }
  return [];
}

function parseStrArray(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map((x) => String(x || '').trim()).filter(Boolean);
  if (typeof raw === 'string') {
    try {
      const p = JSON.parse(raw);
      return Array.isArray(p) ? p.map((x) => String(x || '').trim()).filter(Boolean) : [];
    } catch {
      return [];
    }
  }
  return [];
}

export async function loadAiKnowledgeAndAgents(
  ai: AiBotWorkspaceState,
  apiFetch: <T>(url: string, init?: RequestInit) => Promise<T>
): Promise<void> {
  ai.loading = true;
  try {
    const [kbRes, agRes] = await Promise.all([
      apiFetch<{
        bases: AiKnowledgeBaseItem[];
        documents: AiKnowledgeDocumentItem[];
        aiStatus?: AiBotWorkspaceState['aiStatus'];
      }>('/api/knowledge/bases'),
      apiFetch<{
        agents: AiBotAgentItem[];
        aiStatus?: AiBotWorkspaceState['aiStatus'];
      }>('/api/ai-agents'),
    ]);

    ai.bases = kbRes.bases || [];
    ai.documents = kbRes.documents || [];
    ai.agents = agRes.agents || [];
    if (kbRes.aiStatus) ai.aiStatus = kbRes.aiStatus;
    else if (agRes.aiStatus) ai.aiStatus = agRes.aiStatus;

    if (!ai.selectedKbId || !ai.bases.some((b) => b.id === ai.selectedKbId)) {
      ai.selectedKbId = ai.bases[0]?.id ?? null;
    }
    if (!ai.selectedAgentId || !ai.agents.some((a) => a.id === ai.selectedAgentId)) {
      ai.selectedAgentId = ai.agents[0]?.id ?? null;
    }
    ai.loaded = true;
  } finally {
    ai.loading = false;
  }
}

export function renderKnowledgeBaseTabHtml(ai: AiBotWorkspaceState): string {
  const selectedKb = ai.bases.find((b) => b.id === ai.selectedKbId) || ai.bases[0] || null;
  const docs = selectedKb ? ai.documents.filter((d) => Number(d.kb_id) === Number(selectedKb.id)) : [];

  const sourceBadge = (type: string) => {
    if (type === 'faq') return `<span class="badge badge-info">FAQ</span>`;
    if (type === 'file') return `<span class="badge badge-primary">Archivo</span>`;
    if (type === 'url') return `<span class="badge badge-warning">URL</span>`;
    return `<span class="badge badge-neutral">Texto</span>`;
  };

  return `
    <div style="display:flex;flex-direction:column;gap:1rem;">
      <!-- Banner de estado del motor IA -->
      <div class="crm-widget" style="padding:1rem 1.25rem;border-radius:var(--radius-xl);display:flex;align-items:center;justify-content:space-between;gap:0.75rem;flex-wrap:wrap;">
        <div style="display:flex;align-items:center;gap:0.7rem;">
          <span class="wa-mode-icon" style="background:color-mix(in srgb, var(--widget-accent) 16%, transparent);color:var(--widget-accent);">
            ${svgIcon('folder', 18)}
          </span>
          <div>
            <strong style="font-size:0.98rem;">Base de Conocimientos (RAG Híbrido)</strong>
            <p class="text-muted" style="margin:0;font-size:0.79rem;">
              Carga documentos, FAQs, archivos PDF/TXT/MD/CSV o páginas web. El Agente IA consultará estos fragmentos antes de responder.
            </p>
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:0.5rem;flex-wrap:wrap;">
          <span class="badge ${ai.aiStatus.configured && ai.aiStatus.enabled ? 'badge-success' : 'badge-warning'}">
            ${
              ai.aiStatus.configured && ai.aiStatus.enabled
                ? `IA Activa (${escapeHtml(ai.aiStatus.provider.toUpperCase())} • ${escapeHtml(ai.aiStatus.model)})`
                : 'Búsqueda Léxica (Configura IA en Conexiones - Modo Dios)'
            }
          </span>
          <button type="button" class="btn btn-primary btn-sm" id="btn-kb-new-base">
            ${svgIcon('plus', 14)}
            <span>Nueva Base</span>
          </button>
        </div>
      </div>

      <div style="display:grid;grid-template-columns:minmax(240px, 300px) minmax(0, 1fr);gap:1rem;align-items:start;">
        <!-- Columna izquierda: Lista de Bases -->
        <div class="crm-widget" style="padding:1rem;border-radius:var(--radius-xl);display:flex;flex-direction:column;gap:0.65rem;">
          <div style="display:flex;align-items:center;justify-content:space-between;">
            <strong style="font-size:0.88rem;">Bases de Conocimiento (${ai.bases.length})</strong>
          </div>
          ${
            ai.bases.length === 0
              ? `<p class="text-muted" style="font-size:0.8rem;margin:0.4rem 0;">Crea tu primera base para empezar a cargar conocimiento.</p>`
              : ai.bases
                  .map((b) => {
                    const active = selectedKb && b.id === selectedKb.id;
                    return `
                      <div class="js-select-kb" data-kb-id="${b.id}"
                        style="cursor:pointer;padding:0.75rem;border-radius:14px;border:1px solid ${
                          active ? 'var(--widget-accent)' : 'var(--widget-border)'
                        };background:${
                      active ? 'color-mix(in srgb, var(--widget-accent) 10%, var(--widget-bg))' : 'var(--widget-bg)'
                    };display:flex;flex-direction:column;gap:0.3rem;">
                        <div style="display:flex;align-items:center;justify-content:space-between;gap:0.4rem;">
                          <strong style="font-size:0.86rem;">${escapeHtml(b.name)}</strong>
                          <span class="badge ${b.is_active ? 'badge-success' : 'badge-neutral'}" style="font-size:0.65rem;">
                            ${b.is_active ? 'Activa' : 'Pausada'}
                          </span>
                        </div>
                        <small class="text-muted" style="font-size:0.74rem;line-height:1.35;">${escapeHtml(
                          b.description || 'Sin descripción'
                        )}</small>
                        <div style="display:flex;align-items:center;justify-content:space-between;margin-top:0.2rem;font-size:0.72rem;" class="text-muted">
                          <span>${b.doc_count ?? 0} docs • ${b.chunk_count ?? 0} fragmentos</span>
                          <span>${b.embedded_count ?? 0} vectores</span>
                        </div>
                      </div>
                    `;
                  })
                  .join('')
          }
        </div>

        <!-- Columna derecha: Detalle, Carga de Fuentes y Sandbox RAG -->
        <div style="display:flex;flex-direction:column;gap:1rem;min-width:0;">
          ${
            !selectedKb
              ? `<div class="crm-widget" style="padding:2rem;text-align:center;border-radius:var(--radius-xl);">
                  <strong>Selecciona o crea una Base de Conocimientos</strong>
                </div>`
              : `
                <!-- Cabecera de la Base seleccionada -->
                <div class="crm-widget" style="padding:1.1rem 1.25rem;border-radius:var(--radius-xl);display:flex;flex-direction:column;gap:0.9rem;">
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:0.75rem;flex-wrap:wrap;">
                    <div>
                      <strong style="font-size:1rem;">${escapeHtml(selectedKb.name)}</strong>
                      <p class="text-muted" style="margin:0.15rem 0 0;font-size:0.8rem;">${escapeHtml(
                        selectedKb.description || ''
                      )}</p>
                    </div>
                    <div style="display:flex;gap:0.45rem;flex-wrap:wrap;">
                      <button type="button" class="btn btn-secondary btn-sm" id="btn-kb-reindex" data-kb-id="${selectedKb.id}">
                        ${svgIcon('refresh', 14)}
                        <span>Re-indexar Embeddings</span>
                      </button>
                      <button type="button" class="btn btn-danger btn-sm" id="btn-kb-delete-base" data-kb-id="${selectedKb.id}">
                        ${svgIcon('trash', 14)}
                        <span>Eliminar Base</span>
                      </button>
                    </div>
                  </div>

                  <!-- Selector de tipo de fuente -->
                  <div style="display:flex;gap:0.45rem;flex-wrap:wrap;border-top:1px solid var(--widget-border);padding-top:0.85rem;">
                    <button type="button" class="btn btn-sm ${ai.docSourceTab === 'text' ? 'btn-primary' : 'btn-secondary'} js-kb-source-tab" data-src="text">
                      ${svgIcon('fileText', 14)}
                      <span>Texto Libre</span>
                    </button>
                    <button type="button" class="btn btn-sm ${ai.docSourceTab === 'faq' ? 'btn-primary' : 'btn-secondary'} js-kb-source-tab" data-src="faq">
                      ${svgIcon('messageSquare', 14)}
                      <span>Pregunta y Respuesta (FAQ)</span>
                    </button>
                    <button type="button" class="btn btn-sm ${ai.docSourceTab === 'file' ? 'btn-primary' : 'btn-secondary'} js-kb-source-tab" data-src="file">
                      ${svgIcon('uploadCloud', 14)}
                      <span>Archivo (PDF / TXT / MD / CSV)</span>
                    </button>
                    <button type="button" class="btn btn-sm ${ai.docSourceTab === 'url' ? 'btn-primary' : 'btn-secondary'} js-kb-source-tab" data-src="url">
                      ${svgIcon('link', 14)}
                      <span>Importar URL</span>
                    </button>
                  </div>

                  <!-- Formulario de carga según tipo -->
                  <form id="kb-add-doc-form" style="display:flex;flex-direction:column;gap:0.75rem;">
                    ${
                      ai.docSourceTab === 'text'
                        ? `
                          <div>
                            <label class="form-label" for="kb-doc-title">Título del Documento</label>
                            <input type="text" id="kb-doc-title" class="form-control" placeholder="Ej. Planes, Precios y Condiciones 2026" required />
                          </div>
                          <div>
                            <label class="form-label" for="kb-doc-content">Contenido de Conocimiento</label>
                            <textarea id="kb-doc-content" class="form-control" rows="5" placeholder="Pega aquí políticas, tarifas, horarios, descripciones de productos o procedimientos..." required></textarea>
                          </div>
                        `
                        : ai.docSourceTab === 'faq'
                        ? `
                          <div>
                            <label class="form-label" for="kb-faq-question">Pregunta Frecuente del Cliente</label>
                            <input type="text" id="kb-faq-question" class="form-control" placeholder="Ej. ¿Cuál es el horario de atención y envíos?" required />
                          </div>
                          <div>
                            <label class="form-label" for="kb-faq-answer">Respuesta Oficial</label>
                            <textarea id="kb-faq-answer" class="form-control" rows="4" placeholder="Atendemos de lunes a viernes de 9:00 a 18:00 y sábados de 9:00 a 13:00..." required></textarea>
                          </div>
                        `
                        : ai.docSourceTab === 'file'
                        ? `
                          <div class="crm-grid-2" style="gap:0.75rem;">
                            <div>
                              <label class="form-label" for="kb-file-title">Título (opcional, usa el nombre del archivo)</label>
                              <input type="text" id="kb-file-title" class="form-control" placeholder="Ej. Catálogo Corporativo PDF" />
                            </div>
                            <div>
                              <label class="form-label" for="kb-file-input">Archivo PDF, TXT, MD o CSV</label>
                              <input type="file" id="kb-file-input" class="form-control" accept=".pdf,.txt,.md,.csv,application/pdf,text/plain,text/markdown,text/csv" required />
                            </div>
                          </div>
                          <small class="text-muted" style="font-size:0.75rem;">
                            El texto se extraerá automáticamente y se segmentará en fragmentos optimizados para el Agente IA.
                          </small>
                        `
                        : `
                          <div class="crm-grid-2" style="gap:0.75rem;">
                            <div>
                              <label class="form-label" for="kb-url-title">Título del Recurso</label>
                              <input type="text" id="kb-url-title" class="form-control" placeholder="Ej. Página de Servicios" />
                            </div>
                            <div>
                              <label class="form-label" for="kb-url-input">URL Pública (https://...)</label>
                              <input type="url" id="kb-url-input" class="form-control" placeholder="https://tuempresa.com/servicios" required />
                            </div>
                          </div>
                        `
                    }
                    <div style="display:flex;justify-content:flex-end;">
                      <button type="submit" class="btn btn-primary btn-sm" id="btn-kb-submit-doc">
                        ${svgIcon('plus', 14)}
                        <span>Indexar en Base de Conocimientos</span>
                      </button>
                    </div>
                  </form>
                </div>

                <!-- Lista de Documentos Indexados -->
                <div class="crm-widget" style="padding:1.1rem 1.25rem;border-radius:var(--radius-xl);">
                  <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:0.75rem;">
                    <strong style="font-size:0.92rem;">Documentos Indexados (${docs.length})</strong>
                  </div>
                  ${
                    docs.length === 0
                      ? `<p class="text-muted" style="font-size:0.82rem;margin:0;">Aún no hay documentos en esta base. Agrega una FAQ, texto o archivo PDF arriba.</p>`
                      : `<div class="table-responsive">
                          <table class="crm-global-table">
                            <thead>
                              <tr>
                                <th>Documento</th>
                                <th>Tipo</th>
                                <th>Fragmentos</th>
                                <th>Tamaño</th>
                                <th style="text-align:right;">Acciones</th>
                              </tr>
                            </thead>
                            <tbody>
                              ${docs
                                .map(
                                  (d) => `
                                  <tr>
                                    <td>
                                      <strong style="display:block;font-size:0.84rem;">${escapeHtml(d.title)}</strong>
                                      <small class="text-muted" style="font-size:0.74rem;">${escapeHtml(
                                        String(d.raw_content || '').slice(0, 95)
                                      )}${String(d.raw_content || '').length > 95 ? '...' : ''}</small>
                                    </td>
                                    <td>${sourceBadge(d.source_type)}</td>
                                    <td><strong>${d.chunk_count}</strong></td>
                                    <td>${d.char_count.toLocaleString()} chars</td>
                                    <td style="text-align:right;">
                                      <button type="button" class="btn btn-danger btn-sm js-kb-delete-doc" data-doc-id="${d.id}" aria-label="Eliminar documento">
                                        ${svgIcon('trash', 13)}
                                      </button>
                                    </td>
                                  </tr>
                                `
                                )
                                .join('')}
                            </tbody>
                          </table>
                        </div>`
                  }
                </div>

                <!-- Sandbox de Prueba de Recuperación RAG -->
                <div class="crm-widget" style="padding:1.1rem 1.25rem;border-radius:var(--radius-xl);display:flex;flex-direction:column;gap:0.75rem;">
                  <div>
                    <strong style="font-size:0.92rem;">Probador de Recuperación (Sandbox RAG)</strong>
                    <p class="text-muted" style="margin:0.15rem 0 0;font-size:0.78rem;">
                      Escribe una pregunta como si fueras un cliente para verificar qué fragmentos exactos recupera tu Base de Conocimientos.
                    </p>
                  </div>
                  <div style="display:flex;gap:0.5rem;flex-wrap:wrap;">
                    <input type="text" id="kb-rag-query" class="form-control" style="flex:1;min-width:220px;"
                      placeholder="Ej. ¿Cuánto cuesta el plan corporativo y cuál es el horario?" value="${escapeHtml(ai.ragTestQuery)}" />
                    <button type="button" class="btn btn-secondary btn-sm" id="btn-kb-rag-test" ${ai.ragSearching ? 'disabled' : ''}>
                      ${svgIcon('search', 14)}
                      <span>${ai.ragSearching ? 'Buscando...' : 'Probar Búsqueda'}</span>
                    </button>
                  </div>
                  ${
                    ai.ragTestResults.length > 0
                      ? `<div style="display:flex;flex-direction:column;gap:0.5rem;">
                          ${ai.ragTestResults
                            .map(
                              (r, idx) => `
                              <div style="padding:0.7rem 0.85rem;border-radius:12px;border:1px solid var(--widget-border);background:var(--widget-bg);">
                                <div style="display:flex;align-items:center;justify-content:space-between;gap:0.5rem;margin-bottom:0.3rem;">
                                  <strong style="font-size:0.8rem;">#${idx + 1} • ${escapeHtml(r.documentTitle)}</strong>
                                  <span class="badge badge-info" style="font-size:0.68rem;">Relevancia ${(r.score * 100).toFixed(0)}%</span>
                                </div>
                                <p style="margin:0;font-size:0.78rem;line-height:1.45;white-space:pre-wrap;">${escapeHtml(r.content)}</p>
                              </div>
                            `
                            )
                            .join('')}
                        </div>`
                      : ai.ragTestQuery
                      ? `<small class="text-muted">No se encontraron fragmentos relevantes para "${escapeHtml(ai.ragTestQuery)}".</small>`
                      : ''
                  }
                </div>
              `
          }
        </div>
      </div>
    </div>
  `;
}

export function renderAiAgentTabHtml(ai: AiBotWorkspaceState): string {
  const agent = ai.agents.find((a) => a.id === ai.selectedAgentId) || ai.agents[0] || null;
  const linkedKbIds = agent ? parseNumArray(agent.kb_ids_json) : [];
  const handoffKeywords = agent ? parseStrArray(agent.handoff_keywords_json).join(', ') : '';

  return `
    <div style="display:flex;flex-direction:column;gap:1rem;">
      <!-- Cabecera Agente IA -->
      <div class="crm-widget" style="padding:1rem 1.25rem;border-radius:var(--radius-xl);display:flex;align-items:center;justify-content:space-between;gap:0.75rem;flex-wrap:wrap;">
        <div style="display:flex;align-items:center;gap:0.7rem;">
          <span class="wa-mode-icon" style="background:color-mix(in srgb, var(--widget-accent) 16%, transparent);color:var(--widget-accent);">
            ${svgIcon('sparkles', 18)}
          </span>
          <div>
            <strong style="font-size:0.98rem;">Agente IA Conversacional (Modo Directo + Nodo de Flujo)</strong>
            <p class="text-muted" style="margin:0;font-size:0.79rem;">
              Configura la personalidad, reglas y Bases de Conocimientos del asistente que responderá chats de forma natural y derivará a humanos cuando corresponda.
            </p>
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:0.5rem;flex-wrap:wrap;">
          <span class="badge ${ai.aiStatus.configured && ai.aiStatus.enabled ? 'badge-success' : 'badge-warning'}">
            ${
              ai.aiStatus.configured && ai.aiStatus.enabled
                ? `${escapeHtml(ai.aiStatus.provider.toUpperCase())} • ${escapeHtml(ai.aiStatus.model)}`
                : 'Motor IA pendiente en Conexiones (Modo Dios)'
            }
          </span>
          <button type="button" class="btn btn-primary btn-sm" id="btn-ai-new-agent">
            ${svgIcon('plus', 14)}
            <span>Nuevo Agente IA</span>
          </button>
        </div>
      </div>

      <div style="display:grid;grid-template-columns:minmax(0, 1.15fr) minmax(300px, 0.85fr);gap:1rem;align-items:start;">
        <!-- Panel izquierdo: Selector + Formulario del Agente -->
        <div class="crm-widget" style="padding:1.15rem 1.25rem;border-radius:var(--radius-xl);display:flex;flex-direction:column;gap:0.85rem;">
          <div style="display:flex;gap:0.5rem;align-items:center;flex-wrap:wrap;">
            <select id="ai-agent-selector" class="form-control" style="flex:1;min-width:200px;">
              ${ai.agents
                .map(
                  (a) =>
                    `<option value="${a.id}" ${agent && a.id === agent.id ? 'selected' : ''}>${escapeHtml(a.name)} (${
                      a.is_active ? 'Activo' : 'Inactivo'
                    })</option>`
                )
                .join('')}
            </select>
            ${
              agent
                ? `<button type="button" class="btn btn-danger btn-sm" id="btn-ai-delete-agent" data-agent-id="${agent.id}">
                    ${svgIcon('trash', 14)}
                  </button>`
                : ''
            }
          </div>

          ${
            !agent
              ? `<p class="text-muted">Crea un Agente IA para comenzar.</p>`
              : `
                <form id="ai-agent-form" style="display:flex;flex-direction:column;gap:0.8rem;">
                  <div class="crm-grid-2" style="gap:0.75rem;">
                    <div>
                      <label class="form-label" for="ai-ag-name">Nombre del Asistente</label>
                      <input type="text" id="ai-ag-name" class="form-control" value="${escapeHtml(agent.name)}" required />
                    </div>
                    <div>
                      <label class="form-label" for="ai-ag-channel">Canal donde responde</label>
                      <select id="ai-ag-channel" class="form-control">
                        <option value="all" ${agent.channel === 'all' ? 'selected' : ''}>Todos los canales</option>
                        <option value="whatsapp" ${agent.channel === 'whatsapp' ? 'selected' : ''}>Solo WhatsApp</option>
                        <option value="facebook" ${agent.channel === 'facebook' ? 'selected' : ''}>Solo Facebook Messenger</option>
                        <option value="instagram" ${agent.channel === 'instagram' ? 'selected' : ''}>Solo Instagram Direct</option>
                        <option value="tiktok" ${agent.channel === 'tiktok' ? 'selected' : ''}>Solo TikTok</option>
                      </select>
                    </div>
                    <div>
                      <label class="form-label" for="ai-ag-tone">Tono de Conversación</label>
                      <select id="ai-ag-tone" class="form-control">
                        <option value="profesional" ${agent.tone === 'profesional' ? 'selected' : ''}>Profesional y claro</option>
                        <option value="amigable" ${agent.tone === 'amigable' ? 'selected' : ''}>Amigable y cercano</option>
                        <option value="comercial" ${agent.tone === 'comercial' ? 'selected' : ''}>Comercial / Ventas consultivas</option>
                        <option value="soporte" ${agent.tone === 'soporte' ? 'selected' : ''}>Soporte técnico resolutivo</option>
                      </select>
                    </div>
                    <div>
                      <label class="form-label" for="ai-ag-history">Memoria de Conversación (últimos mensajes)</label>
                      <input type="number" id="ai-ag-history" class="form-control" min="2" max="24" value="${agent.history_window ?? 12}" />
                    </div>
                  </div>

                  <div>
                    <label class="form-label" for="ai-ag-prompt">Instrucciones del Sistema (System Prompt)</label>
                    <textarea id="ai-ag-prompt" class="form-control" rows="4" placeholder="Define el rol, límites, estilo y reglas de negocio del asistente...">${escapeHtml(
                      agent.system_prompt
                    )}</textarea>
                  </div>

                  <div>
                    <label class="form-label">Bases de Conocimientos Vinculadas</label>
                    <div style="display:flex;flex-wrap:wrap;gap:0.5rem;">
                      ${
                        ai.bases.length === 0
                          ? `<small class="text-muted">Crea primero una Base de Conocimientos en la pestaña anterior.</small>`
                          : ai.bases
                              .map((kb) => {
                                const checked = linkedKbIds.includes(kb.id);
                                return `
                                  <label style="display:flex;align-items:center;gap:0.4rem;padding:0.42rem 0.7rem;border-radius:10px;border:1px solid var(--widget-border);cursor:pointer;font-size:0.8rem;">
                                    <input type="checkbox" class="js-ai-ag-kb-check" value="${kb.id}" ${checked ? 'checked' : ''} />
                                    <span>${escapeHtml(kb.name)} (${kb.chunk_count ?? 0} frag.)</span>
                                  </label>
                                `;
                              })
                              .join('')
                      }
                    </div>
                  </div>

                  <div class="crm-grid-2" style="gap:0.75rem;">
                    <div>
                      <label class="form-label" for="ai-ag-handoff-kw">Palabras clave de derivación a humano</label>
                      <input type="text" id="ai-ag-handoff-kw" class="form-control" value="${escapeHtml(handoffKeywords)}" placeholder="asesor, humano, agente, reclamo" />
                    </div>
                    <div>
                      <label class="form-label" for="ai-ag-fallback">Mensaje de respaldo (si falla o sin datos)</label>
                      <input type="text" id="ai-ag-fallback" class="form-control" value="${escapeHtml(agent.fallback_message)}" />
                    </div>
                  </div>

                  <div style="display:flex;align-items:center;justify-content:space-between;gap:0.75rem;flex-wrap:wrap;padding-top:0.35rem;border-top:1px solid var(--widget-border);">
                    <div style="display:flex;gap:1rem;flex-wrap:wrap;">
                      <label style="display:flex;align-items:center;gap:0.4rem;font-size:0.82rem;cursor:pointer;">
                        <input type="checkbox" id="ai-ag-active" ${agent.is_active ? 'checked' : ''} />
                        <strong>Activar en modo conversacional directo</strong>
                      </label>
                      <label style="display:flex;align-items:center;gap:0.4rem;font-size:0.82rem;cursor:pointer;">
                        <input type="checkbox" id="ai-ag-auto-handoff" ${agent.auto_handoff_enabled ? 'checked' : ''} />
                        <span>Derivación automática a asesor humano</span>
                      </label>
                    </div>
                    <button type="submit" class="btn btn-primary btn-sm">
                      ${svgIcon('save', 14)}
                      <span>Guardar Agente IA</span>
                    </button>
                  </div>
                </form>
              `
          }
        </div>

        <!-- Panel derecho: Simulador de Chat Conversacional con Citas RAG -->
        <div class="crm-widget" style="padding:1.1rem;border-radius:var(--radius-xl);display:flex;flex-direction:column;gap:0.75rem;min-height:460px;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:0.5rem;">
            <div style="display:flex;align-items:center;gap:0.45rem;">
              ${svgIcon('bot', 16)}
              <strong style="font-size:0.9rem;">Simulador Conversacional IA</strong>
            </div>
            <button type="button" class="btn btn-secondary btn-sm" id="btn-ai-sim-reset">
              ${svgIcon('refresh', 13)}
              <span>Reiniciar</span>
            </button>
          </div>

          <div id="ai-sim-chat-log" style="flex:1;min-height:300px;max-height:440px;overflow-y:auto;display:flex;flex-direction:column;gap:0.6rem;padding:0.7rem;border-radius:14px;border:1px solid var(--widget-border);background:color-mix(in srgb, var(--widget-bg) 85%, transparent);">
            ${
              ai.simMessages.length === 0
                ? `<div class="text-muted" style="text-align:center;margin:auto;font-size:0.8rem;max-width:260px;">
                    Escribe un mensaje abajo para conversar con tu Agente IA y ver qué fragmentos de tu Base de Conocimientos utiliza.
                  </div>`
                : ai.simMessages
                    .map(
                      (m) => `
                      <div style="align-self:${m.role === 'user' ? 'flex-end' : 'flex-start'};max-width:90%;padding:0.6rem 0.8rem;border-radius:14px;font-size:0.82rem;line-height:1.45;white-space:pre-wrap;${
                        m.role === 'user'
                          ? 'background:var(--btn-bg);color:var(--btn-text);'
                          : 'background:var(--widget-bg);border:1px solid var(--widget-border);'
                      }">
                        <div>${escapeHtml(m.content)}</div>
                        ${
                          m.handoffTriggered
                            ? `<div style="margin-top:0.4rem;"><span class="badge badge-warning" style="font-size:0.66rem;">Derivación a Asesor Humano activada</span></div>`
                            : ''
                        }
                        ${
                          m.role === 'assistant' && m.citations && m.citations.length > 0
                            ? `<details style="margin-top:0.45rem;font-size:0.72rem;" class="text-muted">
                                <summary style="cursor:pointer;">Fuentes usadas (${m.citations.length})${
                                m.latencyMs ? ` • ${m.latencyMs} ms` : ''
                              }</summary>
                                <div style="display:flex;flex-direction:column;gap:0.3rem;margin-top:0.35rem;">
                                  ${m.citations
                                    .map(
                                      (c) =>
                                        `<div style="padding:0.35rem 0.5rem;border-radius:8px;border:1px solid var(--widget-border);"><strong>${escapeHtml(
                                          c.documentTitle
                                        )}</strong> (${(c.score * 100).toFixed(0)}%): ${escapeHtml(
                                          c.content.slice(0, 140)
                                        )}${c.content.length > 140 ? '...' : ''}</div>`
                                    )
                                    .join('')}
                                </div>
                              </details>`
                            : ''
                        }
                      </div>
                    `
                    )
                    .join('')
            }
          </div>

          <form id="ai-sim-form" style="display:flex;gap:0.45rem;">
            <input type="text" id="ai-sim-input" class="form-control" placeholder="Escribe como cliente..." ${
              !agent || ai.simSending ? 'disabled' : ''
            } />
            <button type="submit" class="btn btn-primary btn-sm" ${!agent || ai.simSending ? 'disabled' : ''}>
              ${svgIcon('send', 14)}
              <span>${ai.simSending ? '...' : 'Enviar'}</span>
            </button>
          </form>
        </div>
      </div>
    </div>
  `;
}

export function bindAiKnowledgeAndAgentEvents(
  ai: AiBotWorkspaceState,
  apiFetch: <T>(url: string, init?: RequestInit) => Promise<T>,
  rerender: () => void
): void {
  // Seleccionar Base de Conocimientos
  document.querySelectorAll('.js-select-kb').forEach((el) => {
    el.addEventListener('click', () => {
      const id = Number(el.getAttribute('data-kb-id'));
      if (id) {
        ai.selectedKbId = id;
        rerender();
      }
    });
  });

  // Crear nueva Base de Conocimientos
  document.getElementById('btn-kb-new-base')?.addEventListener('click', async () => {
    const name = window.prompt('Nombre de la nueva Base de Conocimientos (ej. Catálogo y Precios):');
    if (!name || !name.trim()) return;
    const description = window.prompt('Descripción breve (opcional):') || '';
    try {
      const res = await apiFetch<{ base: AiKnowledgeBaseItem }>('/api/knowledge/bases', {
        method: 'POST',
        body: JSON.stringify({ name: name.trim(), description: description.trim(), is_active: true }),
      });
      await loadAiKnowledgeAndAgents(ai, apiFetch);
      ai.selectedKbId = res.base.id;
      showSystemToast('Base Creada', `Se creó "${res.base.name}".`, 'success');
      rerender();
    } catch (err) {
      showSystemToast('Error creando base', (err as Error).message, 'danger');
    }
  });

  // Eliminar Base de Conocimientos
  document.getElementById('btn-kb-delete-base')?.addEventListener('click', async () => {
    const id = Number(document.getElementById('btn-kb-delete-base')?.getAttribute('data-kb-id'));
    if (!id) return;
    const ok = await showSystemConfirmModal({
      title: 'Eliminar Base de Conocimientos',
      description: 'Se eliminarán también todos sus documentos y fragmentos indexados. ¿Deseas continuar?',
      confirmLabel: 'Sí, eliminar',
      cancelLabel: 'Cancelar',
      danger: true,
    });
    if (!ok) return;
    try {
      await apiFetch(`/api/knowledge/bases/${id}`, { method: 'DELETE' });
      await loadAiKnowledgeAndAgents(ai, apiFetch);
      showSystemToast('Base Eliminada', 'La base de conocimientos fue eliminada.', 'info');
      rerender();
    } catch (err) {
      showSystemToast('Error eliminando base', (err as Error).message, 'danger');
    }
  });

  // Re-indexar embeddings
  document.getElementById('btn-kb-reindex')?.addEventListener('click', async () => {
    const btn = document.getElementById('btn-kb-reindex') as HTMLButtonElement | null;
    const id = Number(btn?.getAttribute('data-kb-id'));
    if (!id) return;
    if (btn) btn.disabled = true;
    try {
      const res = await apiFetch<{ totalChunks: number; embeddedChunks: number }>(
        `/api/knowledge/bases/${id}/reindex`,
        { method: 'POST' }
      );
      await loadAiKnowledgeAndAgents(ai, apiFetch);
      showSystemToast(
        'Re-indexación Completada',
        `Se vectorizaron ${res.embeddedChunks} de ${res.totalChunks} fragmentos.`,
        res.embeddedChunks > 0 ? 'success' : 'warning'
      );
      rerender();
    } catch (err) {
      showSystemToast('Error re-indexando', (err as Error).message, 'danger');
    } finally {
      if (btn) btn.disabled = false;
    }
  });

  // Cambiar tipo de fuente (Texto / FAQ / Archivo / URL)
  document.querySelectorAll('.js-kb-source-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      const src = btn.getAttribute('data-src') as AiBotWorkspaceState['docSourceTab'];
      if (src) {
        ai.docSourceTab = src;
        rerender();
      }
    });
  });

  // Subir / Indexar documento
  document.getElementById('kb-add-doc-form')?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (!ai.selectedKbId) return;
    const submitBtn = document.getElementById('btn-kb-submit-doc') as HTMLButtonElement | null;
    if (submitBtn) submitBtn.disabled = true;

    try {
      let body: Record<string, any> = {
        kb_id: ai.selectedKbId,
        source_type: ai.docSourceTab,
      };

      if (ai.docSourceTab === 'text') {
        body.title = (document.getElementById('kb-doc-title') as HTMLInputElement | null)?.value.trim() || '';
        body.raw_content = (document.getElementById('kb-doc-content') as HTMLTextAreaElement | null)?.value.trim() || '';
      } else if (ai.docSourceTab === 'faq') {
        body.faq_question = (document.getElementById('kb-faq-question') as HTMLInputElement | null)?.value.trim() || '';
        body.faq_answer = (document.getElementById('kb-faq-answer') as HTMLTextAreaElement | null)?.value.trim() || '';
        body.title = body.faq_question;
      } else if (ai.docSourceTab === 'file') {
        const fileInput = document.getElementById('kb-file-input') as HTMLInputElement | null;
        const file = fileInput?.files?.[0];
        if (!file) throw new Error('Selecciona un archivo PDF, TXT, MD o CSV.');
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error('No se pudo leer el archivo.'));
          reader.readAsDataURL(file);
        });
        body.title = (document.getElementById('kb-file-title') as HTMLInputElement | null)?.value.trim() || file.name;
        body.file_name = file.name;
        body.file_mime = file.type;
        body.file_data_url = dataUrl;
      } else if (ai.docSourceTab === 'url') {
        body.title = (document.getElementById('kb-url-title') as HTMLInputElement | null)?.value.trim() || '';
        body.source_url = (document.getElementById('kb-url-input') as HTMLInputElement | null)?.value.trim() || '';
      }

      const res = await apiFetch<{ chunkCount: number; embeddedCount: number }>('/api/knowledge/documents', {
        method: 'POST',
        body: JSON.stringify(body),
      });
      await loadAiKnowledgeAndAgents(ai, apiFetch);
      showSystemToast(
        'Conocimiento Indexado',
        `Se generaron ${res.chunkCount} fragmentos (${res.embeddedCount} con embeddings semánticos).`,
        'success'
      );
      rerender();
    } catch (err) {
      showSystemToast('Error indexando documento', (err as Error).message, 'danger');
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });

  // Eliminar documento
  document.querySelectorAll('.js-kb-delete-doc').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = Number(btn.getAttribute('data-doc-id'));
      if (!id) return;
      try {
        await apiFetch(`/api/knowledge/documents/${id}`, { method: 'DELETE' });
        await loadAiKnowledgeAndAgents(ai, apiFetch);
        showSystemToast('Documento Eliminado', 'El documento fue retirado de la Base de Conocimientos.', 'info');
        rerender();
      } catch (err) {
        showSystemToast('Error eliminando documento', (err as Error).message, 'danger');
      }
    });
  });

  // Probar búsqueda RAG
  document.getElementById('btn-kb-rag-test')?.addEventListener('click', async () => {
    const query = (document.getElementById('kb-rag-query') as HTMLInputElement | null)?.value.trim() || '';
    if (!query) return;
    ai.ragTestQuery = query;
    ai.ragSearching = true;
    rerender();
    try {
      const res = await apiFetch<{ results: RetrievedChunkView[] }>('/api/knowledge/search-test', {
        method: 'POST',
        body: JSON.stringify({
          query,
          kb_ids: ai.selectedKbId ? [ai.selectedKbId] : undefined,
          top_k: 5,
        }),
      });
      ai.ragTestResults = res.results || [];
    } catch (err) {
      showSystemToast('Error en prueba RAG', (err as Error).message, 'danger');
    } finally {
      ai.ragSearching = false;
      rerender();
    }
  });

  // Selector de Agente IA
  document.getElementById('ai-agent-selector')?.addEventListener('change', (ev) => {
    ai.selectedAgentId = Number((ev.target as HTMLSelectElement).value) || null;
    ai.simMessages = [];
    rerender();
  });

  // Nuevo Agente IA
  document.getElementById('btn-ai-new-agent')?.addEventListener('click', async () => {
    const name = window.prompt('Nombre del nuevo Agente IA Conversacional (ej. Asistente de Ventas):');
    if (!name || !name.trim()) return;
    try {
      const res = await apiFetch<{ agent: AiBotAgentItem }>('/api/ai-agents', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          channel: 'all',
          is_active: false,
          tone: 'profesional',
          kb_ids_json: ai.selectedKbId ? [ai.selectedKbId] : [],
          system_prompt:
            'Eres el asistente virtual oficial de la empresa. Responde de forma clara y cordial usando únicamente la Base de Conocimientos.',
        }),
      });
      await loadAiKnowledgeAndAgents(ai, apiFetch);
      ai.selectedAgentId = res.agent.id;
      ai.simMessages = [];
      showSystemToast('Agente IA Creado', `Se creó "${res.agent.name}".`, 'success');
      rerender();
    } catch (err) {
      showSystemToast('Error creando agente', (err as Error).message, 'danger');
    }
  });

  // Eliminar Agente IA
  document.getElementById('btn-ai-delete-agent')?.addEventListener('click', async () => {
    const id = Number(document.getElementById('btn-ai-delete-agent')?.getAttribute('data-agent-id'));
    if (!id) return;
    const ok = await showSystemConfirmModal({
      title: 'Eliminar Agente IA',
      description: '¿Seguro que deseas eliminar este Agente IA conversacional?',
      confirmLabel: 'Eliminar',
      cancelLabel: 'Cancelar',
      danger: true,
    });
    if (!ok) return;
    try {
      await apiFetch(`/api/ai-agents/${id}`, { method: 'DELETE' });
      await loadAiKnowledgeAndAgents(ai, apiFetch);
      ai.simMessages = [];
      showSystemToast('Agente Eliminado', 'El agente IA fue eliminado.', 'info');
      rerender();
    } catch (err) {
      showSystemToast('Error eliminando agente', (err as Error).message, 'danger');
    }
  });

  // Guardar Agente IA
  document.getElementById('ai-agent-form')?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (!ai.selectedAgentId) return;
    const kbIds: number[] = [];
    document.querySelectorAll<HTMLInputElement>('.js-ai-ag-kb-check:checked').forEach((chk) => {
      const n = Number(chk.value);
      if (n > 0) kbIds.push(n);
    });
    const kwRaw = (document.getElementById('ai-ag-handoff-kw') as HTMLInputElement | null)?.value || '';
    const handoffKeywords = kwRaw
      .split(',')
      .map((k) => k.trim())
      .filter(Boolean);

    try {
      await apiFetch(`/api/ai-agents/${ai.selectedAgentId}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: (document.getElementById('ai-ag-name') as HTMLInputElement | null)?.value.trim(),
          channel: (document.getElementById('ai-ag-channel') as HTMLSelectElement | null)?.value || 'all',
          tone: (document.getElementById('ai-ag-tone') as HTMLSelectElement | null)?.value || 'profesional',
          history_window: Number((document.getElementById('ai-ag-history') as HTMLInputElement | null)?.value || 12),
          system_prompt: (document.getElementById('ai-ag-prompt') as HTMLTextAreaElement | null)?.value.trim() || '',
          kb_ids_json: kbIds,
          handoff_keywords_json: handoffKeywords,
          fallback_message: (document.getElementById('ai-ag-fallback') as HTMLInputElement | null)?.value.trim() || '',
          is_active: Boolean((document.getElementById('ai-ag-active') as HTMLInputElement | null)?.checked),
          auto_handoff_enabled: Boolean(
            (document.getElementById('ai-ag-auto-handoff') as HTMLInputElement | null)?.checked
          ),
        }),
      });
      await loadAiKnowledgeAndAgents(ai, apiFetch);
      showSystemToast('Agente IA Guardado', 'La configuración conversacional ha sido actualizada.', 'success');
      rerender();
    } catch (err) {
      showSystemToast('Error guardando agente', (err as Error).message, 'danger');
    }
  });

  // Reiniciar simulador IA
  document.getElementById('btn-ai-sim-reset')?.addEventListener('click', () => {
    ai.simMessages = [];
    rerender();
  });

  // Enviar mensaje en simulador IA
  document.getElementById('ai-sim-form')?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (!ai.selectedAgentId || ai.simSending) return;
    const input = document.getElementById('ai-sim-input') as HTMLInputElement | null;
    const text = input?.value.trim() || '';
    if (!text) return;

    const historyPayload = ai.simMessages.map((m) => ({ role: m.role, content: m.content }));
    ai.simMessages.push({ role: 'user', content: text });
    ai.simSending = true;
    rerender();

    try {
      const res = await apiFetch<{
        replyText: string;
        citations: RetrievedChunkView[];
        handoffTriggered: boolean;
        latencyMs?: number;
        model?: string;
      }>(`/api/ai-agents/${ai.selectedAgentId}/simulate`, {
        method: 'POST',
        body: JSON.stringify({ message: text, history: historyPayload }),
      });
      ai.simMessages.push({
        role: 'assistant',
        content: res.replyText || 'Sin respuesta.',
        citations: res.citations || [],
        handoffTriggered: res.handoffTriggered,
        latencyMs: res.latencyMs,
        model: res.model,
      });
    } catch (err) {
      ai.simMessages.push({
        role: 'assistant',
        content: `Error simulando IA: ${(err as Error).message}`,
      });
    } finally {
      ai.simSending = false;
      rerender();
      const log = document.getElementById('ai-sim-chat-log');
      if (log) log.scrollTop = log.scrollHeight;
    }
  });
}
