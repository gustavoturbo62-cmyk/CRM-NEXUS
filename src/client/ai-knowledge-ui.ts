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
  createKbDocType: 'none' | 'text' | 'faq' | 'file' | 'url';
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
    createKbDocType: 'none',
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

export function renderCreateKnowledgeBaseTabHtml(ai: AiBotWorkspaceState): string {
  const dt = ai.createKbDocType || 'none';
  return `
    <div style="display:flex;flex-direction:column;gap:1rem;max-width:920px;">
      <div class="crm-widget" style="padding:1.1rem 1.25rem;border-radius:var(--radius-xl);display:flex;align-items:center;justify-content:space-between;gap:0.75rem;flex-wrap:wrap;">
        <div style="display:flex;align-items:center;gap:0.7rem;">
          <span class="wa-mode-icon" style="background:color-mix(in srgb, var(--widget-accent) 16%, transparent);color:var(--widget-accent);">
            ${svgIcon('plus', 18)}
          </span>
          <div>
            <strong style="font-size:1rem;">Crear Nueva Base de Conocimientos</strong>
            <p class="text-muted" style="margin:0;font-size:0.8rem;">
              Define el nombre, alcance y opcionalmente carga tu primer documento (Texto, FAQ, PDF/TXT/MD/CSV o URL) para que el Agente IA pueda consultarlo al instante.
            </p>
          </div>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" id="btn-create-kb-back">
          ${svgIcon('arrowLeft', 14)}
          <span>Ver Bases Existentes (${ai.bases.length})</span>
        </button>
      </div>

      <form id="create-kb-full-form" class="crm-widget" style="padding:1.25rem;border-radius:var(--radius-xl);display:flex;flex-direction:column;gap:1rem;">
        <div class="crm-grid-2" style="gap:0.85rem;">
          <div>
            <label class="form-label" for="new-kb-name">Nombre de la Base de Conocimientos</label>
            <input type="text" id="new-kb-name" class="form-control" placeholder="Ej. Catálogo de Productos y Precios 2026" required />
          </div>
          <div style="display:flex;align-items:flex-end;padding-bottom:0.35rem;">
            <label style="display:flex;align-items:center;gap:0.5rem;font-size:0.84rem;cursor:pointer;">
              <input type="checkbox" id="new-kb-active" checked />
              <strong>Activar esta base inmediatamente para el Agente IA</strong>
            </label>
          </div>
        </div>

        <div>
          <label class="form-label" for="new-kb-desc">Descripción y Alcance</label>
          <textarea id="new-kb-desc" class="form-control" rows="2" placeholder="Ej. Contiene tarifas vigentes, tiempos de entrega, garantías y preguntas frecuentes de ventas."></textarea>
        </div>

        <div style="border-top:1px solid var(--widget-border);padding-top:0.9rem;display:flex;flex-direction:column;gap:0.75rem;">
          <div>
            <strong style="font-size:0.9rem;">Contenido Inicial (Opcional)</strong>
            <p class="text-muted" style="margin:0.15rem 0 0;font-size:0.77rem;">
              Puedes crear la base vacía o indexar tu primer documento ahora mismo.
            </p>
          </div>

          <div style="display:flex;gap:0.45rem;flex-wrap:wrap;">
            <button type="button" class="btn btn-sm ${dt === 'none' ? 'btn-primary' : 'btn-secondary'} js-new-kb-doctype" data-dt="none">Solo crear base</button>
            <button type="button" class="btn btn-sm ${dt === 'text' ? 'btn-primary' : 'btn-secondary'} js-new-kb-doctype" data-dt="text">${svgIcon('fileText', 13)}<span>Texto Libre</span></button>
            <button type="button" class="btn btn-sm ${dt === 'faq' ? 'btn-primary' : 'btn-secondary'} js-new-kb-doctype" data-dt="faq">${svgIcon('messageSquare', 13)}<span>FAQ</span></button>
            <button type="button" class="btn btn-sm ${dt === 'file' ? 'btn-primary' : 'btn-secondary'} js-new-kb-doctype" data-dt="file">${svgIcon('uploadCloud', 13)}<span>PDF / TXT / MD / CSV</span></button>
            <button type="button" class="btn btn-sm ${dt === 'url' ? 'btn-primary' : 'btn-secondary'} js-new-kb-doctype" data-dt="url">${svgIcon('link', 13)}<span>URL Web</span></button>
          </div>

          ${
            dt === 'text'
              ? `
                <div>
                  <label class="form-label" for="new-kb-doc-title">Título del Documento Inicial</label>
                  <input type="text" id="new-kb-doc-title" class="form-control" placeholder="Ej. Información de la Empresa" required />
                </div>
                <div>
                  <label class="form-label" for="new-kb-doc-content">Contenido</label>
                  <textarea id="new-kb-doc-content" class="form-control" rows="5" placeholder="Pega aquí la información que la IA debe conocer..." required></textarea>
                </div>
              `
              : dt === 'faq'
              ? `
                <div>
                  <label class="form-label" for="new-kb-faq-q">Pregunta Frecuente</label>
                  <input type="text" id="new-kb-faq-q" class="form-control" placeholder="Ej. ¿Qué servicios ofrecen y cuáles son los precios?" required />
                </div>
                <div>
                  <label class="form-label" for="new-kb-faq-a">Respuesta Oficial</label>
                  <textarea id="new-kb-faq-a" class="form-control" rows="4" placeholder="Escribe la respuesta exacta que debe dar el asistente..." required></textarea>
                </div>
              `
              : dt === 'file'
              ? `
                <div class="crm-grid-2" style="gap:0.75rem;">
                  <div>
                    <label class="form-label" for="new-kb-file-title">Título (opcional)</label>
                    <input type="text" id="new-kb-file-title" class="form-control" placeholder="Ej. Manual Comercial PDF" />
                  </div>
                  <div>
                    <label class="form-label" for="new-kb-file-input">Archivo PDF, TXT, MD o CSV</label>
                    <input type="file" id="new-kb-file-input" class="form-control" accept=".pdf,.txt,.md,.csv,application/pdf,text/plain,text/markdown,text/csv" required />
                  </div>
                </div>
              `
              : dt === 'url'
              ? `
                <div class="crm-grid-2" style="gap:0.75rem;">
                  <div>
                    <label class="form-label" for="new-kb-url-title">Título (opcional)</label>
                    <input type="text" id="new-kb-url-title" class="form-control" placeholder="Ej. Sitio Web Oficial" />
                  </div>
                  <div>
                    <label class="form-label" for="new-kb-url-input">URL Pública</label>
                    <input type="url" id="new-kb-url-input" class="form-control" placeholder="https://tuempresa.com" required />
                  </div>
                </div>
              `
              : ''
          }
        </div>

        <div style="display:flex;justify-content:flex-end;gap:0.5rem;padding-top:0.5rem;border-top:1px solid var(--widget-border);">
          <button type="submit" class="btn btn-primary" id="btn-create-kb-submit">
            ${svgIcon('save', 15)}
            <span>${dt === 'none' ? 'Crear Base de Conocimientos' : 'Crear Base e Indexar Documento'}</span>
          </button>
        </div>
      </form>
    </div>
  `;
}

export function renderAiAgentTabHtml(ai: AiBotWorkspaceState): string {
  const agent = ai.agents.find((a) => a.id === ai.selectedAgentId) || ai.agents[0] || null;
  const linkedKbIds = agent ? parseNumArray(agent.kb_ids_json) : [];
  const handoffKeywords = agent ? parseStrArray(agent.handoff_keywords_json).join(', ') : '';
  const doRules = agent ? parseStrArray(agent.do_rules_json) : [];
  const dontRules = agent ? parseStrArray(agent.dont_rules_json) : [];

  const renderRuleRow = (text: string, listType: 'do' | 'dont') =>
    `<div class="js-ai-rule-row" data-rule-type="${listType}" data-rule-text="${escapeHtml(text)}" style="display:flex;align-items:center;justify-content:space-between;gap:0.5rem;padding:0.42rem 0.65rem;border-radius:10px;border:1px solid var(--widget-border);background:var(--widget-bg);font-size:0.79rem;">
      <span style="flex:1;line-height:1.35;">${escapeHtml(text)}</span>
      <button type="button" class="btn-icon-circle js-remove-ai-rule" aria-label="Quitar regla" style="width:24px;height:24px;flex-shrink:0;">${svgIcon('close', 12)}</button>
    </div>`;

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
                    <textarea id="ai-ag-prompt" class="form-control" rows="3" placeholder="Define el rol, límites, estilo y reglas de negocio del asistente...">${escapeHtml(
                      agent.system_prompt
                    )}</textarea>
                  </div>

                  <!-- Condiciones: Qué DEBE hacer y Qué NO debe hacer -->
                  <div class="crm-grid-2" style="gap:0.75rem;align-items:start;">
                    <!-- Qué DEBE hacer -->
                    <div style="padding:0.8rem;border-radius:14px;border:1px solid color-mix(in srgb, #10b981 35%, var(--widget-border));background:color-mix(in srgb, #10b981 5%, var(--widget-bg));display:flex;flex-direction:column;gap:0.55rem;">
                      <div style="display:flex;align-items:center;gap:0.4rem;">
                        <span style="color:#10b981;display:inline-flex;">${svgIcon('checkCircle', 15)}</span>
                        <strong style="font-size:0.84rem;">Qué DEBE hacer</strong>
                      </div>
                      <div id="ai-do-rules-list" style="display:flex;flex-direction:column;gap:0.4rem;">
                        ${doRules.map((r) => renderRuleRow(r, 'do')).join('')}
                      </div>
                      <div style="display:flex;gap:0.35rem;">
                        <input type="text" id="ai-do-rule-input" class="form-control" style="font-size:0.78rem;padding:0.4rem 0.6rem;" placeholder="Ej. Saludar cordialmente y pedir nombre" />
                        <button type="button" class="btn btn-secondary btn-sm" id="btn-add-do-rule" style="white-space:nowrap;">${svgIcon('plus', 13)}<span>Agregar</span></button>
                      </div>
                      <div style="display:flex;flex-wrap:wrap;gap:0.3rem;">
                        <button type="button" class="badge badge-neutral js-preset-rule" data-rule-type="do" data-rule-text="Responder en máximo 3 párrafos cortos y claros" style="cursor:pointer;border:none;font-size:0.68rem;">+ Respuestas breves</button>
                        <button type="button" class="badge badge-neutral js-preset-rule" data-rule-type="do" data-rule-text="Pedir nombre y correo cuando el cliente solicite cotización" style="cursor:pointer;border:none;font-size:0.68rem;">+ Capturar datos</button>
                        <button type="button" class="badge badge-neutral js-preset-rule" data-rule-type="do" data-rule-text="Confirmar si el cliente tiene alguna otra duda antes de despedirse" style="cursor:pointer;border:none;font-size:0.68rem;">+ Cierre cordial</button>
                      </div>
                    </div>

                    <!-- Qué NO debe hacer -->
                    <div style="padding:0.8rem;border-radius:14px;border:1px solid color-mix(in srgb, #ef4444 35%, var(--widget-border));background:color-mix(in srgb, #ef4444 5%, var(--widget-bg));display:flex;flex-direction:column;gap:0.55rem;">
                      <div style="display:flex;align-items:center;gap:0.4rem;">
                        <span style="color:#ef4444;display:inline-flex;">${svgIcon('xCircle', 15)}</span>
                        <strong style="font-size:0.84rem;">Qué NO debe hacer</strong>
                      </div>
                      <div id="ai-dont-rules-list" style="display:flex;flex-direction:column;gap:0.4rem;">
                        ${dontRules.map((r) => renderRuleRow(r, 'dont')).join('')}
                      </div>
                      <div style="display:flex;gap:0.35rem;">
                        <input type="text" id="ai-dont-rule-input" class="form-control" style="font-size:0.78rem;padding:0.4rem 0.6rem;" placeholder="Ej. No inventar precios ni descuentos" />
                        <button type="button" class="btn btn-secondary btn-sm" id="btn-add-dont-rule" style="white-space:nowrap;">${svgIcon('plus', 13)}<span>Agregar</span></button>
                      </div>
                      <div style="display:flex;flex-wrap:wrap;gap:0.3rem;">
                        <button type="button" class="badge badge-neutral js-preset-rule" data-rule-type="dont" data-rule-text="No inventar precios, fechas ni promociones fuera de la Base de Conocimientos" style="cursor:pointer;border:none;font-size:0.68rem;">+ No inventar precios</button>
                        <button type="button" class="badge badge-neutral js-preset-rule" data-rule-type="dont" data-rule-text="No hablar ni opinar sobre empresas de la competencia" style="cursor:pointer;border:none;font-size:0.68rem;">+ No mencionar competencia</button>
                        <button type="button" class="badge badge-neutral js-preset-rule" data-rule-type="dont" data-rule-text="No prometer entregas ni reembolsos sin validación de un asesor" style="cursor:pointer;border:none;font-size:0.68rem;">+ No prometer reembolsos</button>
                      </div>
                    </div>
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

          <div id="ai-sim-chat-log" style="flex:1;min-height:320px;max-height:480px;overflow-y:auto;display:flex;flex-direction:column;gap:0.55rem;padding:0.85rem;border-radius:14px;border:1px solid var(--widget-border);background:color-mix(in srgb, var(--widget-bg) 85%, transparent);">
            ${
              ai.simMessages.length === 0
                ? `<div class="text-muted" style="text-align:center;margin:auto;font-size:0.8rem;max-width:260px;">Escribe un mensaje abajo para conversar con tu Agente IA y ver qué fragmentos de tu Base de Conocimientos utiliza.</div>`
                : ai.simMessages
                    .map((m) => {
                      const isUser = m.role === 'user';
                      const bubbleStyle = isUser
                        ? 'align-self:flex-end;width:fit-content;max-width:82%;padding:0.55rem 0.85rem;border-radius:16px 16px 4px 16px;font-size:0.83rem;line-height:1.45;background:var(--btn-bg);color:var(--btn-text);box-shadow:0 2px 6px rgba(0,0,0,0.08);'
                        : 'align-self:flex-start;width:fit-content;max-width:85%;padding:0.55rem 0.85rem;border-radius:16px 16px 16px 4px;font-size:0.83rem;line-height:1.45;background:var(--widget-bg);border:1px solid var(--widget-border);box-shadow:0 2px 6px rgba(0,0,0,0.04);';
                      const handoffHtml = m.handoffTriggered
                        ? `<div style="margin-top:0.4rem;"><span class="badge badge-warning" style="font-size:0.66rem;">Derivación a Asesor Humano activada</span></div>`
                        : '';
                      const citationsHtml =
                        !isUser && m.citations && m.citations.length > 0
                          ? `<details style="margin-top:0.4rem;font-size:0.72rem;" class="text-muted"><summary style="cursor:pointer;">Fuentes usadas (${m.citations.length})${
                              m.latencyMs ? ` • ${m.latencyMs} ms` : ''
                            }</summary><div style="display:flex;flex-direction:column;gap:0.3rem;margin-top:0.35rem;">${m.citations
                              .map(
                                (c) =>
                                  `<div style="padding:0.35rem 0.5rem;border-radius:8px;border:1px solid var(--widget-border);"><strong>${escapeHtml(
                                    c.documentTitle
                                  )}</strong> (${(c.score * 100).toFixed(0)}%): ${escapeHtml(
                                    c.content.slice(0, 140)
                                  )}${c.content.length > 140 ? '...' : ''}</div>`
                              )
                              .join('')}</div></details>`
                          : '';
                      return `<div style="${bubbleStyle}"><div style="white-space:pre-wrap;word-break:break-word;">${escapeHtml(
                        m.content
                      )}</div>${handoffHtml}${citationsHtml}</div>`;
                    })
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
  rerender: () => void,
  onSwitchTab?: (tab: 'flows' | 'knowledge' | 'create-knowledge' | 'ai-agent') => void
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

  // Botón "+ Nueva Base" → abre la pestaña dedicada "Crear Base de Conocimientos"
  document.getElementById('btn-kb-new-base')?.addEventListener('click', () => {
    if (onSwitchTab) {
      onSwitchTab('create-knowledge');
    }
  });

  // Volver desde "Crear Base de Conocimientos" a la lista
  document.getElementById('btn-create-kb-back')?.addEventListener('click', () => {
    if (onSwitchTab) {
      onSwitchTab('knowledge');
    }
  });

  // Selector de documento inicial en pestaña "Crear Base de Conocimientos"
  document.querySelectorAll('.js-new-kb-doctype').forEach((btn) => {
    btn.addEventListener('click', () => {
      const dt = btn.getAttribute('data-dt') as AiBotWorkspaceState['createKbDocType'];
      if (dt) {
        ai.createKbDocType = dt;
        rerender();
      }
    });
  });

  // Envío del formulario completo de "Crear Base de Conocimientos"
  document.getElementById('create-kb-full-form')?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const submitBtn = document.getElementById('btn-create-kb-submit') as HTMLButtonElement | null;
    if (submitBtn) submitBtn.disabled = true;

    try {
      const name = (document.getElementById('new-kb-name') as HTMLInputElement | null)?.value.trim() || '';
      const description = (document.getElementById('new-kb-desc') as HTMLTextAreaElement | null)?.value.trim() || '';
      const is_active = Boolean((document.getElementById('new-kb-active') as HTMLInputElement | null)?.checked);
      if (!name) throw new Error('Ingresa el nombre de la Base de Conocimientos.');

      const res = await apiFetch<{ base: AiKnowledgeBaseItem }>('/api/knowledge/bases', {
        method: 'POST',
        body: JSON.stringify({ name, description, is_active }),
      });

      const newKbId = res.base.id;
      const dt = ai.createKbDocType || 'none';
      if (dt !== 'none') {
        const docBody: Record<string, any> = { kb_id: newKbId, source_type: dt };
        if (dt === 'text') {
          docBody.title = (document.getElementById('new-kb-doc-title') as HTMLInputElement | null)?.value.trim() || '';
          docBody.raw_content =
            (document.getElementById('new-kb-doc-content') as HTMLTextAreaElement | null)?.value.trim() || '';
        } else if (dt === 'faq') {
          docBody.faq_question =
            (document.getElementById('new-kb-faq-q') as HTMLInputElement | null)?.value.trim() || '';
          docBody.faq_answer =
            (document.getElementById('new-kb-faq-a') as HTMLTextAreaElement | null)?.value.trim() || '';
          docBody.title = docBody.faq_question;
        } else if (dt === 'file') {
          const fileInput = document.getElementById('new-kb-file-input') as HTMLInputElement | null;
          const file = fileInput?.files?.[0];
          if (!file) throw new Error('Selecciona un archivo PDF, TXT, MD o CSV.');
          const dataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => reject(new Error('No se pudo leer el archivo.'));
            reader.readAsDataURL(file);
          });
          docBody.title =
            (document.getElementById('new-kb-file-title') as HTMLInputElement | null)?.value.trim() || file.name;
          docBody.file_name = file.name;
          docBody.file_mime = file.type;
          docBody.file_data_url = dataUrl;
        } else if (dt === 'url') {
          docBody.title = (document.getElementById('new-kb-url-title') as HTMLInputElement | null)?.value.trim() || '';
          docBody.source_url =
            (document.getElementById('new-kb-url-input') as HTMLInputElement | null)?.value.trim() || '';
        }

        await apiFetch('/api/knowledge/documents', {
          method: 'POST',
          body: JSON.stringify(docBody),
        });
      }

      ai.createKbDocType = 'none';
      await loadAiKnowledgeAndAgents(ai, apiFetch);
      ai.selectedKbId = newKbId;
      showSystemToast(
        'Base de Conocimientos Creada',
        dt === 'none'
          ? `Se creó "${res.base.name}". Ya puedes agregarle documentos.`
          : `Se creó "${res.base.name}" y se indexó su documento inicial.`,
        'success'
      );
      if (onSwitchTab) {
        onSwitchTab('knowledge');
      } else {
        rerender();
      }
    } catch (err) {
      showSystemToast('Error creando Base de Conocimientos', (err as Error).message, 'danger');
    } finally {
      if (submitBtn) submitBtn.disabled = false;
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

  // Gestión interactiva en vivo de reglas "Qué DEBE hacer" y "Qué NO debe hacer"
  const appendRuleDom = (listType: 'do' | 'dont', rawText: string) => {
    const text = rawText.trim();
    if (!text) return;
    const listEl = document.getElementById(listType === 'do' ? 'ai-do-rules-list' : 'ai-dont-rules-list');
    if (!listEl) return;
    const existing = Array.from(listEl.querySelectorAll<HTMLElement>('.js-ai-rule-row')).some(
      (el) => (el.getAttribute('data-rule-text') || '').toLowerCase() === text.toLowerCase()
    );
    if (existing) return;
    const row = document.createElement('div');
    row.className = 'js-ai-rule-row';
    row.setAttribute('data-rule-type', listType);
    row.setAttribute('data-rule-text', text);
    row.style.cssText =
      'display:flex;align-items:center;justify-content:space-between;gap:0.5rem;padding:0.42rem 0.65rem;border-radius:10px;border:1px solid var(--widget-border);background:var(--widget-bg);font-size:0.79rem;';
    row.innerHTML = `<span style="flex:1;line-height:1.35;">${escapeHtml(
      text
    )}</span><button type="button" class="btn-icon-circle js-remove-ai-rule" aria-label="Quitar regla" style="width:24px;height:24px;flex-shrink:0;">${svgIcon(
      'close',
      12
    )}</button>`;
    row.querySelector('.js-remove-ai-rule')?.addEventListener('click', () => row.remove());
    listEl.appendChild(row);
  };

  document.querySelectorAll('.js-remove-ai-rule').forEach((btn) => {
    btn.addEventListener('click', () => {
      btn.closest('.js-ai-rule-row')?.remove();
    });
  });

  document.getElementById('btn-add-do-rule')?.addEventListener('click', () => {
    const inp = document.getElementById('ai-do-rule-input') as HTMLInputElement | null;
    if (inp && inp.value.trim()) {
      appendRuleDom('do', inp.value);
      inp.value = '';
      inp.focus();
    }
  });

  document.getElementById('btn-add-dont-rule')?.addEventListener('click', () => {
    const inp = document.getElementById('ai-dont-rule-input') as HTMLInputElement | null;
    if (inp && inp.value.trim()) {
      appendRuleDom('dont', inp.value);
      inp.value = '';
      inp.focus();
    }
  });

  document.querySelectorAll('.js-preset-rule').forEach((btn) => {
    btn.addEventListener('click', () => {
      const type = (btn.getAttribute('data-rule-type') === 'dont' ? 'dont' : 'do') as 'do' | 'dont';
      const txt = btn.getAttribute('data-rule-text') || '';
      appendRuleDom(type, txt);
    });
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
    const doRules: string[] = [];
    document.querySelectorAll<HTMLElement>('#ai-do-rules-list .js-ai-rule-row').forEach((el) => {
      const t = (el.getAttribute('data-rule-text') || '').trim();
      if (t) doRules.push(t);
    });
    const dontRules: string[] = [];
    document.querySelectorAll<HTMLElement>('#ai-dont-rules-list .js-ai-rule-row').forEach((el) => {
      const t = (el.getAttribute('data-rule-text') || '').trim();
      if (t) dontRules.push(t);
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
          do_rules_json: doRules,
          dont_rules_json: dontRules,
          handoff_keywords_json: handoffKeywords,
          fallback_message: (document.getElementById('ai-ag-fallback') as HTMLInputElement | null)?.value.trim() || '',
          is_active: Boolean((document.getElementById('ai-ag-active') as HTMLInputElement | null)?.checked),
          auto_handoff_enabled: Boolean(
            (document.getElementById('ai-ag-auto-handoff') as HTMLInputElement | null)?.checked
          ),
        }),
      });
      await loadAiKnowledgeAndAgents(ai, apiFetch);
      showSystemToast('Agente IA Guardado', 'La configuración y reglas conversacionales han sido actualizadas.', 'success');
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
