import { BotFlowItem, BotNodeItem, BotNodeType, UserItem, CrmTagItem } from './types';
import { svgIcon, IconName } from './icons';
import { showSystemToast, showSystemConfirmModal, showSystemFormModal } from './theme-engine';
import {
  AiBotWorkspaceState,
  createInitialAiBotWorkspaceState,
  loadAiKnowledgeAndAgents,
  renderKnowledgeBaseTabHtml,
  renderCreateKnowledgeBaseTabHtml,
  renderAiAgentTabHtml,
  bindAiKnowledgeAndAgentEvents,
} from './ai-knowledge-ui';

export interface SimulatedTranscriptItem {
  sender: 'customer' | 'bot' | 'system';
  text: string;
  nodeType?: string;
  header?: string;
  footer?: string;
  buttons?: Array<{ id: string; title: string; description?: string }>;
  listLabel?: string;
  cta?: { label: string; url: string };
  media?: { type: string; url: string; filename?: string };
  location?: { name: string; address?: string; lat?: string; lng?: string };
  template?: { name: string; lang: string };
  flow?: { id: string; cta: string };
}

export interface BotBuilderState {
  activeModuleTab: 'flows' | 'knowledge' | 'create-knowledge' | 'ai-agent';
  aiWorkspace: AiBotWorkspaceState;
  flows: BotFlowItem[];
  selectedFlowId: number | null;
  activeView: 'builder' | 'script';
  selectedNodeId: string | null;
  insertMenuAfterIndex: number | null; // -1 = start, 0..n = after node index
  simulatorOpen: boolean;
  simulatorInput: string;
  simulatorMessages: string[];
  simulatorTranscript: SimulatedTranscriptItem[];
  flowsDrawerOpen?: boolean;
  triggerDrawerOpen?: boolean;
  canvasZoom?: number;
  loading: boolean;
}

export function createInitialBotBuilderState(): BotBuilderState {
  return {
    activeModuleTab: 'flows',
    aiWorkspace: createInitialAiBotWorkspaceState(),
    flows: [],
    selectedFlowId: null,
    activeView: 'builder',
    selectedNodeId: null,
    insertMenuAfterIndex: null,
    simulatorOpen: false,
    simulatorInput: '',
    simulatorMessages: [],
    simulatorTranscript: [],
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

function parseNodes(raw: BotNodeItem[] | string | undefined): BotNodeItem[] {
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'string') {
    try {
      const p = JSON.parse(raw);
      return Array.isArray(p) ? p : [];
    } catch {
      return [];
    }
  }
  return [];
}

function parseKeywords(raw: string[] | string | undefined): string[] {
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'string') {
    try {
      const p = JSON.parse(raw);
      return Array.isArray(p) ? p : [];
    } catch {
      return [];
    }
  }
  return [];
}

const NODE_META: Record<
  BotNodeType,
  {
    title: string;
    badge: string;
    color: string;
    icon: IconName;
    category: 'Flow' | 'Octuvia & Interactivos' | 'Action' | 'Flow Action';
  }
> = {
  bot_says: { title: 'Bot Dice (Texto)', badge: 'Flow', color: '#10b981', icon: 'bot', category: 'Flow' },
  customer_says: { title: 'Capturar Dato → CRM', badge: 'Flow', color: '#3b82f6', icon: 'user', category: 'Flow' },
  menu_options: { title: 'Menú Numerado', badge: 'Flow', color: '#0ea5e9', icon: 'listChecks', category: 'Flow' },
  interactive_buttons: { title: 'Botones Interactivos (3)', badge: 'Octuvia', color: '#4f46e5', icon: 'sparkles', category: 'Octuvia & Interactivos' },
  interactive_list: { title: 'Lista Desplegable (10)', badge: 'Octuvia', color: '#0284c7', icon: 'listChecks', category: 'Octuvia & Interactivos' },
  cta_url_button: { title: 'Botón CTA Enlace URL', badge: 'Octuvia', color: '#2563eb', icon: 'externalLink', category: 'Octuvia & Interactivos' },
  send_media: { title: 'Enviar Multimedia / PDF', badge: 'Octuvia', color: '#0d9488', icon: 'image', category: 'Octuvia & Interactivos' },
  octuvia_template: { title: 'Plantilla Octuvia / Meta', badge: 'Octuvia', color: '#7c3aed', icon: 'fileText', category: 'Octuvia & Interactivos' },
  octuvia_flow: { title: 'WhatsApp Flow (Formulario)', badge: 'Octuvia', color: '#9333ea', icon: 'layout', category: 'Octuvia & Interactivos' },
  send_location: { title: 'Enviar Ubicación', badge: 'Octuvia', color: '#059669', icon: 'mapPin', category: 'Octuvia & Interactivos' },
  octuvia_webhook: { title: 'Webhook / API Externa', badge: 'Octuvia', color: '#475569', icon: 'link', category: 'Octuvia & Interactivos' },
  create_ticket: { title: 'Crear Ticket', badge: 'Action', color: '#f59e0b', icon: 'ticket', category: 'Action' },
  assign_agent: { title: 'Asignar a Asesor', badge: 'Action', color: '#ec4899', icon: 'userCheck', category: 'Action' },
  add_tag: { title: 'Aplicar Etiqueta', badge: 'Action', color: '#14b8a6', icon: 'tag', category: 'Action' },
  move_pipeline: { title: 'Mover en Pipeline CRM', badge: 'Action', color: '#6366f1', icon: 'kanban', category: 'Action' },
  decision_box: { title: 'Caja de Decisión', badge: 'Flow Action', color: '#8b5cf6', icon: 'gitBranch', category: 'Flow Action' },
  wait_followup: { title: 'Seguimiento / Espera', badge: 'Follow-up', color: '#f97316', icon: 'clock', category: 'Flow Action' },
  custom_field: { title: 'Guardar Campo', badge: 'Flow Action', color: '#64748b', icon: 'sliders', category: 'Flow Action' },
  ai_agent: { title: 'Agente IA (Conversacional)', badge: 'IA + RAG', color: '#7c3aed', icon: 'sparkles', category: 'Action' },
  end_connection: { title: 'Finalizar Flujo', badge: 'Flow Action', color: '#ef4444', icon: 'xCircle', category: 'Flow Action' },
};

function createDefaultNode(type: BotNodeType): BotNodeItem {
  const id = `node_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
  switch (type) {
    case 'bot_says':
      return { id, type, label: 'Respuesta del Bot', text: 'Hola {{nombre}}, ¿en qué podemos ayudarte hoy?' };
    case 'customer_says':
      return {
        id,
        type,
        label: 'Capturar Dato del Cliente',
        text: 'Por favor, indícanos tu nombre completo o correo para registrarte:',
        variable: 'dato_cliente',
        crm_field: 'full_name',
        placeholder: 'Esperar respuesta...',
      };
    case 'interactive_buttons':
      return {
        id,
        type,
        label: 'Botones de Respuesta',
        header_text: 'Atención Rápida',
        text: 'Hola {{nombre}}, selecciona cómo podemos ayudarte:',
        footer_text: 'Toca un botón para continuar',
        variable: 'boton_seleccionado',
        buttons: [
          { id: 'btn_ventas', title: 'Ventas y Precios' },
          { id: 'btn_soporte', title: 'Soporte Técnico' },
          { id: 'btn_asesor', title: 'Hablar con Asesor' },
        ],
      };
    case 'interactive_list':
      return {
        id,
        type,
        label: 'Lista Interactiva',
        header_text: 'Catálogo de Servicios',
        text: 'Abre la lista para elegir una opción:',
        footer_text: 'Selecciona 1 opción',
        list_button_label: 'Ver opciones',
        variable: 'opcion_lista',
        buttons: [
          { id: 'row_1', title: 'Plan Emprendedor', description: 'Ideal para iniciar con WhatsApp CRM' },
          { id: 'row_2', title: 'Plan Corporativo', description: 'Multi-agente + Bot + Pipeline' },
          { id: 'row_3', title: 'Soporte Prioritario', description: 'Asistencia técnica directa' },
        ],
      };
    case 'cta_url_button':
      return {
        id,
        type,
        label: 'Botón Enlace CTA',
        header_text: 'Acceso Directo',
        text: 'Puedes revisar nuestro catálogo o realizar tu pago aquí:',
        footer_text: 'Enlace seguro',
        cta_label: 'Abrir Catálogo',
        cta_url: 'https://tuempresa.com/catalogo',
      };
    case 'send_media':
      return {
        id,
        type,
        label: 'Enviar Multimedia',
        media_type: 'image',
        media_url: '',
        media_filename: 'catalogo.pdf',
        text: 'Te compartimos este archivo adjunto.',
      };
    case 'octuvia_template':
      return {
        id,
        type,
        label: 'Plantilla Octuvia',
        template_name: 'bienvenida_crm',
        template_lang: 'es',
        template_params: ['{{nombre}}'],
      };
    case 'octuvia_flow':
      return {
        id,
        type,
        label: 'WhatsApp Flow',
        text: 'Completa este formulario rápido sin salir de WhatsApp:',
        flow_id: '',
        flow_cta: 'Completar datos',
        flow_screen: 'WELCOME',
      };
    case 'send_location':
      return {
        id,
        type,
        label: 'Enviar Ubicación',
        location_name: 'Oficina Principal',
        location_address: 'Av. Principal 123',
        location_lat: '-12.0464',
        location_lng: '-77.0428',
      };
    case 'octuvia_webhook':
      return {
        id,
        type,
        label: 'Webhook Externo',
        webhook_method: 'POST',
        webhook_url: 'https://api.tudominio.com/webhook',
      };
    case 'menu_options':
      return {
        id,
        type,
        label: 'Menú Interactivo',
        text: 'Elige una opción escribiendo el número:',
        variable: 'opcion_menu',
        options: ['Ventas y Cotizaciones', 'Soporte Técnico', 'Hablar con un Asesor'],
      };
    case 'decision_box':
      return { id, type, label: 'Evaluar Respuesta', variable: 'respuesta_cliente', condition: 'contains', value: 'soporte' };
    case 'wait_followup':
      return {
        id,
        type,
        label: 'Seguimiento Automático',
        delay_amount: 2,
        delay_unit: 'hours',
        cancel_on_reply: true,
        text: 'Hola {{nombre}}, ¿pudiste revisar la información que te compartimos? Quedamos atentos para ayudarte.',
      };
    case 'create_ticket':
      return { id, type, label: 'Crear Ticket', ticket_category: 'Soporte', ticket_priority: 'medium', ticket_subject: 'Ticket automático desde Bot' };
    case 'assign_agent':
      return { id, type, label: 'Derivar a Humano', text: 'Te estoy conectando con un asesor humano.', pause_bot: true, assigned_user_id: null };
    case 'add_tag':
      return { id, type, label: 'Etiquetar Lead', tag_name: 'Seguimiento' };
    case 'move_pipeline':
      return { id, type, label: 'Crear/Mover Lead', stage_slug: 'in_discussion', deal_amount: 0 };
    case 'custom_field':
      return { id, type, label: 'Guardar Dato', field_name: 'interes', variable: 'respuesta_cliente' };
    case 'ai_agent':
      return {
        id,
        type,
        label: 'Agente IA Conversacional',
        ai_agent_id: null,
        ai_instructions: 'Responde dudas del cliente usando la Base de Conocimientos y deriva a un asesor si solicita atención humana.',
        ai_keep_conversing: true,
      };
    case 'end_connection':
      return { id, type, label: 'Cerrar Flujo', text: 'Gracias por comunicarte con nosotros.', trigger_survey: true };
  }
}

function renderInsertMenuHtml(afterIndex: number): string {
  const categories: Array<'Flow' | 'Octuvia & Interactivos' | 'Action' | 'Flow Action'> = [
    'Octuvia & Interactivos',
    'Flow',
    'Action',
    'Flow Action',
  ];
  return `
    <div class="bot-insert-popover" data-after-index="${afterIndex}">
      ${categories
        .map((cat) => {
          const items = (Object.keys(NODE_META) as BotNodeType[]).filter((k) => NODE_META[k].category === cat);
          return `
            <div class="bot-insert-group">
              <div class="bot-insert-group-title">${cat}</div>
              ${items
                .map((t) => {
                  const meta = NODE_META[t];
                  return `
                    <button type="button" class="bot-insert-option js-bot-add-node" data-node-type="${t}" data-after-index="${afterIndex}">
                      <span class="bot-insert-icon" style="color:${meta.color};">${svgIcon(meta.icon, 14)}</span>
                      <span>${meta.title}</span>
                    </button>
                  `;
                })
                .join('')}
            </div>
          `;
        })
        .join('')}
    </div>
  `;
}

function summarizeNode(node: BotNodeItem): string {
  if (node.type === 'bot_says') return node.text || 'Sin texto configurado';
  if (node.type === 'customer_says') {
    const crmMap: Record<string, string> = {
      full_name: 'Nombre CRM',
      email: 'Correo CRM',
      company: 'Empresa CRM',
      phone: 'Teléfono CRM',
      tax_id: 'DNI/RUC CRM',
      job_position: 'Cargo CRM',
      address: 'Dirección CRM',
      website: 'Web CRM',
      custom: `Campo "${node.field_name || node.variable || 'dato'}"`,
    };
    const dest = node.crm_field && node.crm_field !== 'none' ? crmMap[node.crm_field] || node.crm_field : `{{${node.variable || 'entrada'}}}`;
    return `${node.text ? `${node.text} · ` : ''}Guarda en ${dest}`;
  }
  if (node.type === 'interactive_buttons') {
    const names = (node.buttons || []).map((b) => `[${b.title}]`).join(' ');
    return `${node.text || 'Botones interactivos'}\n${names || 'Sin botones'}`;
  }
  if (node.type === 'interactive_list') {
    return `${node.text || 'Lista desplegable'} • Botón: "${node.list_button_label || 'Ver opciones'}" (${(node.buttons || []).length} ítems)`;
  }
  if (node.type === 'cta_url_button') return `${node.cta_label || 'Abrir enlace'} → ${node.cta_url || 'Sin URL'}`;
  if (node.type === 'send_media') return `Media ${(node.media_type || 'image').toUpperCase()}: ${node.media_filename || node.media_url || 'Sin URL'}`;
  if (node.type === 'octuvia_template') return `Plantilla "${node.template_name || 'sin_nombre'}" (${node.template_lang || 'es'})`;
  if (node.type === 'octuvia_flow') return `Flow ID: ${node.flow_id || 'Sin definir'} • CTA: ${node.flow_cta || 'Abrir'}`;
  if (node.type === 'send_location') return `${node.location_name || 'Ubicación'} (${node.location_lat || '0'}, ${node.location_lng || '0'})`;
  if (node.type === 'octuvia_webhook') return `${node.webhook_method || 'POST'} ${node.webhook_url || 'Sin URL'}`;
  if (node.type === 'menu_options') return `${node.text || 'Opciones'} (${(node.options || []).length} opciones)`;
  if (node.type === 'decision_box') return `Si {{${node.variable || 'entrada'}}} ${node.condition || 'contains'} "${node.value || ''}"`;
  if (node.type === 'wait_followup') {
    const n = Math.max(1, Number(node.delay_amount || 2));
    const u = node.delay_unit === 'days' ? (n === 1 ? 'día' : 'días') : node.delay_unit === 'minutes' ? (n === 1 ? 'min' : 'mins') : n === 1 ? 'hora' : 'horas';
    return `Esperar ${n} ${u}${node.cancel_on_reply !== false ? ' (si no responde)' : ''} → ${node.text ? `"${node.text.slice(0, 60)}"` : 'continuar flujo'}`;
  }
  if (node.type === 'create_ticket') return `Ticket [${node.ticket_priority || 'medium'}] • ${node.ticket_subject || 'Soporte'}`;
  if (node.type === 'assign_agent') return node.pause_bot !== false ? 'Asigna a asesor y pausa Bot' : 'Asigna a asesor';
  if (node.type === 'add_tag') return `Etiqueta: ${node.tag_name || 'Sin definir'}`;
  if (node.type === 'move_pipeline') return `Etapa CRM: ${node.stage_slug || 'new'}`;
  if (node.type === 'custom_field') return `Campo "${node.field_name || ''}" ← {{${node.variable || ''}}}`;
  if (node.type === 'ai_agent') {
    return node.ai_keep_conversing !== false
      ? 'Conversación libre con IA + Base de Conocimientos'
      : 'Respuesta única con IA + Base de Conocimientos';
  }
  if (node.type === 'end_connection') return node.trigger_survey ? 'Finaliza y envía encuesta' : 'Finaliza conversación';
  return '';
}

function ensureGraphLayout(nodes: BotNodeItem[]): BotNodeItem[] {
  const hasAnyEdges = nodes.some(
    (n) =>
      n.is_entry ||
      Boolean(n.next_node_id) ||
      (Array.isArray(n.next_node_ids) && n.next_node_ids.length > 0) ||
      Boolean(n.true_node_id) ||
      Boolean(n.false_node_id) ||
      (Array.isArray(n.buttons) && n.buttons.some((b) => Boolean(b.next_node_id) || (Array.isArray(b.next_node_ids) && b.next_node_ids.length > 0)))
  );

  nodes.forEach((n, idx) => {
    if (typeof n.pos_x !== 'number' || Number.isNaN(n.pos_x)) {
      n.pos_x = 240 + idx * 360;
    }
    if (typeof n.pos_y !== 'number' || Number.isNaN(n.pos_y)) {
      n.pos_y = 140;
    }
    if (!hasAnyEdges) {
      if (idx === 0) n.is_entry = true;
      if (idx < nodes.length - 1 && n.type !== 'end_connection') {
        n.next_node_ids = [nodes[idx + 1].id];
        n.next_node_id = nodes[idx + 1].id;
      }
    }
  });
  return nodes;
}

function renderNodeInternalPortsHtml(node: BotNodeItem, canEdit: boolean): string {
  const portAttrs = (kind: string, extra = '', color = '') =>
    `class="bot-port bot-port-out bot-port-inline ${canEdit ? 'js-bot-port-drag' : ''}" data-port-from="${escapeHtml(node.id)}" data-port-kind="${kind}" ${extra} ${color ? `style="background:${color};"` : ''} title="Arrastra para conectar con otro nodo"`;

  if (node.type === 'interactive_buttons' || node.type === 'interactive_list') {
    const items = node.buttons || [];
    if (items.length === 0) return '';
    return `
      <div class="bot-node-port-list">
        ${items
          .map(
            (b, idx) => `
          <div class="bot-node-port-row">
            <span class="bot-node-port-row-label">${escapeHtml(b.title || `Opción ${idx + 1}`)}</span>
            <span ${portAttrs('button', `data-btn-idx="${idx}"`, '#4f46e5')}></span>
          </div>
        `
          )
          .join('')}
      </div>
    `;
  }

  if (node.type === 'cta_url_button') {
    return `
      <div class="bot-node-port-list">
        <div class="bot-node-port-row is-cta">
          <span class="bot-node-port-row-label">${svgIcon('externalLink', 12)} ${escapeHtml(node.cta_label || 'Abrir enlace')}</span>
          <span ${portAttrs('next', '', '#2563eb')}></span>
        </div>
      </div>
    `;
  }

  if (node.type === 'decision_box') {
    return `
      <div class="bot-node-port-list">
        <div class="bot-node-port-row is-true">
          <span class="bot-node-port-row-label">SI (Se cumple)</span>
          <span ${portAttrs('true', '', '#10b981')}></span>
        </div>
        <div class="bot-node-port-row is-false">
          <span class="bot-node-port-row-label">NO (No cumple)</span>
          <span ${portAttrs('false', '', '#ef4444')}></span>
        </div>
      </div>
    `;
  }

  if (node.type === 'menu_options' && (node.options || []).length > 0) {
    return `
      <div class="bot-node-port-list">
        ${(node.options || [])
          .map(
            (opt, idx) => `
          <div class="bot-node-port-row">
            <span class="bot-node-port-row-label">${idx + 1}. ${escapeHtml(opt)}</span>
            <span ${portAttrs('menu_opt', `data-opt-idx="${idx}"`, '#0ea5e9')}></span>
          </div>
        `
          )
          .join('')}
      </div>
    `;
  }

  return '';
}

function formatNodeTargetLabel(targetId: string | undefined, nodes: BotNodeItem[]): string {
  if (!targetId) return '';
  if (targetId === '__end__') return 'Fin del flujo';
  const node = nodes.find((n) => n.id === targetId);
  if (!node) return '';
  return node.label || NODE_META[node.type]?.title || 'Nodo';
}

function renderStepTargetOptions(nodes: BotNodeItem[], currentNodeId: string, selectedTarget?: string): string {
  const opts = [
    `<option value="" ${!selectedTarget ? 'selected' : ''}>Sin conexión directa</option>`,
    ...nodes
      .map((n) => {
        if (n.id === currentNodeId) return '';
        const title = `${escapeHtml(n.label || NODE_META[n.type]?.title || n.type)} (${escapeHtml(NODE_META[n.type]?.title || n.type)})`;
        return `<option value="${escapeHtml(n.id)}" ${selectedTarget === n.id ? 'selected' : ''}>${title}</option>`;
      })
      .filter(Boolean),
    `<option value="__end__" ${selectedTarget === '__end__' ? 'selected' : ''}>Finalizar flujo (detener rama)</option>`,
  ];
  return opts.join('');
}

function renderNodeBranchChipsHtml(node: BotNodeItem, nodes: BotNodeItem[]): string {
  const chips: string[] = [];
  if (node.type === 'interactive_buttons' || node.type === 'interactive_list') {
    for (const b of node.buttons || []) {
      const lbl = formatNodeTargetLabel(b.next_node_id, nodes);
      if (lbl) {
        chips.push(
          `<span class="bot-branch-chip"><span class="bot-branch-key">${escapeHtml(b.title)}</span> → ${escapeHtml(lbl)}</span>`
        );
      }
    }
  }
  if (node.type === 'decision_box') {
    const tLbl = formatNodeTargetLabel(node.true_node_id, nodes);
    const fLbl = formatNodeTargetLabel(node.false_node_id, nodes);
    if (tLbl) chips.push(`<span class="bot-branch-chip is-true">SI → ${escapeHtml(tLbl)}</span>`);
    if (fLbl) chips.push(`<span class="bot-branch-chip is-false">NO → ${escapeHtml(fLbl)}</span>`);
  }
  if (node.next_node_id) {
    const nLbl = formatNodeTargetLabel(node.next_node_id, nodes);
    if (nLbl) chips.push(`<span class="bot-branch-chip is-jump">Luego → ${escapeHtml(nLbl)}</span>`);
  }
  if (chips.length === 0) return '';
  return `<div class="bot-branch-chips-row">${chips.join('')}</div>`;
}

export function renderBotBuilderModuleHtml(
  botState: BotBuilderState,
  users: UserItem[],
  tags: CrmTagItem[],
  canEdit: boolean
): string {
  const selectedFlow =
    botState.flows.find((f) => f.id === botState.selectedFlowId) || botState.flows[0] || null;
  const nodes = selectedFlow ? ensureGraphLayout(parseNodes(selectedFlow.nodes_json)) : [];
  if (selectedFlow) selectedFlow.nodes_json = nodes;
  const keywords = selectedFlow ? parseKeywords(selectedFlow.trigger_keywords) : [];
  const selectedNode = nodes.find((n) => n.id === botState.selectedNodeId) || null;

  const triggerLabelMap: Record<string, string> = {
    keyword: 'Palabras clave',
    first_message: 'Primer mensaje',
    always: 'Cualquier mensaje',
  };
  const channelLabelMap: Record<string, string> = {
    all: 'WA / FB / IG',
    whatsapp: 'WhatsApp',
    facebook: 'Facebook',
    instagram: 'Instagram',
  };

  const triggerPopoverHtml =
    selectedFlow && botState.triggerDrawerOpen
      ? `
      <div class="bot-flows-card-backdrop js-bot-close-trigger-drawer"></div>
      <div class="bot-trigger-card-drawer" role="dialog" aria-label="Configuración de Disparador">
        <div class="bot-flows-card-header">
          <div style="display:flex;align-items:center;gap:0.5rem;">
            <span class="bot-flows-card-icon">${svgIcon('sliders', 16)}</span>
            <div>
              <strong style="font-size:0.93rem;display:block;">Disparador y Canal</strong>
              <span class="text-muted" style="font-size:0.72rem;">Define cuándo se activa este flujo</span>
            </div>
          </div>
          <button type="button" class="btn-icon-circle js-bot-close-trigger-drawer" aria-label="Cerrar">
            ${svgIcon('close', 14)}
          </button>
        </div>
        <div class="bot-trigger-drawer-body">
          <div class="form-group">
            <label class="form-label">Canal</label>
            <select id="bot-flow-channel" class="form-select" ${canEdit ? '' : 'disabled'}>
              <option value="all" ${selectedFlow.channel === 'all' ? 'selected' : ''}>Todos (WA / FB / IG)</option>
              <option value="whatsapp" ${selectedFlow.channel === 'whatsapp' ? 'selected' : ''}>WhatsApp</option>
              <option value="facebook" ${selectedFlow.channel === 'facebook' ? 'selected' : ''}>Facebook Messenger</option>
              <option value="instagram" ${selectedFlow.channel === 'instagram' ? 'selected' : ''}>Instagram Direct</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Disparador</label>
            <select id="bot-flow-trigger" class="form-select" ${canEdit ? '' : 'disabled'}>
              <option value="keyword" ${selectedFlow.trigger_type === 'keyword' ? 'selected' : ''}>Palabras clave</option>
              <option value="first_message" ${selectedFlow.trigger_type === 'first_message' ? 'selected' : ''}>Primer mensaje del cliente</option>
              <option value="always" ${selectedFlow.trigger_type === 'always' ? 'selected' : ''}>Cualquier mensaje entrante</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Palabras clave (separadas por coma)</label>
            <input
              type="text"
              id="bot-flow-keywords"
              class="form-control"
              value="${escapeHtml(keywords.join(', '))}"
              placeholder="hola, precio, soporte, catalogo"
              ${canEdit ? '' : 'disabled'}
            />
          </div>
        </div>
      </div>
    `
      : '';

  const flowsPopoverHtml = botState.flowsDrawerOpen
    ? `
      <div class="bot-flows-card-backdrop js-bot-close-flows-drawer"></div>
      <div class="bot-flows-card-drawer" role="dialog" aria-label="Flujos de Bot">
        <div class="bot-flows-card-header">
          <div style="display:flex;align-items:center;gap:0.5rem;">
            <span class="bot-flows-card-icon">${svgIcon('bot', 17)}</span>
            <div>
              <strong style="font-size:0.94rem;display:block;">Flujos de Bot</strong>
              <span class="text-muted" style="font-size:0.72rem;">${botState.flows.length} flujo${botState.flows.length === 1 ? '' : 's'} configurado${botState.flows.length === 1 ? '' : 's'}</span>
            </div>
          </div>
          <div style="display:flex;align-items:center;gap:0.4rem;">
            ${
              canEdit
                ? `<button type="button" class="btn btn-primary btn-sm js-bot-create-flow" style="border-radius:999px;" title="Crear nuevo flujo">
                    ${svgIcon('plus', 14)}
                    <span>Nuevo</span>
                  </button>`
                : ''
            }
            <button type="button" class="btn-icon-circle js-bot-close-flows-drawer" aria-label="Cerrar">
              ${svgIcon('close', 14)}
            </button>
          </div>
        </div>
        <div class="bot-flows-card-list">
          ${
            botState.flows.length === 0
              ? `<div class="cx-empty-mini">Sin flujos creados aún.</div>`
              : botState.flows
                  .map((f) => {
                    const isSel = selectedFlow?.id === f.id;
                    const count = parseNodes(f.nodes_json).length;
                    return `
                      <button type="button" class="cx-sub-item ${isSel ? 'active' : ''} js-bot-select-flow" data-flow-id="${f.id}">
                        <div class="cx-sub-item-top">
                          <span class="cx-sub-item-title">${escapeHtml(f.name)}</span>
                          <span class="cx-status-dot ${f.is_active ? 'is-on' : 'is-off'}" title="${f.is_active ? 'Activo' : 'Inactivo'}"></span>
                        </div>
                        <div class="cx-sub-item-meta">
                          <span>${f.channel === 'all' ? 'Todos los canales' : f.channel}</span>
                          <span>${count} pasos</span>
                        </div>
                      </button>
                    `;
                  })
                  .join('')
          }
        </div>
      </div>
    `
    : '';

  const moduleTab = botState.activeModuleTab || 'flows';
  const moduleTabsHtml = `
    <div class="tabs-bar" role="tablist" aria-label="Secciones de Chatbot e IA" style="margin-bottom:0.75rem;">
      <button type="button" role="tab" aria-selected="${moduleTab === 'flows'}"
        class="tab-btn ${moduleTab === 'flows' ? 'active' : ''} js-bot-module-tab" data-bot-tab="flows">
        ${svgIcon('gitBranch', 15)}
        <span>1. Flujos Visuales</span>
      </button>
      <button type="button" role="tab" aria-selected="${moduleTab === 'knowledge'}"
        class="tab-btn ${moduleTab === 'knowledge' ? 'active' : ''} js-bot-module-tab" data-bot-tab="knowledge">
        ${svgIcon('folder', 15)}
        <span>2. Base de Conocimientos</span>
      </button>
      <button type="button" role="tab" aria-selected="${moduleTab === 'create-knowledge'}"
        class="tab-btn ${moduleTab === 'create-knowledge' ? 'active' : ''} js-bot-module-tab" data-bot-tab="create-knowledge">
        ${svgIcon('plus', 15)}
        <span>3. Crear Base de Conocimientos</span>
      </button>
      <button type="button" role="tab" aria-selected="${moduleTab === 'ai-agent'}"
        class="tab-btn ${moduleTab === 'ai-agent' ? 'active' : ''} js-bot-module-tab" data-bot-tab="ai-agent">
        ${svgIcon('sparkles', 15)}
        <span>4. Agente IA Conversacional</span>
      </button>
    </div>
  `;

  if (moduleTab === 'knowledge') {
    return `
      <div class="config-module-container">
        ${moduleTabsHtml}
        ${renderKnowledgeBaseTabHtml(botState.aiWorkspace)}
      </div>
    `;
  }

  if (moduleTab === 'create-knowledge') {
    return `
      <div class="config-module-container">
        ${moduleTabsHtml}
        ${renderCreateKnowledgeBaseTabHtml(botState.aiWorkspace)}
      </div>
    `;
  }

  if (moduleTab === 'ai-agent') {
    return `
      <div class="config-module-container">
        ${moduleTabsHtml}
        ${renderAiAgentTabHtml(botState.aiWorkspace)}
      </div>
    `;
  }

  return `
    <div style="display:flex;flex-direction:column;height:100%;min-height:0;">
      <div style="padding:0.6rem 0.9rem 0;">${moduleTabsHtml}</div>
      <div class="cx-module-shell bot-builder-shell bot-builder-fullwidth" style="flex:1;min-height:0;">
      <!-- Área Principal del Builder (100% Ancho, con Card Abrible de Flujos) -->
      <section class="bot-canvas-workspace">
        ${
          !selectedFlow
            ? `<div class="cx-empty-state">
                ${svgIcon('bot', 36)}
                <h3>Crea tu primer flujo de Chatbot CRM</h3>
                <p>Automatiza respuestas en WhatsApp, Facebook e Instagram, crea tickets y mueve leads en tu pipeline.</p>
                ${
                  canEdit
                    ? `<button type="button" class="btn btn-primary js-bot-create-flow" style="margin-top:0.5rem;border-radius:999px;">
                        ${svgIcon('plus', 15)}
                        <span>Crear Primer Flujo</span>
                       </button>`
                    : ''
                }
               </div>`
            : `
          <!-- Cabecera del Flujo (Card Abrible de Flujos + Título + Pestañas M3 Builder | Script + Controles) -->
          <div class="bot-top-bar">
            <div class="bot-top-bar-left" style="position:relative;">
              <button
                type="button"
                class="bot-flows-trigger-btn ${botState.flowsDrawerOpen ? 'open' : ''} js-bot-toggle-flows-drawer"
                title="Abrir lista de flujos de Bot"
              >
                <span class="bot-flows-trigger-icon">${svgIcon('bot', 16)}</span>
                <span>Flujos</span>
                <span class="bot-flows-trigger-count">${botState.flows.length}</span>
                ${svgIcon('chevronDown', 14)}
              </button>
              ${flowsPopoverHtml}

              <input
                type="text"
                id="bot-flow-name-input"
                class="form-control bot-flow-title-input"
                value="${escapeHtml(selectedFlow.name)}"
                ${canEdit ? '' : 'disabled'}
              />

              <div style="position:relative;">
                <button
                  type="button"
                  class="bot-flows-trigger-btn bot-trigger-pill-btn ${botState.triggerDrawerOpen ? 'open' : ''} js-bot-toggle-trigger-drawer"
                  title="Configurar canal, disparador y palabras clave"
                >
                  <span class="bot-flows-trigger-icon">${svgIcon('sliders', 14)}</span>
                  <span>${channelLabelMap[selectedFlow.channel] || selectedFlow.channel} · ${triggerLabelMap[selectedFlow.trigger_type] || selectedFlow.trigger_type}</span>
                  ${svgIcon('chevronDown', 13)}
                </button>
                ${triggerPopoverHtml}
              </div>

              <div class="tabs-bar cx-tabs-compact" role="tablist">
                <button type="button" role="tab" aria-selected="${botState.activeView === 'builder'}" class="tab-btn ${botState.activeView === 'builder' ? 'active' : ''} js-bot-switch-view" data-view="builder">
                  ${svgIcon('gitBranch', 14)}
                  <span>Builder</span>
                </button>
                <button type="button" role="tab" aria-selected="${botState.activeView === 'script'}" class="tab-btn ${botState.activeView === 'script' ? 'active' : ''} js-bot-switch-view" data-view="script">
                  ${svgIcon('code', 14)}
                  <span>Script</span>
                </button>
              </div>
            </div>

            <div class="bot-top-bar-right">
              <label class="bot-active-toggle" title="Activar o desactivar ejecución automática">
                <input type="checkbox" id="bot-flow-active-toggle" ${selectedFlow.is_active ? 'checked' : ''} ${canEdit ? '' : 'disabled'} />
                <span>${selectedFlow.is_active ? 'Bot Activo' : 'Borrador'}</span>
              </label>

              <button type="button" class="btn btn-secondary btn-sm js-bot-toggle-sim">
                ${svgIcon('play', 14)}
                <span>Simulador</span>
              </button>

              ${
                canEdit
                  ? `<button type="button" class="btn btn-primary btn-sm js-bot-save-flow">
                      ${svgIcon('save', 14)}
                      <span>Guardar</span>
                    </button>
                    <button type="button" class="btn btn-danger btn-sm js-bot-delete-flow" title="Eliminar flujo">
                      ${svgIcon('trash', 14)}
                    </button>`
                  : ''
              }
            </div>
          </div>

          <!-- Cuerpo: Lienzo de Nodos 2D con Conectores Arrastrables o Script JSON + Inspector -->
          <div class="bot-workspace-body">
            ${
              botState.activeView === 'script'
                ? `
                <div class="bot-script-editor-wrap">
                  <textarea id="bot-script-json-editor" class="bot-script-textarea" ${canEdit ? '' : 'disabled'}>${escapeHtml(
                    JSON.stringify(nodes, null, 2)
                  )}</textarea>
                  ${
                    canEdit
                      ? `<div style="display:flex;justify-content:flex-end;margin-top:0.65rem;">
                          <button type="button" class="btn btn-primary btn-sm js-bot-apply-script">
                            ${svgIcon('check', 14)}
                            <span>Aplicar Script al Builder</span>
                          </button>
                         </div>`
                      : ''
                  }
                </div>
                `
                : `
                <div class="bot-canvas-viewport-wrap">
                  ${
                    canEdit
                      ? `<div class="bot-canvas-top-actions">
                          <div style="position:relative;">
                            <button type="button" class="btn btn-primary btn-sm js-bot-open-insert" data-after-index="${nodes.length - 1}" style="border-radius:999px;box-shadow:0 6px 18px rgba(79,70,229,0.28);">
                              ${svgIcon('plus', 14)}
                              <span>Agregar Nodo</span>
                            </button>
                            ${botState.insertMenuAfterIndex === nodes.length - 1 ? renderInsertMenuHtml(nodes.length - 1) : ''}
                          </div>
                          <span class="bot-canvas-hint-pill">Arrastra nodos para mover · Jala los círculos para conectar · Clic en cable para desconectar</span>
                         </div>`
                      : ''
                  }

                  <div class="bot-dotted-canvas bot-dotted-canvas-horizontal" id="bot-horizontal-canvas">
                    <div class="bot-h-stage bot-graph-stage" id="bot-h-stage" style="transform:scale(${Number(botState.canvasZoom || 1)});transform-origin:top left;">
                      <svg class="bot-branch-svg-overlay" id="bot-branch-svg-overlay"></svg>

                      <!-- Nodo Inicio Arrastrable/Conectado -->
                      <div class="bot-start-node-h bot-graph-node" data-node-id="__start__" style="left:48px;top:175px;" title="Inicio del flujo: jala el conector verde hacia uno o más nodos">
                        <div class="bot-start-flag">
                          ${svgIcon('flag', 18)}
                        </div>
                        <span class="bot-start-label">Inicio</span>
                        <span class="bot-port bot-port-out ${canEdit ? 'js-bot-port-drag' : ''}" data-port-from="__start__" data-port-kind="start" style="background:#10b981;" title="Arrastra para conectar el inicio del flujo"></span>
                      </div>

                      ${nodes
                        .map((node) => {
                          const meta = NODE_META[node.type] || NODE_META.bot_says;
                          const isSelected = botState.selectedNodeId === node.id;
                          const hasInlinePorts =
                            node.type === 'interactive_buttons' ||
                            node.type === 'interactive_list' ||
                            node.type === 'cta_url_button' ||
                            node.type === 'decision_box' ||
                            (node.type === 'menu_options' && (node.options || []).length > 0);
                          return `
                            <div
                              class="bot-node-card bot-node-card-h bot-graph-node ${isSelected ? 'selected' : ''} js-bot-select-node"
                              data-node-id="${escapeHtml(node.id)}"
                              style="left:${Math.round(node.pos_x || 240)}px;top:${Math.round(node.pos_y || 140)}px;"
                            >
                              <span class="bot-port bot-port-in js-bot-port-in" data-port-to="${escapeHtml(node.id)}" title="Entrada de conexión"></span>
                              ${
                                node.type !== 'end_connection' && !hasInlinePorts
                                  ? `<span class="bot-port bot-port-out ${canEdit ? 'js-bot-port-drag' : ''}" data-port-from="${escapeHtml(node.id)}" data-port-kind="next" style="background:${meta.color};" title="Arrastra para conectar con uno o más nodos"></span>`
                                  : ''
                              }
                              <div class="bot-node-h-top js-bot-node-drag-handle" data-node-id="${escapeHtml(node.id)}">
                                <span class="bot-node-accent-dot" style="background:${meta.color};"></span>
                                <span class="bot-node-type-badge">${meta.title}</span>
                                ${
                                  Number(node.reply_delay_sec || 0) > 0
                                    ? `<span class="bot-node-delay-badge" title="Retraso anti-spam antes de responder">${svgIcon('clock', 10)} ${Number(node.reply_delay_sec)}s</span>`
                                    : ''
                                }
                                ${
                                  canEdit
                                    ? `<button type="button" class="bot-node-delete bot-node-delete-h js-bot-remove-node" data-node-id="${escapeHtml(node.id)}" title="Eliminar nodo">
                                        ${svgIcon('trash', 13)}
                                      </button>`
                                    : ''
                                }
                              </div>
                              <div class="bot-node-h-body">
                                <div class="bot-node-header">
                                  <span class="bot-node-icon" style="background:${meta.color}18;color:${meta.color};">
                                    ${svgIcon(meta.icon, 15)}
                                  </span>
                                  <strong>${escapeHtml(node.label || meta.title)}</strong>
                                </div>
                                <p class="bot-node-summary">${escapeHtml(summarizeNode(node))}</p>
                                ${renderNodeInternalPortsHtml(node, canEdit)}
                              </div>
                            </div>
                          `;
                        })
                        .join('')}
                    </div>
                  </div>

                  <!-- Barra flotante de Zoom y Navegación Horizontal -->
                  <div class="bot-canvas-controls" role="toolbar" aria-label="Controles de lienzo">
                    <button type="button" class="bot-canvas-ctrl-btn js-bot-zoom-out" title="Alejar">−</button>
                    <span class="bot-canvas-zoom-label">${Math.round(Number(botState.canvasZoom || 1) * 100)}%</span>
                    <button type="button" class="bot-canvas-ctrl-btn js-bot-zoom-in" title="Acercar">+</button>
                    <button type="button" class="bot-canvas-ctrl-btn bot-canvas-ctrl-reset js-bot-zoom-reset" title="Restablecer vista">Centrar</button>
                  </div>
                </div>
                `
            }

            <!-- Inspector de Propiedades o Simulador -->
            ${
              botState.simulatorOpen
                ? `
                <aside class="bot-side-inspector">
                  <div class="bot-inspector-header">
                    <strong>${svgIcon('play', 15)} Simulador en Vivo</strong>
                    <button type="button" class="btn btn-secondary btn-sm js-bot-toggle-sim">${svgIcon('close', 14)}</button>
                  </div>
                  <div class="bot-sim-thread">
                    ${
                      botState.simulatorTranscript.length === 0
                        ? `<div class="cx-empty-mini">Escribe un mensaje de prueba (ej. "hola") para probar los botones, listas y acciones de Octuvia.</div>`
                        : botState.simulatorTranscript
                            .map(
                              (item) => `
                            <div class="bot-sim-bubble is-${item.sender}">
                              <div class="bot-sim-sender">${item.sender === 'customer' ? 'Cliente' : item.sender === 'bot' ? 'Bot CRM' : 'Evento Sistema'}</div>
                              ${item.header ? `<div class="bot-sim-header">${escapeHtml(item.header)}</div>` : ''}
                              ${
                                item.template
                                  ? `<div class="bot-sim-chip">${svgIcon('fileText', 12)} Plantilla: <strong>${escapeHtml(item.template.name)}</strong> (${escapeHtml(item.template.lang)})</div>`
                                  : ''
                              }
                              ${
                                item.media
                                  ? `<div class="bot-sim-chip">${svgIcon('image', 12)} ${escapeHtml(item.media.type.toUpperCase())}: ${escapeHtml(item.media.filename || item.media.url || 'Archivo')}</div>`
                                  : ''
                              }
                              ${
                                item.location
                                  ? `<div class="bot-sim-chip">${svgIcon('mapPin', 12)} <strong>${escapeHtml(item.location.name)}</strong> (${escapeHtml(item.location.lat || '0')}, ${escapeHtml(item.location.lng || '0')})</div>`
                                  : ''
                              }
                              ${item.text ? `<div>${escapeHtml(item.text).replace(/\n/g, '<br/>')}</div>` : ''}
                              ${item.footer ? `<div class="bot-sim-footer">${escapeHtml(item.footer)}</div>` : ''}
                              ${
                                item.cta
                                  ? `<a href="${escapeHtml(item.cta.url)}" target="_blank" rel="noopener noreferrer" class="bot-sim-cta-btn">${svgIcon('externalLink', 13)} ${escapeHtml(item.cta.label)}</a>`
                                  : ''
                              }
                              ${
                                item.flow
                                  ? `<button type="button" class="bot-sim-action-btn js-bot-sim-click-opt" data-opt-value="${escapeHtml(item.flow.cta)}">${svgIcon('layout', 13)} ${escapeHtml(item.flow.cta)} (Flow)</button>`
                                  : ''
                              }
                              ${
                                item.buttons && item.buttons.length > 0
                                  ? `
                                  <div class="bot-sim-buttons-wrap">
                                    ${item.listLabel ? `<div class="bot-sim-list-heading">${svgIcon('listChecks', 12)} ${escapeHtml(item.listLabel)}</div>` : ''}
                                    ${item.buttons
                                      .map(
                                        (b) => `
                                        <button type="button" class="bot-sim-action-btn js-bot-sim-click-opt" data-opt-value="${escapeHtml(b.title)}">
                                          <span>${escapeHtml(b.title)}</span>
                                          ${b.description ? `<small>${escapeHtml(b.description)}</small>` : ''}
                                        </button>
                                      `
                                      )
                                      .join('')}
                                  </div>
                                  `
                                  : ''
                              }
                            </div>
                          `
                            )
                            .join('')
                    }
                  </div>
                  <form id="bot-sim-form" class="bot-sim-form">
                    <input type="text" id="bot-sim-input" class="form-control" placeholder="Simular mensaje del cliente..." value="${escapeHtml(botState.simulatorInput)}" />
                    <button type="submit" class="btn btn-primary btn-sm">${svgIcon('send', 14)}</button>
                  </form>
                  <button type="button" class="btn btn-secondary btn-sm js-bot-sim-reset" style="width:100%;margin-top:0.45rem;">
                    ${svgIcon('refresh', 13)} Reiniciar simulación
                  </button>
                </aside>
                `
                : selectedNode
                ? (() => {
                    const meta = NODE_META[selectedNode.type] || { title: selectedNode.type, icon: 'bot' as IconName, color: '#6366f1', category: 'Flow' };
                    const hasTextProp =
                      selectedNode.type === 'bot_says' ||
                      selectedNode.type === 'customer_says' ||
                      selectedNode.type === 'interactive_buttons' ||
                      selectedNode.type === 'interactive_list' ||
                      selectedNode.type === 'cta_url_button' ||
                      selectedNode.type === 'send_media' ||
                      selectedNode.type === 'octuvia_flow' ||
                      selectedNode.type === 'menu_options' ||
                      selectedNode.type === 'wait_followup' ||
                      selectedNode.type === 'assign_agent' ||
                      selectedNode.type === 'end_connection';

                    return `
                <aside class="bot-side-inspector bot-side-inspector-m3">
                  <div class="bot-inspector-header bot-inspector-m3-header">
                    <div style="display:flex;align-items:center;gap:0.65rem;min-width:0;">
                      <span class="bot-inspector-type-badge" style="background:color-mix(in srgb, ${meta.color} 16%, transparent);color:${meta.color};">
                        ${svgIcon(meta.icon, 18)}
                      </span>
                      <div style="min-width:0;">
                        <strong style="font-size:0.95rem;display:block;line-height:1.2;">Propiedades del Paso</strong>
                        <span class="text-muted" style="font-size:0.73rem;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${meta.title}</span>
                      </div>
                    </div>
                    <button type="button" class="btn-icon-circle js-bot-close-inspector" aria-label="Cerrar propiedades">${svgIcon('close', 15)}</button>
                  </div>

                  <div class="bot-inspector-body bot-inspector-m3-body" data-editing-node="${escapeHtml(selectedNode.id)}">
                    <!-- Vista Previa Gráfica en Vivo (Cómo lo verá el cliente) -->
                    <div class="bot-live-preview-card">
                      <div class="bot-live-preview-eyebrow">
                        ${svgIcon('eye', 12)}
                        <span>Vista previa del mensaje</span>
                      </div>
                      <div class="bot-live-preview-bubble" id="bot-live-preview-bubble">
                        ${selectedNode.header_text ? `<div class="bot-preview-hdr">${escapeHtml(selectedNode.header_text)}</div>` : ''}
                        <div class="bot-preview-txt">${escapeHtml(selectedNode.text || summarizeNode(selectedNode))}</div>
                        ${selectedNode.footer_text ? `<div class="bot-preview-ftr">${escapeHtml(selectedNode.footer_text)}</div>` : ''}
                        ${
                          selectedNode.type === 'cta_url_button'
                            ? `<div class="bot-preview-cta">${svgIcon('externalLink', 12)} ${escapeHtml(selectedNode.cta_label || 'Abrir enlace')}</div>`
                            : ''
                        }
                        ${
                          selectedNode.type === 'interactive_buttons' && (selectedNode.buttons || []).length > 0
                            ? `<div class="bot-preview-btns">${(selectedNode.buttons || []).map((b) => `<span>${escapeHtml(b.title)}</span>`).join('')}</div>`
                            : ''
                        }
                      </div>
                    </div>

                    <div class="m3-prop-card">
                      <label class="m3-field-card-label">
                        ${svgIcon('tag', 13)}
                        <span>Etiqueta del paso</span>
                      </label>
                      <input type="text" class="form-control js-node-prop" data-prop="label" value="${escapeHtml(selectedNode.label || '')}" placeholder="Ej. Bienvenida Inicial" ${canEdit ? '' : 'disabled'} />
                    </div>

                    ${
                      hasTextProp
                        ? `
                        <div class="m3-prop-card">
                          <label class="m3-field-card-label">
                            ${svgIcon('messageSquare', 13)}
                            <span>${
                              selectedNode.type === 'send_media'
                                ? 'Texto / Pie de foto (Caption)'
                                : selectedNode.type === 'wait_followup'
                                  ? 'Mensaje de seguimiento automático (opcional)'
                                  : selectedNode.type === 'customer_says'
                                    ? 'Pregunta al cliente (opcional)'
                                    : 'Mensaje del Bot'
                            }</span>
                          </label>
                          <textarea rows="4" class="form-control js-node-prop" id="bot-node-text-area" data-prop="text" placeholder="Escribe lo que responderá el bot..." ${canEdit ? '' : 'disabled'}>${escapeHtml(selectedNode.text || '')}</textarea>
                          ${
                            canEdit
                              ? `<div class="bot-var-chips-bar">
                                  <span class="text-muted" style="font-size:0.69rem;font-weight:700;">Insertar variable:</span>
                                  <button type="button" class="bot-var-chip js-bot-insert-var" data-var="{{nombre}}">+ Nombre</button>
                                  <button type="button" class="bot-var-chip js-bot-insert-var" data-var="{{telefono}}">+ Teléfono</button>
                                  <button type="button" class="bot-var-chip js-bot-insert-var" data-var="{{empresa}}">+ Empresa</button>
                                  <button type="button" class="bot-var-chip js-bot-insert-var" data-var="{{opcion_menu}}">+ Opción</button>
                                 </div>`
                              : ''
                          }
                        </div>
                        `
                        : ''
                    }

                    ${
                      selectedNode.type === 'interactive_buttons' ||
                      selectedNode.type === 'interactive_list' ||
                      selectedNode.type === 'cta_url_button'
                        ? `
                        <div class="form-group">
                          <label class="form-label">Encabezado (Opcional)</label>
                          <input type="text" class="form-control js-node-prop" data-prop="header_text" value="${escapeHtml(selectedNode.header_text || '')}" placeholder="Ej. Menú Principal" ${canEdit ? '' : 'disabled'} />
                        </div>
                        <div class="form-group">
                          <label class="form-label">Pie de página (Opcional)</label>
                          <input type="text" class="form-control js-node-prop" data-prop="footer_text" value="${escapeHtml(selectedNode.footer_text || '')}" placeholder="Ej. Toca una opción" ${canEdit ? '' : 'disabled'} />
                        </div>
                        `
                        : ''
                    }

                    ${
                      selectedNode.type === 'interactive_buttons' || selectedNode.type === 'interactive_list'
                        ? `
                        ${
                          selectedNode.type === 'interactive_list'
                            ? `<div class="form-group">
                                <label class="form-label">Texto del Botón de Lista (máx. 20 car.)</label>
                                <input type="text" class="form-control js-node-prop" data-prop="list_button_label" maxlength="20" value="${escapeHtml(selectedNode.list_button_label || 'Ver opciones')}" ${canEdit ? '' : 'disabled'} />
                               </div>`
                            : ''
                        }
                        <div class="form-group">
                          <label class="form-label">Guardar clic en variable</label>
                          <input type="text" class="form-control js-node-prop" data-prop="variable" value="${escapeHtml(selectedNode.variable || 'boton_seleccionado')}" ${canEdit ? '' : 'disabled'} />
                        </div>
                        <div class="form-group">
                          <div style="display:flex;align-items:center;justify-content:space-between;">
                            <label class="form-label">${selectedNode.type === 'interactive_buttons' ? 'Botones (máx. 3)' : 'Opciones de Lista (máx. 10)'}</label>
                            ${
                              canEdit && (selectedNode.buttons || []).length < (selectedNode.type === 'interactive_buttons' ? 3 : 10)
                                ? `<button type="button" class="btn btn-secondary btn-sm js-bot-add-button-opt">${svgIcon('plus', 12)} Añadir</button>`
                                : ''
                            }
                          </div>
                          <div style="display:flex;flex-direction:column;gap:0.45rem;margin-top:0.25rem;">
                            ${(selectedNode.buttons || [])
                              .map(
                                (b, idx) => `
                                <div class="bot-btn-option-row" style="flex-direction:column;align-items:stretch;gap:0.35rem;padding:0.55rem;border:1px solid var(--border);border-radius:12px;background:var(--surface);">
                                  <div style="display:flex;gap:0.35rem;align-items:center;">
                                    <input type="text" class="form-control js-bot-btn-title" data-btn-idx="${idx}" maxlength="${selectedNode.type === 'interactive_buttons' ? 20 : 24}" value="${escapeHtml(b.title)}" placeholder="Título del botón" ${canEdit ? '' : 'disabled'} />
                                    ${
                                      canEdit
                                        ? `<button type="button" class="btn btn-danger btn-sm js-bot-del-button-opt" data-btn-idx="${idx}" title="Quitar">${svgIcon('trash', 12)}</button>`
                                        : ''
                                    }
                                  </div>
                                  ${
                                    selectedNode.type === 'interactive_list'
                                      ? `<input type="text" class="form-control js-bot-btn-desc" data-btn-idx="${idx}" maxlength="72" value="${escapeHtml(b.description || '')}" placeholder="Descripción breve (opcional)" ${canEdit ? '' : 'disabled'} />`
                                      : ''
                                  }
                                  <div style="display:flex;align-items:center;gap:0.4rem;">
                                    <span class="text-muted" style="font-size:0.71rem;font-weight:700;white-space:nowrap;">${svgIcon('gitBranch', 11)} Si elige esto →</span>
                                    <select class="form-select js-bot-btn-target" data-btn-idx="${idx}" style="font-size:0.78rem;padding:0.3rem 0.55rem;" ${canEdit ? '' : 'disabled'}>
                                      ${renderStepTargetOptions(nodes, selectedNode.id, b.next_node_id)}
                                    </select>
                                  </div>
                                </div>
                              `
                              )
                              .join('')}
                          </div>
                        </div>
                        `
                        : ''
                    }

                    ${
                      selectedNode.type === 'cta_url_button'
                        ? `
                        <div class="form-group">
                          <label class="form-label">Texto del Botón CTA</label>
                          <input type="text" class="form-control js-node-prop" data-prop="cta_label" value="${escapeHtml(selectedNode.cta_label || 'Abrir enlace')}" ${canEdit ? '' : 'disabled'} />
                        </div>
                        <div class="form-group">
                          <label class="form-label">URL de destino</label>
                          <input type="url" class="form-control js-node-prop" data-prop="cta_url" value="${escapeHtml(selectedNode.cta_url || '')}" placeholder="https://..." ${canEdit ? '' : 'disabled'} />
                        </div>
                        `
                        : ''
                    }

                    ${
                      selectedNode.type === 'send_media'
                        ? `
                        <div class="form-group">
                          <label class="form-label">Tipo de Multimedia</label>
                          <select class="form-select js-node-prop" data-prop="media_type" ${canEdit ? '' : 'disabled'}>
                            <option value="image" ${selectedNode.media_type === 'image' ? 'selected' : ''}>Imagen</option>
                            <option value="video" ${selectedNode.media_type === 'video' ? 'selected' : ''}>Video</option>
                            <option value="audio" ${selectedNode.media_type === 'audio' ? 'selected' : ''}>Audio</option>
                            <option value="document" ${selectedNode.media_type === 'document' ? 'selected' : ''}>Documento (PDF/Doc)</option>
                          </select>
                        </div>
                        <div class="form-group">
                          <label class="form-label">URL Pública del Archivo</label>
                          <input type="url" class="form-control js-node-prop" data-prop="media_url" value="${escapeHtml(selectedNode.media_url || '')}" placeholder="https://..." ${canEdit ? '' : 'disabled'} />
                        </div>
                        <div class="form-group">
                          <label class="form-label">Nombre del archivo (Documentos)</label>
                          <input type="text" class="form-control js-node-prop" data-prop="media_filename" value="${escapeHtml(selectedNode.media_filename || '')}" placeholder="catalogo.pdf" ${canEdit ? '' : 'disabled'} />
                        </div>
                        `
                        : ''
                    }

                    ${
                      selectedNode.type === 'octuvia_template'
                        ? `
                        <div class="form-group">
                          <label class="form-label">Nombre de Plantilla Octuvia / Meta</label>
                          <input type="text" class="form-control js-node-prop" data-prop="template_name" value="${escapeHtml(selectedNode.template_name || '')}" placeholder="ej. bienvenida_crm" ${canEdit ? '' : 'disabled'} />
                        </div>
                        <div class="form-group">
                          <label class="form-label">Código de Idioma</label>
                          <input type="text" class="form-control js-node-prop" data-prop="template_lang" value="${escapeHtml(selectedNode.template_lang || 'es')}" placeholder="es, es_PE, en_US" ${canEdit ? '' : 'disabled'} />
                        </div>
                        <div class="form-group">
                          <label class="form-label">Variables de cuerpo (una por línea)</label>
                          <textarea rows="3" class="form-control js-node-prop-lines" data-prop="template_params" ${canEdit ? '' : 'disabled'}>${escapeHtml((selectedNode.template_params || []).join('\n'))}</textarea>
                        </div>
                        <button type="button" class="btn btn-secondary btn-sm js-bot-load-octuvia-templates" style="width:100%;">
                          ${svgIcon('refresh', 13)} Consultar Plantillas de Octuvia
                        </button>
                        `
                        : ''
                    }

                    ${
                      selectedNode.type === 'octuvia_flow'
                        ? `
                        <div class="form-group">
                          <label class="form-label">ID del Flow (Octuvia / Meta)</label>
                          <input type="text" class="form-control js-node-prop" data-prop="flow_id" value="${escapeHtml(selectedNode.flow_id || '')}" placeholder="1234567890" ${canEdit ? '' : 'disabled'} />
                        </div>
                        <div class="form-group">
                          <label class="form-label">Texto del botón CTA del Flow</label>
                          <input type="text" class="form-control js-node-prop" data-prop="flow_cta" value="${escapeHtml(selectedNode.flow_cta || 'Abrir formulario')}" ${canEdit ? '' : 'disabled'} />
                        </div>
                        <div class="form-group">
                          <label class="form-label">Pantalla inicial (Screen ID)</label>
                          <input type="text" class="form-control js-node-prop" data-prop="flow_screen" value="${escapeHtml(selectedNode.flow_screen || 'WELCOME')}" ${canEdit ? '' : 'disabled'} />
                        </div>
                        <div class="m3-prop-card" style="background:color-mix(in srgb, #10b981 10%, var(--surface));border-color:color-mix(in srgb, #10b981 26%, transparent);">
                          <span style="font-size:0.74rem;font-weight:700;color:#059669;display:block;margin-bottom:0.2rem;">Guardado automático en CRM</span>
                          <span class="text-muted" style="font-size:0.72rem;line-height:1.4;display:block;">
                            Al enviarse el formulario desplegable nativo de WhatsApp, los campos (nombre, correo, empresa, teléfono, DNI/RUC, dirección y campos extra) se guardan automáticamente en la ficha del contacto CRM.
                          </span>
                        </div>
                        `
                        : ''
                    }

                    ${
                      selectedNode.type === 'send_location'
                        ? `
                        <div class="form-group">
                          <label class="form-label">Nombre del lugar</label>
                          <input type="text" class="form-control js-node-prop" data-prop="location_name" value="${escapeHtml(selectedNode.location_name || '')}" ${canEdit ? '' : 'disabled'} />
                        </div>
                        <div class="form-group">
                          <label class="form-label">Dirección</label>
                          <input type="text" class="form-control js-node-prop" data-prop="location_address" value="${escapeHtml(selectedNode.location_address || '')}" ${canEdit ? '' : 'disabled'} />
                        </div>
                        <div style="display:grid;grid-template-columns:1fr 1fr;gap:0.5rem;">
                          <div class="form-group">
                            <label class="form-label">Latitud</label>
                            <input type="text" class="form-control js-node-prop" data-prop="location_lat" value="${escapeHtml(selectedNode.location_lat || '')}" ${canEdit ? '' : 'disabled'} />
                          </div>
                          <div class="form-group">
                            <label class="form-label">Longitud</label>
                            <input type="text" class="form-control js-node-prop" data-prop="location_lng" value="${escapeHtml(selectedNode.location_lng || '')}" ${canEdit ? '' : 'disabled'} />
                          </div>
                        </div>
                        `
                        : ''
                    }

                    ${
                      selectedNode.type === 'octuvia_webhook'
                        ? `
                        <div class="form-group">
                          <label class="form-label">Método HTTP</label>
                          <select class="form-select js-node-prop" data-prop="webhook_method" ${canEdit ? '' : 'disabled'}>
                            <option value="POST" ${selectedNode.webhook_method !== 'GET' ? 'selected' : ''}>POST (JSON con variables)</option>
                            <option value="GET" ${selectedNode.webhook_method === 'GET' ? 'selected' : ''}>GET</option>
                          </select>
                        </div>
                        <div class="form-group">
                          <label class="form-label">URL del Webhook / Endpoint</label>
                          <input type="url" class="form-control js-node-prop" data-prop="webhook_url" value="${escapeHtml(selectedNode.webhook_url || '')}" placeholder="https://..." ${canEdit ? '' : 'disabled'} />
                        </div>
                        `
                        : ''
                    }

                    ${
                      selectedNode.type === 'customer_says'
                        ? `
                        <div class="m3-prop-card">
                          <label class="m3-field-card-label">
                            ${svgIcon('userCheck', 13)}
                            <span>Guardar respuesta en ficha del CRM</span>
                          </label>
                          <select class="form-select js-node-prop" data-prop="crm_field" ${canEdit ? '' : 'disabled'}>
                            <option value="full_name" ${selectedNode.crm_field === 'full_name' ? 'selected' : ''}>Nombre completo del Contacto</option>
                            <option value="email" ${selectedNode.crm_field === 'email' ? 'selected' : ''}>Correo electrónico</option>
                            <option value="company" ${selectedNode.crm_field === 'company' ? 'selected' : ''}>Empresa / Razón Social</option>
                            <option value="phone" ${selectedNode.crm_field === 'phone' ? 'selected' : ''}>Teléfono</option>
                            <option value="tax_id" ${selectedNode.crm_field === 'tax_id' ? 'selected' : ''}>DNI / RUC / Documento</option>
                            <option value="job_position" ${selectedNode.crm_field === 'job_position' ? 'selected' : ''}>Cargo / Puesto</option>
                            <option value="address" ${selectedNode.crm_field === 'address' ? 'selected' : ''}>Dirección / Ciudad</option>
                            <option value="website" ${selectedNode.crm_field === 'website' ? 'selected' : ''}>Sitio Web</option>
                            <option value="custom" ${selectedNode.crm_field === 'custom' ? 'selected' : ''}>Campo personalizado</option>
                            <option value="none" ${!selectedNode.crm_field || selectedNode.crm_field === 'none' ? 'selected' : ''}>Solo guardar en variable del flujo</option>
                          </select>
                          ${
                            selectedNode.crm_field === 'custom'
                              ? `<div style="margin-top:0.45rem;">
                                   <input type="text" class="form-control js-node-prop" data-prop="field_name" value="${escapeHtml(selectedNode.field_name || '')}" placeholder="Nombre del campo (ej. presupuesto)" ${canEdit ? '' : 'disabled'} />
                                 </div>`
                              : ''
                          }
                        </div>
                        `
                        : ''
                    }

                    ${
                      selectedNode.type === 'customer_says' || selectedNode.type === 'menu_options' || selectedNode.type === 'custom_field'
                        ? `
                        <div class="form-group">
                          <label class="form-label">Guardar respuesta en variable</label>
                          <input type="text" class="form-control js-node-prop" data-prop="variable" value="${escapeHtml(selectedNode.variable || '')}" placeholder="ej: motivo_consulta" ${canEdit ? '' : 'disabled'} />
                        </div>
                        `
                        : ''
                    }

                    ${
                      selectedNode.type === 'menu_options'
                        ? `
                        <div class="form-group">
                          <label class="form-label">Opciones (una por línea)</label>
                          <textarea rows="4" class="form-control js-node-prop-lines" data-prop="options" ${canEdit ? '' : 'disabled'}>${escapeHtml((selectedNode.options || []).join('\n'))}</textarea>
                        </div>
                        `
                        : ''
                    }

                    ${
                      selectedNode.type === 'decision_box'
                        ? `
                        <div class="form-group">
                          <label class="form-label">Variable a evaluar</label>
                          <input type="text" class="form-control js-node-prop" data-prop="variable" value="${escapeHtml(selectedNode.variable || 'last_customer_message')}" ${canEdit ? '' : 'disabled'} />
                        </div>
                        <div class="form-group">
                          <label class="form-label">Condición</label>
                          <select class="form-select js-node-prop" data-prop="condition" ${canEdit ? '' : 'disabled'}>
                            <option value="contains" ${selectedNode.condition === 'contains' ? 'selected' : ''}>Contiene</option>
                            <option value="equals" ${selectedNode.condition === 'equals' ? 'selected' : ''}>Es igual a</option>
                            <option value="starts_with" ${selectedNode.condition === 'starts_with' ? 'selected' : ''}>Empieza con</option>
                            <option value="not_empty" ${selectedNode.condition === 'not_empty' ? 'selected' : ''}>No está vacío</option>
                          </select>
                        </div>
                        <div class="form-group">
                          <label class="form-label">Valor esperado</label>
                          <input type="text" class="form-control js-node-prop" data-prop="value" value="${escapeHtml(selectedNode.value || '')}" ${canEdit ? '' : 'disabled'} />
                        </div>
                        <div class="form-group">
                          <label class="form-label" style="color:#059669;">Si SE CUMPLE (SI) → Ir a</label>
                          <select class="form-select js-node-prop" data-prop="true_node_id" ${canEdit ? '' : 'disabled'}>
                            ${renderStepTargetOptions(nodes, selectedNode.id, selectedNode.true_node_id)}
                          </select>
                        </div>
                        <div class="form-group">
                          <label class="form-label" style="color:#dc2626;">Si NO SE CUMPLE (NO) → Ir a</label>
                          <select class="form-select js-node-prop" data-prop="false_node_id" ${canEdit ? '' : 'disabled'}>
                            ${renderStepTargetOptions(nodes, selectedNode.id, selectedNode.false_node_id)}
                          </select>
                        </div>
                        `
                        : ''
                    }

                    ${
                      selectedNode.type === 'wait_followup'
                        ? `
                        <div class="m3-prop-card">
                          <label class="m3-field-card-label">
                            ${svgIcon('clock', 13)}
                            <span>Tiempo de espera antes del seguimiento</span>
                          </label>
                          <div style="display:grid;grid-template-columns:1fr 1.3fr;gap:0.5rem;">
                            <input type="number" min="1" max="720" class="form-control js-node-prop-num" data-prop="delay_amount" value="${Number(selectedNode.delay_amount || 2)}" ${canEdit ? '' : 'disabled'} />
                            <select class="form-select js-node-prop" data-prop="delay_unit" ${canEdit ? '' : 'disabled'}>
                              <option value="minutes" ${selectedNode.delay_unit === 'minutes' ? 'selected' : ''}>Minutos</option>
                              <option value="hours" ${!selectedNode.delay_unit || selectedNode.delay_unit === 'hours' ? 'selected' : ''}>Horas</option>
                              <option value="days" ${selectedNode.delay_unit === 'days' ? 'selected' : ''}>Días</option>
                            </select>
                          </div>
                          <label style="display:flex;align-items:center;gap:0.45rem;font-size:0.8rem;margin-top:0.65rem;">
                            <input type="checkbox" class="js-node-prop-bool" data-prop="cancel_on_reply" ${selectedNode.cancel_on_reply !== false ? 'checked' : ''} ${canEdit ? '' : 'disabled'} />
                            <span>Cancelar seguimiento si el cliente responde antes</span>
                          </label>
                        </div>
                        `
                        : ''
                    }

                    ${
                      selectedNode.type === 'create_ticket'
                        ? `
                        <div class="form-group">
                          <label class="form-label">Asunto del Ticket</label>
                          <input type="text" class="form-control js-node-prop" data-prop="ticket_subject" value="${escapeHtml(selectedNode.ticket_subject || '')}" ${canEdit ? '' : 'disabled'} />
                        </div>
                        <div class="form-group">
                          <label class="form-label">Categoría</label>
                          <input type="text" class="form-control js-node-prop" data-prop="ticket_category" value="${escapeHtml(selectedNode.ticket_category || 'Soporte')}" ${canEdit ? '' : 'disabled'} />
                        </div>
                        <div class="form-group">
                          <label class="form-label">Prioridad</label>
                          <select class="form-select js-node-prop" data-prop="ticket_priority" ${canEdit ? '' : 'disabled'}>
                            <option value="low" ${selectedNode.ticket_priority === 'low' ? 'selected' : ''}>Baja</option>
                            <option value="medium" ${selectedNode.ticket_priority === 'medium' ? 'selected' : ''}>Media</option>
                            <option value="high" ${selectedNode.ticket_priority === 'high' ? 'selected' : ''}>Alta</option>
                            <option value="critical" ${selectedNode.ticket_priority === 'critical' ? 'selected' : ''}>Crítica</option>
                          </select>
                        </div>
                        `
                        : ''
                    }

                    ${
                      selectedNode.type === 'assign_agent'
                        ? `
                        <div class="form-group">
                          <label class="form-label">Asignar a Asesor</label>
                          <select class="form-select js-node-prop-num" data-prop="assigned_user_id" ${canEdit ? '' : 'disabled'}>
                            <option value="">Sin asignar específico</option>
                            ${users
                              .map(
                                (u) =>
                                  `<option value="${u.id}" ${Number(selectedNode.assigned_user_id) === u.id ? 'selected' : ''}>${escapeHtml(u.full_name)}</option>`
                              )
                              .join('')}
                          </select>
                        </div>
                        <label style="display:flex;align-items:center;gap:0.45rem;font-size:0.82rem;margin-top:0.5rem;">
                          <input type="checkbox" class="js-node-prop-bool" data-prop="pause_bot" ${selectedNode.pause_bot !== false ? 'checked' : ''} ${canEdit ? '' : 'disabled'} />
                          <span>Pausar bot para atención humana</span>
                        </label>
                        `
                        : ''
                    }

                    ${
                      selectedNode.type === 'add_tag'
                        ? `
                        <div class="form-group">
                          <label class="form-label">Etiqueta</label>
                          <select class="form-select js-node-prop" data-prop="tag_name" ${canEdit ? '' : 'disabled'}>
                            ${tags.map((t) => `<option value="${escapeHtml(t.name)}" ${selectedNode.tag_name === t.name ? 'selected' : ''}>${escapeHtml(t.name)}</option>`).join('')}
                          </select>
                        </div>
                        `
                        : ''
                    }

                    ${
                      selectedNode.type === 'move_pipeline'
                        ? `
                        <div class="form-group">
                          <label class="form-label">Etapa destino (slug)</label>
                          <select class="form-select js-node-prop" data-prop="stage_slug" ${canEdit ? '' : 'disabled'}>
                            <option value="new" ${selectedNode.stage_slug === 'new' ? 'selected' : ''}>Nuevo</option>
                            <option value="in_discussion" ${selectedNode.stage_slug === 'in_discussion' ? 'selected' : ''}>En Conversación</option>
                            <option value="qualified" ${selectedNode.stage_slug === 'qualified' ? 'selected' : ''}>Calificado</option>
                            <option value="proposal_sent" ${selectedNode.stage_slug === 'proposal_sent' ? 'selected' : ''}>Propuesta Enviada</option>
                            <option value="won" ${selectedNode.stage_slug === 'won' ? 'selected' : ''}>Ganado</option>
                          </select>
                        </div>
                        <div class="form-group">
                          <label class="form-label">Monto estimado</label>
                          <input type="number" step="0.01" class="form-control js-node-prop-num" data-prop="deal_amount" value="${Number(selectedNode.deal_amount || 0)}" ${canEdit ? '' : 'disabled'} />
                        </div>
                        `
                        : ''
                    }

                    ${
                      selectedNode.type === 'custom_field'
                        ? `
                        <div class="form-group">
                          <label class="form-label">Nombre del campo en Contacto</label>
                          <input type="text" class="form-control js-node-prop" data-prop="field_name" value="${escapeHtml(selectedNode.field_name || '')}" placeholder="ej: empresa, presupuesto" ${canEdit ? '' : 'disabled'} />
                        </div>
                        `
                        : ''
                    }

                    ${
                      selectedNode.type !== 'end_connection'
                        ? `
                        <div class="m3-prop-card" style="margin-top:0.35rem;">
                          <label class="m3-field-card-label">
                            ${svgIcon('clock', 13)}
                            <span>Retraso anti-spam antes de responder</span>
                          </label>
                          <div class="bot-delay-pills">
                            ${[0, 3, 5, 7]
                              .map(
                                (sec) => `
                              <button
                                type="button"
                                class="bot-delay-pill ${Number(selectedNode.reply_delay_sec || 0) === sec ? 'active' : ''} js-bot-set-delay"
                                data-delay-sec="${sec}"
                                ${canEdit ? '' : 'disabled'}
                              >${sec === 0 ? '0s' : `${sec} seg`}</button>
                            `
                              )
                              .join('')}
                          </div>
                          <span class="text-muted" style="font-size:0.7rem;display:block;margin-top:0.3rem;">
                            Simula escritura humana para evitar bloqueos o detección de spam en WhatsApp.
                          </span>
                        </div>
                        `
                        : ''
                    }

                    ${
                      selectedNode.type === 'ai_agent'
                        ? `
                        <div class="m3-prop-card" style="margin-top:0.4rem;">
                          <label class="m3-field-card-label">
                            ${svgIcon('sparkles', 13)}
                            <span>Agente IA asignado</span>
                          </label>
                          <select class="form-select js-node-prop" data-prop="ai_agent_id" ${canEdit ? '' : 'disabled'}>
                            <option value="">Usar Agente IA activo del canal</option>
                            ${botState.aiWorkspace.agents
                              .map(
                                (ag) =>
                                  `<option value="${ag.id}" ${Number(selectedNode.ai_agent_id) === ag.id ? 'selected' : ''}>${escapeHtml(
                                    ag.name
                                  )}</option>`
                              )
                              .join('')}
                          </select>
                        </div>
                        <div class="m3-prop-card" style="margin-top:0.4rem;">
                          <label class="m3-field-card-label">
                            ${svgIcon('fileText', 13)}
                            <span>Instrucciones adicionales para este paso</span>
                          </label>
                          <textarea class="form-control js-node-prop" data-prop="ai_instructions" rows="3" placeholder="Ej. Responde dudas de precios y ofrece agendar una demo..." ${
                            canEdit ? '' : 'disabled'
                          }>${escapeHtml(selectedNode.ai_instructions || '')}</textarea>
                        </div>
                        <label style="display:flex;align-items:center;gap:0.45rem;font-size:0.82rem;margin-top:0.5rem;">
                          <input type="checkbox" class="js-node-prop-bool" data-prop="ai_keep_conversing" ${
                            selectedNode.ai_keep_conversing !== false ? 'checked' : ''
                          } ${canEdit ? '' : 'disabled'} />
                          <span>Mantener chat conversacional continuo con IA hasta derivar a asesor</span>
                        </label>
                        `
                        : ''
                    }

                    ${
                      selectedNode.type === 'end_connection'
                        ? `
                        <label style="display:flex;align-items:center;gap:0.45rem;font-size:0.82rem;margin-top:0.5rem;">
                          <input type="checkbox" class="js-node-prop-bool" data-prop="trigger_survey" ${selectedNode.trigger_survey ? 'checked' : ''} ${canEdit ? '' : 'disabled'} />
                          <span>Enviar encuesta CSAT/NPS al finalizar</span>
                        </label>
                        `
                        : `
                        <div class="m3-prop-card" style="margin-top:0.35rem;">
                          <label class="m3-field-card-label">
                            ${svgIcon('gitBranch', 13)}
                            <span>Al terminar este paso → Ir a</span>
                          </label>
                          <select class="form-select js-node-prop" data-prop="next_node_id" ${canEdit ? '' : 'disabled'}>
                            ${renderStepTargetOptions(nodes, selectedNode.id, selectedNode.next_node_id)}
                          </select>
                          <span class="text-muted" style="font-size:0.7rem;display:block;margin-top:0.3rem;">
                            Úsalo para cerrar una rama ("Finalizar flujo") o saltar directo a un paso de seguimiento.
                          </span>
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
        }
      </section>
      </div>
    </div>
  `;
}

export function bindBotBuilderEvents(
  botState: BotBuilderState,
  apiFetch: <T>(url: string, opts?: RequestInit) => Promise<T>,
  rerender: () => void,
  reloadFlows: () => Promise<void>
): void {
  // Cambiar entre pestañas internas: Flujos Visuales | Base de Conocimientos | Agente IA
  document.querySelectorAll('.js-bot-module-tab').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const tab = btn.getAttribute('data-bot-tab') as BotBuilderState['activeModuleTab'];
      if (!tab || tab === botState.activeModuleTab) return;
      botState.activeModuleTab = tab;
      rerender();
      if (
        (tab === 'knowledge' || tab === 'create-knowledge' || tab === 'ai-agent') &&
        !botState.aiWorkspace.loaded
      ) {
        try {
          await loadAiKnowledgeAndAgents(botState.aiWorkspace, apiFetch);
          rerender();
        } catch (err) {
          showSystemToast('Error cargando datos de IA', (err as Error).message, 'danger');
        }
      }
    });
  });

  if (
    botState.activeModuleTab === 'knowledge' ||
    botState.activeModuleTab === 'create-knowledge' ||
    botState.activeModuleTab === 'ai-agent'
  ) {
    if (!botState.aiWorkspace.loaded && !botState.aiWorkspace.loading) {
      loadAiKnowledgeAndAgents(botState.aiWorkspace, apiFetch)
        .then(() => rerender())
        .catch(() => {});
    }
    bindAiKnowledgeAndAgentEvents(botState.aiWorkspace, apiFetch, rerender, (nextTab) => {
      botState.activeModuleTab = nextTab;
      rerender();
    });
    return;
  }

  // Cargar lista de Agentes IA en segundo plano para el selector del nodo ai_agent
  if (!botState.aiWorkspace.loaded && !botState.aiWorkspace.loading) {
    loadAiKnowledgeAndAgents(botState.aiWorkspace, apiFetch).catch(() => {});
  }

  const getCurrentFlow = () =>
    botState.flows.find((f) => f.id === botState.selectedFlowId) || botState.flows[0] || null;

  document.querySelector('.js-bot-toggle-flows-drawer')?.addEventListener('click', (e) => {
    e.stopPropagation();
    botState.flowsDrawerOpen = !botState.flowsDrawerOpen;
    if (botState.flowsDrawerOpen) botState.triggerDrawerOpen = false;
    rerender();
  });

  document.querySelectorAll('.js-bot-close-flows-drawer').forEach((el) => {
    el.addEventListener('click', () => {
      botState.flowsDrawerOpen = false;
      rerender();
    });
  });

  document.querySelector('.js-bot-toggle-trigger-drawer')?.addEventListener('click', (e) => {
    e.stopPropagation();
    botState.triggerDrawerOpen = !botState.triggerDrawerOpen;
    if (botState.triggerDrawerOpen) botState.flowsDrawerOpen = false;
    rerender();
  });

  document.querySelectorAll('.js-bot-close-trigger-drawer').forEach((el) => {
    el.addEventListener('click', () => {
      botState.triggerDrawerOpen = false;
      rerender();
    });
  });

  // Sincronizar Canal / Disparador / Palabras clave en memoria al editarlos dentro del card desplegable
  document.getElementById('bot-flow-channel')?.addEventListener('change', (e) => {
    const flow = getCurrentFlow();
    if (!flow) return;
    flow.channel = (e.target as HTMLSelectElement).value as any;
    rerender();
  });
  document.getElementById('bot-flow-trigger')?.addEventListener('change', (e) => {
    const flow = getCurrentFlow();
    if (!flow) return;
    flow.trigger_type = (e.target as HTMLSelectElement).value as any;
    rerender();
  });
  document.getElementById('bot-flow-keywords')?.addEventListener('input', (e) => {
    const flow = getCurrentFlow();
    if (!flow) return;
    flow.trigger_keywords = (e.target as HTMLInputElement).value
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  });

  document.querySelectorAll('.js-bot-select-flow').forEach((btn) => {
    btn.addEventListener('click', () => {
      botState.selectedFlowId = Number(btn.getAttribute('data-flow-id'));
      botState.selectedNodeId = null;
      botState.insertMenuAfterIndex = null;
      botState.flowsDrawerOpen = false;
      botState.simulatorMessages = [];
      botState.simulatorTranscript = [];
      rerender();
    });
  });

  document.querySelectorAll('.js-bot-create-flow').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        const res = await apiFetch<{ flow: BotFlowItem }>('/api/bots', {
          method: 'POST',
          body: JSON.stringify({
            name: `Nuevo Bot ${botState.flows.length + 1}`,
            channel: 'all',
            trigger_type: 'keyword',
            trigger_keywords: ['hola'],
            is_active: false,
            nodes_json: [createDefaultNode('bot_says')],
          }),
        });
        botState.selectedFlowId = res.flow.id;
        botState.flowsDrawerOpen = false;
        await reloadFlows();
        showSystemToast('Flujo creado', `Se creó "${res.flow.name}".`, 'success');
      } catch (err) {
        showSystemToast('Error', (err as Error).message, 'danger');
      }
    });
  });

  document.querySelectorAll('.js-bot-switch-view').forEach((btn) => {
    btn.addEventListener('click', () => {
      botState.activeView = (btn.getAttribute('data-view') as 'builder' | 'script') || 'builder';
      botState.insertMenuAfterIndex = null;
      rerender();
    });
  });

  document.querySelectorAll('.js-bot-open-insert').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const idx = Number(btn.getAttribute('data-after-index'));
      botState.insertMenuAfterIndex = botState.insertMenuAfterIndex === idx ? null : idx;
      rerender();
    });
  });

  document.querySelectorAll('.js-bot-add-node').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const flow = getCurrentFlow();
      if (!flow) return;
      const type = btn.getAttribute('data-node-type') as BotNodeType;
      const nodes = [...parseNodes(flow.nodes_json)];
      const newNode = createDefaultNode(type);
      const maxX = nodes.reduce((acc, n) => Math.max(acc, Number(n.pos_x || 240)), -120);
      const refY = nodes.length > 0 ? Number(nodes[nodes.length - 1].pos_y || 140) : 140;
      newNode.pos_x = nodes.length === 0 ? 240 : maxX + 350;
      newNode.pos_y = refY;
      if (nodes.length === 0) newNode.is_entry = true;
      nodes.push(newNode);
      flow.nodes_json = nodes;
      botState.selectedNodeId = newNode.id;
      botState.insertMenuAfterIndex = null;
      botState.simulatorOpen = false;
      rerender();
    });
  });

  let suppressNextNodeClick = false;
  document.querySelectorAll('.js-bot-select-node').forEach((card) => {
    card.addEventListener('click', (e) => {
      if (suppressNextNodeClick) {
        suppressNextNodeClick = false;
        return;
      }
      if ((e.target as HTMLElement).closest('.js-bot-remove-node, .bot-port')) return;
      botState.selectedNodeId = card.getAttribute('data-node-id');
      botState.simulatorOpen = false;
      botState.insertMenuAfterIndex = null;
      rerender();
    });
  });

  document.querySelectorAll('.js-bot-remove-node').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const flow = getCurrentFlow();
      if (!flow) return;
      const nodeId = btn.getAttribute('data-node-id');
      const remaining = parseNodes(flow.nodes_json)
        .filter((n) => n.id !== nodeId)
        .map((n) => {
          if (n.next_node_id === nodeId) n.next_node_id = '';
          if (Array.isArray(n.next_node_ids)) n.next_node_ids = n.next_node_ids.filter((id) => id !== nodeId);
          if (n.true_node_id === nodeId) n.true_node_id = '';
          if (n.false_node_id === nodeId) n.false_node_id = '';
          if (Array.isArray(n.buttons)) {
            n.buttons.forEach((b) => {
              if (b.next_node_id === nodeId) b.next_node_id = '';
              if (Array.isArray(b.next_node_ids)) b.next_node_ids = b.next_node_ids.filter((id) => id !== nodeId);
            });
          }
          if (n.option_targets) {
            for (const k of Object.keys(n.option_targets)) {
              if (n.option_targets[k] === nodeId) delete n.option_targets[k];
            }
          }
          return n;
        });
      flow.nodes_json = remaining;
      if (botState.selectedNodeId === nodeId) botState.selectedNodeId = null;
      rerender();
    });
  });

  document.querySelector('.js-bot-close-inspector')?.addEventListener('click', () => {
    botState.selectedNodeId = null;
    rerender();
  });

  // Live updates of node properties
  const updateSelectedNodeProp = (prop: string, val: any) => {
    const flow = getCurrentFlow();
    if (!flow || !botState.selectedNodeId) return;
    const nodes = parseNodes(flow.nodes_json);
    const target = nodes.find((n) => n.id === botState.selectedNodeId);
    if (!target) return;
    (target as any)[prop] = val;
    flow.nodes_json = nodes;
  };

  document.querySelectorAll('.js-node-prop').forEach((el) => {
    el.addEventListener('input', () => {
      const prop = el.getAttribute('data-prop')!;
      updateSelectedNodeProp(prop, (el as HTMLInputElement).value);
    });
  });

  document.querySelectorAll('.js-node-prop-num').forEach((el) => {
    el.addEventListener('change', () => {
      const prop = el.getAttribute('data-prop')!;
      const raw = (el as HTMLInputElement).value;
      updateSelectedNodeProp(prop, raw === '' ? null : Number(raw));
    });
  });

  document.querySelectorAll('.js-node-prop-bool').forEach((el) => {
    el.addEventListener('change', () => {
      const prop = el.getAttribute('data-prop')!;
      updateSelectedNodeProp(prop, (el as HTMLInputElement).checked);
    });
  });

  document.querySelectorAll('.js-node-prop-lines').forEach((el) => {
    el.addEventListener('input', () => {
      const prop = el.getAttribute('data-prop')!;
      const lines = (el as HTMLTextAreaElement).value
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
      updateSelectedNodeProp(prop, lines);
    });
  });

  // Chips de inserción rápida de variables ({{nombre}}, {{telefono}}, etc.) en Propiedades del Paso
  document.querySelectorAll('.js-bot-insert-var').forEach((btn) => {
    btn.addEventListener('click', () => {
      const token = btn.getAttribute('data-var') || '';
      const ta = document.getElementById('bot-node-text-area') as HTMLTextAreaElement | null;
      if (!ta || !token) return;
      const start = ta.selectionStart ?? ta.value.length;
      const end = ta.selectionEnd ?? ta.value.length;
      const nextVal = ta.value.slice(0, start) + token + ta.value.slice(end);
      ta.value = nextVal;
      ta.focus();
      ta.setSelectionRange(start + token.length, start + token.length);
      ta.dispatchEvent(new Event('input', { bubbles: true }));
    });
  });

  // Actualizar vista previa gráfica en vivo al editar propiedades del paso
  document.querySelectorAll('.js-node-prop').forEach((el) => {
    el.addEventListener('input', () => {
      const prop = el.getAttribute('data-prop');
      if (prop === 'text') {
        const previewTxt = document.querySelector('#bot-live-preview-bubble .bot-preview-txt');
        if (previewTxt) previewTxt.textContent = (el as HTMLTextAreaElement).value || 'Sin texto configurado';
      }
    });
  });

  document.querySelectorAll('.js-bot-set-delay').forEach((btn) => {
    btn.addEventListener('click', () => {
      const sec = Number(btn.getAttribute('data-delay-sec') || '0');
      updateSelectedNodeProp('reply_delay_sec', sec);
      rerender();
    });
  });

  // Edición de botones interactivos / ítems de lista Octuvia
  document.querySelector('.js-bot-add-button-opt')?.addEventListener('click', () => {
    const flow = getCurrentFlow();
    if (!flow || !botState.selectedNodeId) return;
    const nodes = parseNodes(flow.nodes_json);
    const target = nodes.find((n) => n.id === botState.selectedNodeId);
    if (!target) return;
    const list = Array.isArray(target.buttons) ? [...target.buttons] : [];
    const nextIdx = list.length + 1;
    list.push({ id: `opt_${nextIdx}`, title: `Opción ${nextIdx}`, description: '' });
    target.buttons = list;
    flow.nodes_json = nodes;
    rerender();
  });

  document.querySelectorAll('.js-bot-del-button-opt').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-btn-idx'));
      const flow = getCurrentFlow();
      if (!flow || !botState.selectedNodeId) return;
      const nodes = parseNodes(flow.nodes_json);
      const target = nodes.find((n) => n.id === botState.selectedNodeId);
      if (!target || !Array.isArray(target.buttons)) return;
      target.buttons = target.buttons.filter((_, i) => i !== idx);
      flow.nodes_json = nodes;
      rerender();
    });
  });

  document.querySelectorAll('.js-bot-btn-title').forEach((el) => {
    el.addEventListener('input', () => {
      const idx = Number(el.getAttribute('data-btn-idx'));
      const flow = getCurrentFlow();
      if (!flow || !botState.selectedNodeId) return;
      const nodes = parseNodes(flow.nodes_json);
      const target = nodes.find((n) => n.id === botState.selectedNodeId);
      if (!target || !Array.isArray(target.buttons) || !target.buttons[idx]) return;
      target.buttons[idx].title = (el as HTMLInputElement).value;
      flow.nodes_json = nodes;
    });
  });

  document.querySelectorAll('.js-bot-btn-desc').forEach((el) => {
    el.addEventListener('input', () => {
      const idx = Number(el.getAttribute('data-btn-idx'));
      const flow = getCurrentFlow();
      if (!flow || !botState.selectedNodeId) return;
      const nodes = parseNodes(flow.nodes_json);
      const target = nodes.find((n) => n.id === botState.selectedNodeId);
      if (!target || !Array.isArray(target.buttons) || !target.buttons[idx]) return;
      target.buttons[idx].description = (el as HTMLInputElement).value;
      flow.nodes_json = nodes;
    });
  });

  document.querySelectorAll('.js-bot-btn-target').forEach((el) => {
    el.addEventListener('change', () => {
      const idx = Number(el.getAttribute('data-btn-idx'));
      const flow = getCurrentFlow();
      if (!flow || !botState.selectedNodeId) return;
      const nodes = parseNodes(flow.nodes_json);
      const target = nodes.find((n) => n.id === botState.selectedNodeId);
      if (!target || !Array.isArray(target.buttons) || !target.buttons[idx]) return;
      target.buttons[idx].next_node_id = (el as HTMLSelectElement).value || '';
      flow.nodes_json = nodes;
      rerender();
    });
  });

  // Consultar plantillas aprobadas desde Octuvia API
  document.querySelector('.js-bot-load-octuvia-templates')?.addEventListener('click', async () => {
    try {
      const res = await apiFetch<any>('/api/octuvia/templates');
      const items = Array.isArray(res?.data) ? res.data : Array.isArray(res?.templates) ? res.templates : [];
      if (items.length === 0) {
        showSystemToast('Octuvia Plantillas', 'No se encontraron plantillas aprobadas en tu cuenta Octuvia.', 'info');
        return;
      }
      const names = items.map((t: any) => String(t.name || t.id)).filter(Boolean);
      const picked = await showSystemFormModal({
        title: 'Plantillas de Octuvia',
        subtitle: 'Selecciona una plantilla aprobada de tu cuenta Octuvia',
        icon: 'fileText',
        confirmLabel: 'Usar plantilla',
        fields: [
          {
            name: 'template_name',
            label: 'Plantilla disponible',
            type: 'select',
            value: names[0],
            required: true,
            options: names.map((n: string) => ({ value: n, label: n })),
          },
        ],
      });
      if (picked?.template_name) {
        updateSelectedNodeProp('template_name', picked.template_name);
        rerender();
        showSystemToast('Plantilla seleccionada', `Se configuró "${picked.template_name}".`, 'success');
      }
    } catch (err) {
      showSystemToast('Octuvia API', (err as Error).message, 'warning');
    }
  });

  document.querySelector('.js-bot-apply-script')?.addEventListener('click', () => {
    const flow = getCurrentFlow();
    const ta = document.getElementById('bot-script-json-editor') as HTMLTextAreaElement | null;
    if (!flow || !ta) return;
    try {
      const parsed = JSON.parse(ta.value);
      if (!Array.isArray(parsed)) throw new Error('El script debe ser un arreglo JSON de nodos.');
      flow.nodes_json = parsed;
      botState.activeView = 'builder';
      showSystemToast('Script aplicado', 'El flujo visual fue actualizado desde el JSON.', 'success');
      rerender();
    } catch (err) {
      showSystemToast('JSON inválido', (err as Error).message, 'danger');
    }
  });

  document.querySelector('.js-bot-save-flow')?.addEventListener('click', async () => {
    const flow = getCurrentFlow();
    if (!flow) return;
    const nameEl = document.getElementById('bot-flow-name-input') as HTMLInputElement | null;
    const activeEl = document.getElementById('bot-flow-active-toggle') as HTMLInputElement | null;
    const channelEl = document.getElementById('bot-flow-channel') as HTMLSelectElement | null;
    const triggerEl = document.getElementById('bot-flow-trigger') as HTMLSelectElement | null;
    const kwEl = document.getElementById('bot-flow-keywords') as HTMLInputElement | null;

    const keywords = kwEl
      ? kwEl.value
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : parseKeywords(flow.trigger_keywords);

    try {
      await apiFetch(`/api/bots/${flow.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: nameEl?.value.trim() || flow.name,
          is_active: activeEl ? activeEl.checked : flow.is_active,
          channel: channelEl?.value || flow.channel,
          trigger_type: triggerEl?.value || flow.trigger_type,
          trigger_keywords: keywords,
          nodes_json: parseNodes(flow.nodes_json),
        }),
      });
      await reloadFlows();
      showSystemToast('Flujo guardado', 'Los cambios del Bot CRM se guardaron correctamente.', 'success');
    } catch (err) {
      showSystemToast('Error al guardar', (err as Error).message, 'danger');
    }
  });

  document.querySelector('.js-bot-delete-flow')?.addEventListener('click', async () => {
    const flow = getCurrentFlow();
    if (!flow) return;
    const confirmed = await showSystemConfirmModal({
      title: 'Eliminar Flujo de Bot',
      description: `¿Seguro que deseas eliminar "${flow.name}"? Esta acción no se puede deshacer.`,
      confirmLabel: 'Eliminar flujo',
      cancelLabel: 'Cancelar',
      danger: true,
    });
    if (!confirmed) return;
    try {
      await apiFetch(`/api/bots/${flow.id}`, { method: 'DELETE' });
      botState.selectedFlowId = null;
      botState.selectedNodeId = null;
      await reloadFlows();
      showSystemToast('Flujo eliminado', 'El flujo fue eliminado.', 'info');
    } catch (err) {
      showSystemToast('Error', (err as Error).message, 'danger');
    }
  });

  // Simulador en vivo
  document.querySelectorAll('.js-bot-toggle-sim').forEach((btn) => {
    btn.addEventListener('click', () => {
      botState.simulatorOpen = !botState.simulatorOpen;
      if (botState.simulatorOpen) botState.selectedNodeId = null;
      rerender();
    });
  });

  document.querySelector('.js-bot-sim-reset')?.addEventListener('click', () => {
    botState.simulatorMessages = [];
    botState.simulatorTranscript = [];
    botState.simulatorInput = '';
    rerender();
  });

  const runLocalSimulation = (nodes: BotNodeItem[], customerMessages: string[]): SimulatedTranscriptItem[] => {
    const out: SimulatedTranscriptItem[] = [];
    const vars: Record<string, string> = {};
    const norm = (s: string) =>
      String(s || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim();
    const interp = (s: string) =>
      String(s || '')
        .replace(/\{\{\s*nombre\s*\}\}/gi, 'Cliente Demo')
        .replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_m, k) => vars[k] || '');
    const resolveBtnJump = (node: BotNodeItem, reply: string): string | null => {
      const rNorm = norm(reply);
      const list = node.buttons || [];
      for (let k = 0; k < list.length; k++) {
        const b = list[k];
        if (
          (b.id && norm(b.id) === rNorm) ||
          (b.title && (norm(b.title) === rNorm || rNorm.includes(norm(b.title)))) ||
          rNorm === String(k + 1)
        ) {
          return b.next_node_id || null;
        }
      }
      return null;
    };

    let cursor = 0;
    if (customerMessages.length > 0) {
      out.push({ sender: 'customer', text: customerMessages[0] });
      vars.last_customer_message = customerMessages[0];
      cursor = 1;
    }

    let i = 0;
    let steps = 0;
    while (i >= 0 && i < nodes.length && steps < 40) {
      steps++;
      const n = nodes[i];
      let jumped = false;

      if (n.type === 'bot_says') {
        out.push({ sender: 'bot', text: interp(n.text || '(Mensaje vacío)'), nodeType: n.type });
      } else if (n.type === 'interactive_buttons') {
        out.push({
          sender: 'bot',
          text: interp(n.text || 'Elige una opción:'),
          header: n.header_text || '',
          footer: n.footer_text || '',
          buttons: (n.buttons || []).slice(0, 3),
          nodeType: n.type,
        });
        if (cursor < customerMessages.length) {
          const r = customerMessages[cursor++];
          out.push({ sender: 'customer', text: r });
          if (n.variable) vars[n.variable] = r;
          vars.last_customer_message = r;
          const jt = resolveBtnJump(n, r);
          if (jt === '__end__') break;
          if (jt) {
            const idx = nodes.findIndex((x) => x.id === jt);
            if (idx >= 0) {
              i = idx;
              jumped = true;
            }
          }
        } else {
          out.push({ sender: 'system', text: 'Haz clic en un botón arriba o escribe una respuesta...', nodeType: n.type });
          break;
        }
      } else if (n.type === 'interactive_list') {
        out.push({
          sender: 'bot',
          text: interp(n.text || 'Selecciona de la lista:'),
          header: n.header_text || '',
          footer: n.footer_text || '',
          listLabel: n.list_button_label || 'Ver opciones',
          buttons: (n.buttons || []).slice(0, 10),
          nodeType: n.type,
        });
        if (cursor < customerMessages.length) {
          const r = customerMessages[cursor++];
          out.push({ sender: 'customer', text: r });
          if (n.variable) vars[n.variable] = r;
          vars.last_customer_message = r;
          const jt = resolveBtnJump(n, r);
          if (jt === '__end__') break;
          if (jt) {
            const idx = nodes.findIndex((x) => x.id === jt);
            if (idx >= 0) {
              i = idx;
              jumped = true;
            }
          }
        } else {
          out.push({ sender: 'system', text: 'Haz clic en una opción de la lista o escribe...', nodeType: n.type });
          break;
        }
      } else if (n.type === 'cta_url_button') {
        out.push({
          sender: 'bot',
          text: interp(n.text || ''),
          header: n.header_text || '',
          footer: n.footer_text || '',
          cta: { label: n.cta_label || 'Abrir enlace', url: n.cta_url || '#' },
          nodeType: n.type,
        });
      } else if (n.type === 'send_media') {
        out.push({
          sender: 'bot',
          text: interp(n.text || ''),
          media: { type: n.media_type || 'image', url: n.media_url || '', filename: n.media_filename || 'archivo' },
          nodeType: n.type,
        });
      } else if (n.type === 'octuvia_template') {
        out.push({
          sender: 'bot',
          text: `Parámetros: ${(n.template_params || []).join(', ') || 'ninguno'}`,
          template: { name: n.template_name || 'sin_nombre', lang: n.template_lang || 'es' },
          nodeType: n.type,
        });
      } else if (n.type === 'octuvia_flow') {
        out.push({
          sender: 'bot',
          text: interp(n.text || 'Completa este formulario:'),
          flow: { id: n.flow_id || 'FLOW_ID', cta: n.flow_cta || 'Abrir formulario' },
          nodeType: n.type,
        });
      } else if (n.type === 'send_location') {
        out.push({
          sender: 'bot',
          text: n.location_address || '',
          location: { name: n.location_name || 'Ubicación', address: n.location_address, lat: n.location_lat, lng: n.location_lng },
          nodeType: n.type,
        });
      } else if (n.type === 'octuvia_webhook') {
        out.push({ sender: 'system', text: `Webhook ${n.webhook_method || 'POST'} -> ${n.webhook_url || '(sin URL)'}`, nodeType: n.type });
      } else if (n.type === 'menu_options') {
        out.push({
          sender: 'bot',
          text: interp(n.text || 'Opciones:'),
          buttons: (n.options || []).map((o, idx) => ({ id: `opt_${idx + 1}`, title: `${idx + 1}. ${o}` })),
          nodeType: n.type,
        });
        if (cursor < customerMessages.length) {
          const r = customerMessages[cursor++];
          out.push({ sender: 'customer', text: r });
          if (n.variable) vars[n.variable] = r;
          vars.last_customer_message = r;
        } else {
          out.push({ sender: 'system', text: 'Esperando selección del cliente...', nodeType: n.type });
          break;
        }
      } else if (n.type === 'customer_says') {
        if (cursor < customerMessages.length) {
          const r = customerMessages[cursor++];
          out.push({ sender: 'customer', text: r });
          if (n.variable) vars[n.variable] = r;
          vars.last_customer_message = r;
        } else {
          out.push({ sender: 'system', text: `Esperando respuesta (${n.variable || 'entrada'})...`, nodeType: n.type });
          break;
        }
      } else if (n.type === 'decision_box') {
        const val = norm(String(vars[n.variable || 'last_customer_message'] || ''));
        const cmp = norm(String(n.value || ''));
        const passed =
          n.condition === 'equals'
            ? val === cmp
            : n.condition === 'starts_with'
              ? val.startsWith(cmp)
              : n.condition === 'not_empty'
                ? val.length > 0
                : val.includes(cmp);
        out.push({ sender: 'system', text: `Decisión "${n.label}": ${passed ? 'COINCIDE (SI)' : 'NO COINCIDE (NO)'}`, nodeType: n.type });
        const bt = passed ? n.true_node_id : n.false_node_id;
        if (bt === '__end__') break;
        if (bt) {
          const idx = nodes.findIndex((x) => x.id === bt);
          if (idx >= 0) {
            i = idx;
            jumped = true;
          }
        }
      } else if (n.type === 'wait_followup') {
        const num = Math.max(1, Number(n.delay_amount || 2));
        const unit = n.delay_unit === 'days' ? (num === 1 ? 'día' : 'días') : n.delay_unit === 'minutes' ? 'min' : num === 1 ? 'hora' : 'horas';
        out.push({
          sender: 'system',
          text: `Espera automática: ${num} ${unit}${n.cancel_on_reply !== false ? ' (se cancela si responde)' : ''}`,
          nodeType: n.type,
        });
        if (n.text) out.push({ sender: 'bot', text: interp(n.text), nodeType: n.type });
      } else if (n.type === 'create_ticket') {
        out.push({ sender: 'system', text: `Acción: Se creará Ticket [${n.ticket_priority || 'medium'}] — ${n.ticket_subject || 'Soporte'}`, nodeType: n.type });
      } else if (n.type === 'assign_agent') {
        if (n.text) out.push({ sender: 'bot', text: interp(n.text), nodeType: n.type });
        out.push({ sender: 'system', text: `Acción: Asignado a asesor humano${n.pause_bot !== false ? ' (Bot pausado)' : ''}`, nodeType: n.type });
      } else if (n.type === 'add_tag') {
        out.push({ sender: 'system', text: `Acción: Etiqueta aplicada "${n.tag_name || ''}"`, nodeType: n.type });
      } else if (n.type === 'move_pipeline') {
        out.push({ sender: 'system', text: `Acción: Lead movido a etapa "${n.stage_slug || 'new'}"`, nodeType: n.type });
      } else if (n.type === 'custom_field') {
        out.push({ sender: 'system', text: `Acción: Campo "${n.field_name || ''}" guardado en contacto`, nodeType: n.type });
      } else if (n.type === 'end_connection') {
        if (n.text) out.push({ sender: 'bot', text: interp(n.text), nodeType: n.type });
        out.push({ sender: 'system', text: `Fin del flujo${n.trigger_survey ? ' + Envío de Encuesta' : ''}`, nodeType: n.type });
        break;
      }

      if (!jumped && n.next_node_id) {
        if (n.next_node_id === '__end__') break;
        const idx = nodes.findIndex((x) => x.id === n.next_node_id);
        if (idx >= 0) {
          i = idx;
          jumped = true;
        }
      }
      if (!jumped) i++;
    }
    return out;
  };

  const executeSimulationStep = async (msgText: string) => {
    const flow = getCurrentFlow();
    if (!flow || !msgText.trim()) return;
    botState.simulatorMessages.push(msgText.trim());
    botState.simulatorInput = '';
    const currentNodes = parseNodes(flow.nodes_json);
    // Simulación instantánea local (soporta siempre todos los nodos Octuvia aunque el servidor no se haya reiniciado)
    botState.simulatorTranscript = runLocalSimulation(currentNodes, botState.simulatorMessages);
    rerender();
    // Sincronizar también con el backend si responde con formato enriquecido
    try {
      const res = await apiFetch<{ transcript: SimulatedTranscriptItem[] }>(
        `/api/bots/${flow.id}/simulate`,
        {
          method: 'POST',
          body: JSON.stringify({
            messages: botState.simulatorMessages,
            nodes_json: currentNodes,
          }),
        }
      );
      if (Array.isArray(res.transcript) && res.transcript.length >= botState.simulatorTranscript.length) {
        botState.simulatorTranscript = res.transcript;
        rerender();
      }
    } catch {
      // Mantener simulación local
    }
  };

  document.getElementById('bot-sim-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = document.getElementById('bot-sim-input') as HTMLInputElement | null;
    if (!input || !input.value.trim()) return;
    await executeSimulationStep(input.value.trim());
  });

  document.querySelectorAll('.js-bot-sim-click-opt').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const val = btn.getAttribute('data-opt-value') || '';
      if (val) await executeSimulationStep(val);
    });
  });

  // Controles de zoom y paneo horizontal del lienzo
  const canvasEl = document.getElementById('bot-horizontal-canvas');
  const stageEl = document.getElementById('bot-h-stage');
  const svgOverlay = document.getElementById('bot-branch-svg-overlay') as SVGSVGElement | null;

  document.querySelector('.js-bot-zoom-in')?.addEventListener('click', () => {
    botState.canvasZoom = Math.min(1.3, Math.round((Number(botState.canvasZoom || 1) + 0.1) * 10) / 10);
    rerender();
  });
  document.querySelector('.js-bot-zoom-out')?.addEventListener('click', () => {
    botState.canvasZoom = Math.max(0.6, Math.round((Number(botState.canvasZoom || 1) - 0.1) * 10) / 10);
    rerender();
  });
  document.querySelector('.js-bot-zoom-reset')?.addEventListener('click', () => {
    botState.canvasZoom = 1;
    rerender();
    requestAnimationFrame(() => {
      const c = document.getElementById('bot-horizontal-canvas');
      if (c) c.scrollTo({ left: 0, top: 0, behavior: 'smooth' });
    });
  });

  // Arrastrar fondo del lienzo para desplazarse horizontal/verticalmente con el mouse
  if (canvasEl) {
    let isPanning = false;
    let startX = 0;
    let startY = 0;
    let scrollL = 0;
    let scrollT = 0;

    canvasEl.addEventListener('mousedown', (e) => {
      const target = e.target as HTMLElement;
      if (target.closest('.bot-graph-node, .bot-port, .bot-plus-btn, .bot-insert-popover, .bot-canvas-controls, .bot-canvas-top-actions, .js-bot-wire-disconnect, button, input, select')) {
        return;
      }
      isPanning = true;
      canvasEl.classList.add('is-panning');
      startX = e.pageX - canvasEl.offsetLeft;
      startY = e.pageY - canvasEl.offsetTop;
      scrollL = canvasEl.scrollLeft;
      scrollT = canvasEl.scrollTop;
    });

    const stopPan = () => {
      isPanning = false;
      canvasEl.classList.remove('is-panning');
    };
    canvasEl.addEventListener('mouseleave', stopPan);
    canvasEl.addEventListener('mouseup', stopPan);
    canvasEl.addEventListener('mousemove', (e) => {
      if (!isPanning) return;
      e.preventDefault();
      const x = e.pageX - canvasEl.offsetLeft;
      const y = e.pageY - canvasEl.offsetTop;
      canvasEl.scrollLeft = scrollL - (x - startX);
      canvasEl.scrollTop = scrollT - (y - startY);
    });
  }

  type GraphEdge = {
    key: string;
    fromSelector: string;
    toId: string;
    color: string;
    kind: 'start' | 'next' | 'button' | 'true' | 'false' | 'menu_opt';
    fromId: string;
    btnIdx?: number;
    optIdx?: number;
  };

  const getPortCenter = (el: Element): { x: number; y: number } | null => {
    if (!stageEl) return null;
    const zoom = Number(botState.canvasZoom || 1);
    const stageRect = stageEl.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    return {
      x: (r.left + r.width / 2 - stageRect.left) / zoom,
      y: (r.top + r.height / 2 - stageRect.top) / zoom,
    };
  };

  const makeBezierPath = (x1: number, y1: number, x2: number, y2: number): string => {
    const dx = Math.max(60, Math.abs(x2 - x1) * 0.48);
    return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
  };

  // Dibujar todos los cables curvos SVG entre puertos (soporta múltiples conexiones por puerto)
  const drawHorizontalBranchConnectors = () => {
    const flow = getCurrentFlow();
    if (!flow || !stageEl || !svgOverlay) return;
    const nodes = parseNodes(flow.nodes_json);

    // Ajustar tamaño del escenario 2D para que todos los nodos y cables quepan con holgura
    const maxX = nodes.reduce((acc, n) => Math.max(acc, Number(n.pos_x || 240) + 380), 900);
    const maxY = nodes.reduce((acc, n) => Math.max(acc, Number(n.pos_y || 140) + 360), 620);
    stageEl.style.width = `${Math.max(maxX, 1100)}px`;
    stageEl.style.height = `${Math.max(maxY, 640)}px`;

    const width = Math.max(maxX, 1100);
    const height = Math.max(maxY, 640);
    svgOverlay.setAttribute('width', String(width));
    svgOverlay.setAttribute('height', String(height));
    svgOverlay.setAttribute('viewBox', `0 0 ${width} ${height}`);

    const edges: GraphEdge[] = [];
    nodes.forEach((n) => {
      if (n.is_entry) {
        edges.push({
          key: `start|${n.id}`,
          fromSelector: `.bot-port-out[data-port-from="__start__"]`,
          toId: n.id,
          color: '#10b981',
          kind: 'start',
          fromId: '__start__',
        });
      }

      if (n.type === 'interactive_buttons' || n.type === 'interactive_list') {
        (n.buttons || []).forEach((b, idx) => {
          const targets = Array.from(
            new Set([...(Array.isArray(b.next_node_ids) ? b.next_node_ids : []), ...(b.next_node_id ? [b.next_node_id] : [])])
          ).filter((t) => t && t !== '__end__');
          targets.forEach((toId) => {
            edges.push({
              key: `button|${n.id}|${idx}|${toId}`,
              fromSelector: `.bot-port-out[data-port-from="${CSS.escape(n.id)}"][data-port-kind="button"][data-btn-idx="${idx}"]`,
              toId,
              color: '#4f46e5',
              kind: 'button',
              fromId: n.id,
              btnIdx: idx,
            });
          });
        });
      } else if (n.type === 'decision_box') {
        if (n.true_node_id && n.true_node_id !== '__end__') {
          edges.push({
            key: `true|${n.id}|${n.true_node_id}`,
            fromSelector: `.bot-port-out[data-port-from="${CSS.escape(n.id)}"][data-port-kind="true"]`,
            toId: n.true_node_id,
            color: '#10b981',
            kind: 'true',
            fromId: n.id,
          });
        }
        if (n.false_node_id && n.false_node_id !== '__end__') {
          edges.push({
            key: `false|${n.id}|${n.false_node_id}`,
            fromSelector: `.bot-port-out[data-port-from="${CSS.escape(n.id)}"][data-port-kind="false"]`,
            toId: n.false_node_id,
            color: '#ef4444',
            kind: 'false',
            fromId: n.id,
          });
        }
      } else if (n.type === 'menu_options' && n.option_targets) {
        (n.options || []).forEach((_opt, idx) => {
          const toId = n.option_targets?.[String(idx + 1)];
          if (toId && toId !== '__end__') {
            edges.push({
              key: `menu_opt|${n.id}|${idx}|${toId}`,
              fromSelector: `.bot-port-out[data-port-from="${CSS.escape(n.id)}"][data-port-kind="menu_opt"][data-opt-idx="${idx}"]`,
              toId,
              color: '#0ea5e9',
              kind: 'menu_opt',
              fromId: n.id,
              optIdx: idx,
            });
          }
        });
      } else {
        const targets = Array.from(
          new Set([...(Array.isArray(n.next_node_ids) ? n.next_node_ids : []), ...(n.next_node_id ? [n.next_node_id] : [])])
        ).filter((t) => t && t !== '__end__');
        const metaColor = NODE_META[n.type]?.color || '#6366f1';
        targets.forEach((toId) => {
          edges.push({
            key: `next|${n.id}|${toId}`,
            fromSelector: `.bot-port-out[data-port-from="${CSS.escape(n.id)}"][data-port-kind="next"]`,
            toId,
            color: metaColor,
            kind: 'next',
            fromId: n.id,
          });
        });
      }
    });

    const defs = `
      <defs>
        <marker id="bot-arrow-generic" markerWidth="9" markerHeight="9" refX="7" refY="4.5" orient="auto">
          <path d="M0,1 L8,4.5 L0,8 Z" fill="context-stroke"/>
        </marker>
      </defs>
    `;

    const pathsHtml: string[] = [];
    edges.forEach((edge) => {
      const fromPort = stageEl.querySelector(edge.fromSelector);
      const toPort = stageEl.querySelector(`.bot-port-in[data-port-to="${CSS.escape(edge.toId)}"]`);
      if (!fromPort || !toPort) return;
      const p1 = getPortCenter(fromPort);
      const p2 = getPortCenter(toPort);
      if (!p1 || !p2) return;
      const d = makeBezierPath(p1.x, p1.y, p2.x, p2.y);

      pathsHtml.push(`
        <g class="bot-wire-group js-bot-wire-disconnect" data-edge-key="${escapeHtml(edge.key)}" style="cursor:pointer;pointer-events:stroke;">
          <path d="${d}" fill="none" stroke="transparent" stroke-width="14"/>
          <path class="bot-wire-visible" d="${d}" fill="none" stroke="${edge.color}" stroke-width="2.5" stroke-linecap="round" marker-end="url(#bot-arrow-generic)"/>
          <title>Clic para desconectar este cable</title>
        </g>
      `);
    });

    // Mantener el cable vivo de arrastre si existe
    const liveWire = svgOverlay.querySelector('#bot-live-drag-wire');
    svgOverlay.innerHTML = defs + pathsHtml.join('');
    if (liveWire) svgOverlay.appendChild(liveWire);

    // Clic en cable para desconectar
    svgOverlay.querySelectorAll('.js-bot-wire-disconnect').forEach((g) => {
      g.addEventListener('click', (e) => {
        e.stopPropagation();
        const key = g.getAttribute('data-edge-key') || '';
        const parts = key.split('|');
        const kind = parts[0];
        const currentFlow = getCurrentFlow();
        if (!currentFlow) return;
        const list = parseNodes(currentFlow.nodes_json);

        if (kind === 'start') {
          const target = list.find((n) => n.id === parts[1]);
          if (target) target.is_entry = false;
        } else if (kind === 'next') {
          const src = list.find((n) => n.id === parts[1]);
          const toId = parts[2];
          if (src) {
            const arr = Array.from(
              new Set([...(Array.isArray(src.next_node_ids) ? src.next_node_ids : []), ...(src.next_node_id ? [src.next_node_id] : [])])
            ).filter((id) => id !== toId);
            src.next_node_ids = arr;
            src.next_node_id = arr[0] || '';
          }
        } else if (kind === 'button') {
          const src = list.find((n) => n.id === parts[1]);
          const idx = Number(parts[2]);
          const toId = parts[3];
          if (src?.buttons?.[idx]) {
            const b = src.buttons[idx];
            const arr = Array.from(
              new Set([...(Array.isArray(b.next_node_ids) ? b.next_node_ids : []), ...(b.next_node_id ? [b.next_node_id] : [])])
            ).filter((id) => id !== toId);
            b.next_node_ids = arr;
            b.next_node_id = arr[0] || '';
          }
        } else if (kind === 'true') {
          const src = list.find((n) => n.id === parts[1]);
          if (src) src.true_node_id = '';
        } else if (kind === 'false') {
          const src = list.find((n) => n.id === parts[1]);
          if (src) src.false_node_id = '';
        } else if (kind === 'menu_opt') {
          const src = list.find((n) => n.id === parts[1]);
          const idx = Number(parts[2]);
          if (src?.option_targets) delete src.option_targets[String(idx + 1)];
        }

        currentFlow.nodes_json = list;
        rerender();
      });
    });
  };

  // Arrastrar tarjetas de nodos libremente en 2D (compatible con Mouse y Touch/APK)
  document.querySelectorAll('.bot-node-card-h').forEach((cardEl) => {
    const card = cardEl as HTMLElement;
    card.addEventListener('pointerdown', (e: PointerEvent) => {
      const target = e.target as HTMLElement;
      if (target.closest('.bot-port, .js-bot-remove-node, button, input, select')) return;
      // En pantallas táctiles solo arrastrar desde la cabecera para no interferir con el scroll del lienzo
      if (e.pointerType === 'touch' && !target.closest('.bot-node-h-top')) return;
      const nodeId = card.getAttribute('data-node-id');
      const flow = getCurrentFlow();
      if (!flow || !nodeId) return;
      const nodes = parseNodes(flow.nodes_json);
      const node = nodes.find((n) => n.id === nodeId);
      if (!node) return;

      const zoom = Number(botState.canvasZoom || 1);
      const startClientX = e.clientX;
      const startClientY = e.clientY;
      const origX = Number(node.pos_x || 240);
      const origY = Number(node.pos_y || 140);
      let moved = false;

      const onMove = (ev: PointerEvent) => {
        const dx = (ev.clientX - startClientX) / zoom;
        const dy = (ev.clientY - startClientY) / zoom;
        if (Math.abs(dx) > 4 || Math.abs(dy) > 4) moved = true;
        if (!moved) return;
        node.pos_x = Math.max(24, Math.round(origX + dx));
        node.pos_y = Math.max(24, Math.round(origY + dy));
        card.style.left = `${node.pos_x}px`;
        card.style.top = `${node.pos_y}px`;
        card.classList.add('is-dragging');
        drawHorizontalBranchConnectors();
      };

      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        card.classList.remove('is-dragging');
        if (moved) {
          suppressNextNodeClick = true;
          flow.nodes_json = nodes;
        }
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    });
  });

  // Jalar conectores desde cualquier puerto de salida (.js-bot-port-drag) — Mouse + Touch/APK
  document.querySelectorAll('.js-bot-port-drag').forEach((portEl) => {
    portEl.addEventListener('pointerdown', (e) => {
      const pe = e as PointerEvent;
      pe.preventDefault();
      pe.stopPropagation();
      if (!stageEl || !svgOverlay) return;

      const fromId = portEl.getAttribute('data-port-from') || '';
      const portKind = portEl.getAttribute('data-port-kind') || 'next';
      const btnIdx = Number(portEl.getAttribute('data-btn-idx') || '-1');
      const optIdx = Number(portEl.getAttribute('data-opt-idx') || '-1');
      const startPt = getPortCenter(portEl);
      if (!startPt) return;

      const zoom = Number(botState.canvasZoom || 1);
      const ns = 'http://www.w3.org/2000/svg';
      const livePath = document.createElementNS(ns, 'path');
      livePath.setAttribute('id', 'bot-live-drag-wire');
      livePath.setAttribute('fill', 'none');
      livePath.setAttribute('stroke', '#4f46e5');
      livePath.setAttribute('stroke-width', '2.8');
      livePath.setAttribute('stroke-dasharray', '7 5');
      livePath.setAttribute('stroke-linecap', 'round');
      svgOverlay.appendChild(livePath);

      let hoveredCard: HTMLElement | null = null;

      const onMove = (ev: PointerEvent) => {
        ev.preventDefault();
        const stageRect = stageEl.getBoundingClientRect();
        const mx = (ev.clientX - stageRect.left) / zoom;
        const my = (ev.clientY - stageRect.top) / zoom;
        livePath.setAttribute('d', makeBezierPath(startPt.x, startPt.y, mx, my));

        if (hoveredCard) hoveredCard.classList.remove('is-drop-target');
        const under = document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null;
        const card = under?.closest('.bot-node-card-h') as HTMLElement | null;
        if (card && card.getAttribute('data-node-id') !== fromId) {
          hoveredCard = card;
          hoveredCard.classList.add('is-drop-target');
        } else {
          hoveredCard = null;
        }
      };

      const onUp = (ev: PointerEvent) => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        livePath.remove();
        if (hoveredCard) hoveredCard.classList.remove('is-drop-target');

        const under = document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null;
        const targetPort = under?.closest('.bot-port-in') as HTMLElement | null;
        const targetCard = under?.closest('.bot-node-card-h') as HTMLElement | null;
        const toId = targetPort?.getAttribute('data-port-to') || targetCard?.getAttribute('data-node-id') || '';

        if (!toId || toId === fromId) return;
        const flow = getCurrentFlow();
        if (!flow) return;
        const nodes = parseNodes(flow.nodes_json);

        if (portKind === 'start') {
          const targetNode = nodes.find((n) => n.id === toId);
          if (targetNode) targetNode.is_entry = true;
        } else {
          const srcNode = nodes.find((n) => n.id === fromId);
          if (!srcNode) return;
          if (portKind === 'next') {
            const arr = Array.from(
              new Set([
                ...(Array.isArray(srcNode.next_node_ids) ? srcNode.next_node_ids : []),
                ...(srcNode.next_node_id ? [srcNode.next_node_id] : []),
                toId,
              ])
            ).filter((id) => id && id !== '__end__');
            srcNode.next_node_ids = arr;
            srcNode.next_node_id = arr[0] || '';
          } else if (portKind === 'button' && srcNode.buttons?.[btnIdx]) {
            const b = srcNode.buttons[btnIdx];
            const arr = Array.from(
              new Set([
                ...(Array.isArray(b.next_node_ids) ? b.next_node_ids : []),
                ...(b.next_node_id ? [b.next_node_id] : []),
                toId,
              ])
            ).filter((id) => id && id !== '__end__');
            b.next_node_ids = arr;
            b.next_node_id = arr[0] || '';
          } else if (portKind === 'true') {
            srcNode.true_node_id = toId;
          } else if (portKind === 'false') {
            srcNode.false_node_id = toId;
          } else if (portKind === 'menu_opt' && optIdx >= 0) {
            if (!srcNode.option_targets) srcNode.option_targets = {};
            srcNode.option_targets[String(optIdx + 1)] = toId;
          }
        }

        flow.nodes_json = nodes;
        rerender();
      };

      window.addEventListener('pointermove', onMove, { passive: false });
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    });
  });

  requestAnimationFrame(drawHorizontalBranchConnectors);
}
