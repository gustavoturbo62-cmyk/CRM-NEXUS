import bcrypt from 'bcryptjs';
import { db } from './db';

const DEFAULT_SVG_ICON = `data:image/svg+xml;utf8,` + encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
    <defs>
      <linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#4f46e5"/>
        <stop offset="100%" stop-color="#06b6d4"/>
      </linearGradient>
    </defs>
    <rect width="512" height="512" rx="120" fill="url(#g)"/>
    <path d="M148 364V148h52l112 142V148h52v216h-52L200 222v142h-52z" fill="#ffffff"/>
  </svg>`
);

export async function initializeSchema(): Promise<void> {
  await db.init();

  await db.exec(`
    CREATE TABLE IF NOT EXISTS system_settings (
      id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
      -- Pestaña 1: Configuración Global
      commercial_name VARCHAR(160) NOT NULL DEFAULT 'NexusCRM Cloud',
      legal_name VARCHAR(200) NOT NULL DEFAULT 'Nexus Technologies S.A.C.',
      ruc VARCHAR(30) NOT NULL DEFAULT '20609845123',
      phone VARCHAR(40) NOT NULL DEFAULT '+51 987 654 321',
      email VARCHAR(160) NOT NULL DEFAULT 'contacto@nexuscrm.pe',
      currency VARCHAR(10) NOT NULL DEFAULT 'PEN',

      -- Pestaña 2: Personalización (Colores y Fondo Modo Claro)
      btn_bg_light VARCHAR(20) NOT NULL DEFAULT '#4f46e5',
      btn_text_light VARCHAR(20) NOT NULL DEFAULT '#ffffff',
      widget_bg_light VARCHAR(20) NOT NULL DEFAULT '#ffffff',
      widget_border_light VARCHAR(20) NOT NULL DEFAULT '#e2e8f0',
      widget_accent_light VARCHAR(20) NOT NULL DEFAULT '#4f46e5',
      page_bg_light VARCHAR(20) NOT NULL DEFAULT '#f8fafc',

      -- Pestaña 2: Personalización (Colores y Fondo Modo Oscuro)
      btn_bg_dark VARCHAR(20) NOT NULL DEFAULT '#6366f1',
      btn_text_dark VARCHAR(20) NOT NULL DEFAULT '#ffffff',
      widget_bg_dark VARCHAR(20) NOT NULL DEFAULT '#111827',
      widget_border_dark VARCHAR(20) NOT NULL DEFAULT '#1f2937',
      widget_accent_dark VARCHAR(20) NOT NULL DEFAULT '#818cf8',
      page_bg_dark VARCHAR(20) NOT NULL DEFAULT '#090d16',

      -- Notificaciones (Toasts)
      toast_style VARCHAR(40) NOT NULL DEFAULT 'glass',
      toast_position VARCHAR(40) NOT NULL DEFAULT 'top-right',
      toast_position_mobile VARCHAR(40) NOT NULL DEFAULT 'top-center',
      toast_position_tablet VARCHAR(40) NOT NULL DEFAULT 'top-right',

      -- Modales de Confirmación
      modal_style VARCHAR(40) NOT NULL DEFAULT 'modern-clean',
      modal_position VARCHAR(40) NOT NULL DEFAULT 'center',

      -- Tipografía y Tamaño Global
      font_family VARCHAR(60) NOT NULL DEFAULT 'space-grotesk-inter',
      font_scale VARCHAR(30) NOT NULL DEFAULT 'normal',

      -- Modelo Global de Tablas y Reglas Responsivas
      table_model VARCHAR(40) NOT NULL DEFAULT 'modern-minimal',
      table_responsive_cards BOOLEAN NOT NULL DEFAULT TRUE,
      table_card_collapse_threshold INTEGER NOT NULL DEFAULT 4,

      -- Branding y PWA
      favicon_url TEXT NOT NULL DEFAULT '',
      pwa_logo_url TEXT NOT NULL DEFAULT '',

      updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    -- Pestaña 4 de Configuración: Conexiones Omnicanal (WhatsApp QR vs API, Facebook, Instagram, TikTok)
    CREATE TABLE IF NOT EXISTS channel_connections (
      id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
      -- WhatsApp Modo Activo: 'qr' (Solo mensajes vía Servidor QR interno) o 'api' (Masivos, Chatbot, Cloud API)
      wa_active_mode VARCHAR(20) NOT NULL DEFAULT 'qr',

      -- WhatsApp Modo 1: Servidor QR interno tipo WhatsApp Web
      wa_qr_status VARCHAR(30) NOT NULL DEFAULT 'awaiting_scan',
      wa_qr_phone VARCHAR(50) NOT NULL DEFAULT '+51 987 654 321',
      wa_qr_device VARCHAR(120) NOT NULL DEFAULT 'Servidor Interno Nexus-WA-Node01',
      wa_qr_session_code TEXT NOT NULL DEFAULT '',

      -- WhatsApp Modo 2: WhatsApp Cloud API Oficial (Masivos + Chatbot)
      wa_api_status VARCHAR(30) NOT NULL DEFAULT 'disconnected',
      wa_phone_number_id VARCHAR(80) NOT NULL DEFAULT '104928374651920',
      wa_business_account_id VARCHAR(80) NOT NULL DEFAULT '294817263548192',
      wa_access_token TEXT NOT NULL DEFAULT 'EAAGm0PX4ZCpsBAO9xTokenDemo OficialMetaCloudAPI',
      wa_verify_token VARCHAR(120) NOT NULL DEFAULT 'nexus_verify_webhook_2026',
      wa_mass_messaging_enabled BOOLEAN NOT NULL DEFAULT TRUE,
      wa_chatbot_enabled BOOLEAN NOT NULL DEFAULT TRUE,
      wa_chatbot_prompt TEXT NOT NULL DEFAULT 'Hola, bienvenido a nuestro canal oficial. Un asesor o nuestro asistente automatizado atenderá tu consulta enseguida.',

      -- Facebook Messenger
      fb_connected BOOLEAN NOT NULL DEFAULT FALSE,
      fb_page_name VARCHAR(150) NOT NULL DEFAULT '',
      fb_page_id VARCHAR(80) NOT NULL DEFAULT '',
      fb_access_token TEXT NOT NULL DEFAULT '',
      fb_auto_sync BOOLEAN NOT NULL DEFAULT TRUE,

      -- Instagram Direct
      ig_connected BOOLEAN NOT NULL DEFAULT FALSE,
      ig_username VARCHAR(120) NOT NULL DEFAULT '',
      ig_account_id VARCHAR(80) NOT NULL DEFAULT '',
      ig_access_token TEXT NOT NULL DEFAULT '',
      ig_sync_stories BOOLEAN NOT NULL DEFAULT TRUE,

      -- TikTok Business Messaging
      tt_connected BOOLEAN NOT NULL DEFAULT FALSE,
      tt_account_handle VARCHAR(120) NOT NULL DEFAULT '',
      tt_client_key VARCHAR(80) NOT NULL DEFAULT '',
      tt_access_token TEXT NOT NULL DEFAULT '',
      tt_sync_leads BOOLEAN NOT NULL DEFAULT TRUE,

      updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS modules_catalog (
      module_key VARCHAR(60) PRIMARY KEY,
      name VARCHAR(100) NOT NULL,
      description VARCHAR(255) NOT NULL,
      category VARCHAR(60) NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS roles (
      id SERIAL PRIMARY KEY,
      name VARCHAR(100) NOT NULL UNIQUE,
      slug VARCHAR(100) NOT NULL UNIQUE,
      description VARCHAR(255) NOT NULL DEFAULT '',
      badge_color VARCHAR(20) NOT NULL DEFAULT '#4f46e5',
      is_system BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS role_permissions (
      id SERIAL PRIMARY KEY,
      role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
      module_key VARCHAR(60) NOT NULL REFERENCES modules_catalog(module_key) ON DELETE CASCADE,
      can_view BOOLEAN NOT NULL DEFAULT TRUE,
      can_create BOOLEAN NOT NULL DEFAULT FALSE,
      can_edit BOOLEAN NOT NULL DEFAULT FALSE,
      can_delete BOOLEAN NOT NULL DEFAULT FALSE,
      UNIQUE(role_id, module_key)
    );

    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      full_name VARCHAR(150) NOT NULL,
      email VARCHAR(160) NOT NULL UNIQUE,
      password_hash VARCHAR(255) NOT NULL,
      phone VARCHAR(40) NOT NULL DEFAULT '',
      job_title VARCHAR(100) NOT NULL DEFAULT 'Ejecutivo SaaS',
      department VARCHAR(100) NOT NULL DEFAULT 'Operaciones',
      role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE RESTRICT,
      avatar_url TEXT NOT NULL DEFAULT '',
      status VARCHAR(20) NOT NULL DEFAULT 'active',
      monthly_quota NUMERIC(12, 2) NOT NULL DEFAULT 15000.00,
      last_login TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    -- Bandeja Principal de Mensajes Omnicanal (WhatsApp, Facebook, Instagram, TikTok)
    CREATE TABLE IF NOT EXISTS omnichannel_conversations (
      id SERIAL PRIMARY KEY,
      channel VARCHAR(30) NOT NULL, -- 'whatsapp' | 'facebook' | 'instagram' | 'tiktok'
      contact_name VARCHAR(150) NOT NULL,
      contact_handle VARCHAR(120) NOT NULL,
      avatar_color VARCHAR(20) NOT NULL DEFAULT '#4f46e5',
      unread_count INTEGER NOT NULL DEFAULT 0,
      estimated_value NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
      tag VARCHAR(60) NOT NULL DEFAULT 'Lead Activo',
      last_message_text TEXT NOT NULL DEFAULT '',
      last_message_time VARCHAR(40) NOT NULL DEFAULT 'Ahora',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS omnichannel_messages (
      id SERIAL PRIMARY KEY,
      conversation_id INTEGER NOT NULL REFERENCES omnichannel_conversations(id) ON DELETE CASCADE,
      sender_type VARCHAR(20) NOT NULL, -- 'contact' | 'agent' | 'chatbot' | 'broadcast'
      sender_name VARCHAR(120) NOT NULL,
      body TEXT NOT NULL,
      delivery_via VARCHAR(40) NOT NULL DEFAULT 'standard', -- 'wa-qr' | 'wa-api' | 'wa-chatbot' | 'wa-broadcast' | 'meta' | 'tiktok'
      time_label VARCHAR(40) NOT NULL DEFAULT '10:30',
      media_type VARCHAR(20) NOT NULL DEFAULT 'none', -- 'none' | 'image' | 'video' | 'audio' | 'document'
      media_url TEXT NOT NULL DEFAULT '',
      media_filename VARCHAR(180) NOT NULL DEFAULT '',
      media_mimetype VARCHAR(100) NOT NULL DEFAULT '',
      wa_message_id VARCHAR(120) NOT NULL DEFAULT '',
      delivery_status VARCHAR(20) NOT NULL DEFAULT 'read', -- 'sent' | 'delivered' | 'read'
      reply_to_id INTEGER REFERENCES omnichannel_messages(id) ON DELETE SET NULL,
      reply_to_sender VARCHAR(120) NOT NULL DEFAULT '',
      reply_to_body TEXT NOT NULL DEFAULT '',
      is_forwarded BOOLEAN NOT NULL DEFAULT false,
      is_edited BOOLEAN NOT NULL DEFAULT false,
      is_deleted BOOLEAN NOT NULL DEFAULT false,
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    -- Respuestas Automáticas / Rápidas invocables con "/" (Slash Commands) y Multimedia
    CREATE TABLE IF NOT EXISTS quick_replies (
      id SERIAL PRIMARY KEY,
      shortcut VARCHAR(60) NOT NULL UNIQUE,
      title VARCHAR(120) NOT NULL,
      body TEXT NOT NULL DEFAULT '',
      media_type VARCHAR(20) NOT NULL DEFAULT 'none', -- 'none' | 'image' | 'video' | 'audio' | 'document'
      media_url TEXT NOT NULL DEFAULT '',
      media_filename VARCHAR(180) NOT NULL DEFAULT '',
      media_mimetype VARCHAR(100) NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    -- Catálogo de Etiquetas Modernas (para Chats/Clientes y Usuarios)
    CREATE TABLE IF NOT EXISTS crm_tags (
      id SERIAL PRIMARY KEY,
      name VARCHAR(60) NOT NULL UNIQUE,
      color VARCHAR(20) NOT NULL DEFAULT '#10b981',
      scope VARCHAR(20) NOT NULL DEFAULT 'both', -- 'chat' | 'user' | 'both'
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    -- Notas Internas Aparte por cada Chat / Cliente
    CREATE TABLE IF NOT EXISTS conversation_notes (
      id SERIAL PRIMARY KEY,
      conversation_id INTEGER NOT NULL REFERENCES omnichannel_conversations(id) ON DELETE CASCADE,
      author_name VARCHAR(120) NOT NULL DEFAULT 'Agente',
      content TEXT NOT NULL,
      color VARCHAR(20) NOT NULL DEFAULT '#f59e0b',
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    -- Registro de archivos multimedia (Cloudflare R2 / local) para cuota de 3GB y Modo Dios
    CREATE TABLE IF NOT EXISTS storage_files (
      id SERIAL PRIMARY KEY,
      storage_provider VARCHAR(20) NOT NULL DEFAULT 'local',
      object_key TEXT NOT NULL,
      public_url TEXT NOT NULL,
      filename VARCHAR(200) NOT NULL DEFAULT '',
      mime_type VARCHAR(100) NOT NULL DEFAULT 'application/octet-stream',
      folder VARCHAR(60) NOT NULL DEFAULT 'chat',
      size_bytes BIGINT NOT NULL DEFAULT 0,
      original_size_bytes BIGINT NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    ALTER TABLE channel_connections ALTER COLUMN wa_qr_session_code TYPE TEXT;
    ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS plan_name VARCHAR(80) NOT NULL DEFAULT 'Plan Emprendedor';
    ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS plan_price_usd NUMERIC(10, 2) NOT NULL DEFAULT 19.00;
    ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS plan_status VARCHAR(30) NOT NULL DEFAULT 'active';
    ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS plan_start_date VARCHAR(40) NOT NULL DEFAULT '';
    ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS plan_renewal_date VARCHAR(40) NOT NULL DEFAULT '';
    ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS storage_quota_gb NUMERIC(10, 2) NOT NULL DEFAULT 3.00;
    ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS storage_extra_price_usd NUMERIC(10, 2) NOT NULL DEFAULT 2.00;
    ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS storage_upgrade_url TEXT NOT NULL DEFAULT '';
    ALTER TABLE omnichannel_conversations ADD COLUMN IF NOT EXISTS tags_json JSONB NOT NULL DEFAULT '[]'::jsonb;
    ALTER TABLE omnichannel_conversations ADD COLUMN IF NOT EXISTS assigned_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL;
    ALTER TABLE omnichannel_conversations ADD COLUMN IF NOT EXISTS avatar_url TEXT NOT NULL DEFAULT '';
    ALTER TABLE omnichannel_conversations ADD COLUMN IF NOT EXISTS is_archived BOOLEAN NOT NULL DEFAULT false;
    ALTER TABLE omnichannel_conversations ADD COLUMN IF NOT EXISTS is_closed BOOLEAN NOT NULL DEFAULT false;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS tags_json JSONB NOT NULL DEFAULT '[]'::jsonb;
    ALTER TABLE omnichannel_messages ADD COLUMN IF NOT EXISTS media_type VARCHAR(20) NOT NULL DEFAULT 'none';
    ALTER TABLE omnichannel_messages ADD COLUMN IF NOT EXISTS media_url TEXT NOT NULL DEFAULT '';
    ALTER TABLE omnichannel_messages ADD COLUMN IF NOT EXISTS media_filename VARCHAR(180) NOT NULL DEFAULT '';
    ALTER TABLE omnichannel_messages ADD COLUMN IF NOT EXISTS media_mimetype VARCHAR(100) NOT NULL DEFAULT '';
    ALTER TABLE omnichannel_messages ADD COLUMN IF NOT EXISTS wa_message_id VARCHAR(120) NOT NULL DEFAULT '';
    ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS toast_position_mobile VARCHAR(40) NOT NULL DEFAULT 'top-center';
    ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS toast_position_tablet VARCHAR(40) NOT NULL DEFAULT 'top-right';
    ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS chat_theme VARCHAR(40) NOT NULL DEFAULT 'material3';
    ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS datepicker_style VARCHAR(40) NOT NULL DEFAULT 'm3-expressive';
    ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS select_style VARCHAR(40) NOT NULL DEFAULT 'm3-outlined';
    ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS number_input_style VARCHAR(40) NOT NULL DEFAULT 'm3-stepper';
    ALTER TABLE channel_connections ADD COLUMN IF NOT EXISTS octuvia_api_key TEXT NOT NULL DEFAULT '';
    ALTER TABLE channel_connections ADD COLUMN IF NOT EXISTS octuvia_account_id VARCHAR(120) NOT NULL DEFAULT '';
    ALTER TABLE channel_connections ADD COLUMN IF NOT EXISTS octuvia_webhook_secret TEXT NOT NULL DEFAULT '';
    ALTER TABLE channel_connections ADD COLUMN IF NOT EXISTS octuvia_platform VARCHAR(40) NOT NULL DEFAULT 'whatsapp';
    ALTER TABLE channel_connections ADD COLUMN IF NOT EXISTS r2_account_id VARCHAR(120) NOT NULL DEFAULT '';
    ALTER TABLE channel_connections ADD COLUMN IF NOT EXISTS r2_access_key_id VARCHAR(160) NOT NULL DEFAULT '';
    ALTER TABLE channel_connections ADD COLUMN IF NOT EXISTS r2_secret_access_key TEXT NOT NULL DEFAULT '';
    ALTER TABLE channel_connections ADD COLUMN IF NOT EXISTS r2_bucket_name VARCHAR(120) NOT NULL DEFAULT '';
    ALTER TABLE channel_connections ADD COLUMN IF NOT EXISTS r2_public_url TEXT NOT NULL DEFAULT '';
    ALTER TABLE channel_connections ADD COLUMN IF NOT EXISTS master_panel_url TEXT NOT NULL DEFAULT '';
    ALTER TABLE channel_connections ADD COLUMN IF NOT EXISTS master_instance_key TEXT NOT NULL DEFAULT '';
    ALTER TABLE channel_connections ADD COLUMN IF NOT EXISTS ai_enabled BOOLEAN NOT NULL DEFAULT false;
    ALTER TABLE channel_connections ADD COLUMN IF NOT EXISTS ai_provider VARCHAR(30) NOT NULL DEFAULT 'gemini';
    ALTER TABLE channel_connections ADD COLUMN IF NOT EXISTS ai_api_key TEXT NOT NULL DEFAULT '';
    ALTER TABLE channel_connections ADD COLUMN IF NOT EXISTS ai_base_url TEXT NOT NULL DEFAULT '';
    ALTER TABLE channel_connections ADD COLUMN IF NOT EXISTS ai_model VARCHAR(80) NOT NULL DEFAULT 'gemini-3.5-flash-lite';
    ALTER TABLE channel_connections ADD COLUMN IF NOT EXISTS ai_embedding_model VARCHAR(80) NOT NULL DEFAULT 'gemini-embedding-001';
    ALTER TABLE channel_connections ADD COLUMN IF NOT EXISTS ai_temperature NUMERIC(3, 2) NOT NULL DEFAULT 0.40;
    ALTER TABLE channel_connections ADD COLUMN IF NOT EXISTS ai_max_tokens INTEGER NOT NULL DEFAULT 600;
    ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS latest_available_version VARCHAR(40) NOT NULL DEFAULT '1.0.0';
    ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS latest_release_notes TEXT NOT NULL DEFAULT '';
    ALTER TABLE omnichannel_messages ADD COLUMN IF NOT EXISTS delivery_status VARCHAR(20) NOT NULL DEFAULT 'read';
    ALTER TABLE omnichannel_messages ADD COLUMN IF NOT EXISTS reply_to_id INTEGER REFERENCES omnichannel_messages(id) ON DELETE SET NULL;
    ALTER TABLE omnichannel_messages ADD COLUMN IF NOT EXISTS reply_to_sender VARCHAR(120) NOT NULL DEFAULT '';
    ALTER TABLE omnichannel_messages ADD COLUMN IF NOT EXISTS reply_to_body TEXT NOT NULL DEFAULT '';
    ALTER TABLE omnichannel_messages ADD COLUMN IF NOT EXISTS reply_to_media_url TEXT NOT NULL DEFAULT '';
    ALTER TABLE omnichannel_messages ADD COLUMN IF NOT EXISTS reply_to_media_type VARCHAR(20) NOT NULL DEFAULT 'none';
    ALTER TABLE omnichannel_messages ADD COLUMN IF NOT EXISTS is_forwarded BOOLEAN NOT NULL DEFAULT false;
    ALTER TABLE omnichannel_messages ADD COLUMN IF NOT EXISTS is_edited BOOLEAN NOT NULL DEFAULT false;
    ALTER TABLE omnichannel_messages ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN NOT NULL DEFAULT false;
    ALTER TABLE omnichannel_messages ADD COLUMN IF NOT EXISTS is_pinned BOOLEAN NOT NULL DEFAULT false;
    ALTER TABLE omnichannel_messages ADD COLUMN IF NOT EXISTS reactions_json JSONB NOT NULL DEFAULT '[]'::jsonb;
    ALTER TABLE omnichannel_messages ADD COLUMN IF NOT EXISTS system_event_type VARCHAR(40) NOT NULL DEFAULT '';
    ALTER TABLE omnichannel_messages ADD COLUMN IF NOT EXISTS system_event_meta JSONB NOT NULL DEFAULT '{}'::jsonb;

    ALTER TABLE omnichannel_conversations ADD COLUMN IF NOT EXISTS bot_enabled BOOLEAN NOT NULL DEFAULT true;
    ALTER TABLE omnichannel_conversations ADD COLUMN IF NOT EXISTS octuvia_conversation_id VARCHAR(120) NOT NULL DEFAULT '';
    ALTER TABLE omnichannel_conversations ADD COLUMN IF NOT EXISTS bot_paused_by INTEGER REFERENCES users(id) ON DELETE SET NULL;

    -- =========================================================================
    -- MÓDULO CHATBOT BUILDER: Flujos Visuales y Sesiones Activas
    -- =========================================================================
    CREATE TABLE IF NOT EXISTS bot_flows (
      id SERIAL PRIMARY KEY,
      name VARCHAR(160) NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      channel VARCHAR(30) NOT NULL DEFAULT 'all', -- 'all' | 'whatsapp' | 'facebook' | 'instagram' | 'tiktok'
      trigger_type VARCHAR(30) NOT NULL DEFAULT 'keyword', -- 'keyword' | 'first_message' | 'always'
      trigger_keywords JSONB NOT NULL DEFAULT '[]'::jsonb,
      is_active BOOLEAN NOT NULL DEFAULT false,
      nodes_json JSONB NOT NULL DEFAULT '[]'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS bot_sessions (
      id SERIAL PRIMARY KEY,
      conversation_id INTEGER NOT NULL REFERENCES omnichannel_conversations(id) ON DELETE CASCADE,
      flow_id INTEGER NOT NULL REFERENCES bot_flows(id) ON DELETE CASCADE,
      current_node_id VARCHAR(80) NOT NULL DEFAULT '',
      state VARCHAR(30) NOT NULL DEFAULT 'active', -- 'active' | 'waiting_input' | 'paused_by_agent' | 'completed'
      variables_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      paused_until TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(conversation_id, flow_id)
    );

    CREATE TABLE IF NOT EXISTS bot_scheduled_followups (
      id SERIAL PRIMARY KEY,
      conversation_id INTEGER NOT NULL REFERENCES omnichannel_conversations(id) ON DELETE CASCADE,
      flow_id INTEGER NOT NULL REFERENCES bot_flows(id) ON DELETE CASCADE,
      node_id VARCHAR(80) NOT NULL,
      next_node_id VARCHAR(80) NOT NULL DEFAULT '',
      variables_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      followup_text TEXT NOT NULL DEFAULT '',
      cancel_on_reply BOOLEAN NOT NULL DEFAULT true,
      run_at TIMESTAMPTZ NOT NULL,
      status VARCHAR(20) NOT NULL DEFAULT 'pending', -- 'pending' | 'executed' | 'cancelled' | 'failed'
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      executed_at TIMESTAMPTZ
    );

    -- =========================================================================
    -- MÓDULO CRM: Contactos 360°, Etapas Pipeline y Oportunidades (Kanban)
    -- =========================================================================
    CREATE TABLE IF NOT EXISTS crm_contacts (
      id SERIAL PRIMARY KEY,
      full_name VARCHAR(160) NOT NULL,
      company VARCHAR(160) NOT NULL DEFAULT '',
      contact_type VARCHAR(30) NOT NULL DEFAULT 'individual', -- 'individual' | 'company'
      phone VARCHAR(60) NOT NULL DEFAULT '',
      email VARCHAR(160) NOT NULL DEFAULT '',
      tax_id VARCHAR(40) NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      job_position VARCHAR(120) NOT NULL DEFAULT '',
      website VARCHAR(180) NOT NULL DEFAULT '',
      language VARCHAR(40) NOT NULL DEFAULT 'Español',
      country VARCHAR(80) NOT NULL DEFAULT 'Perú',
      avatar_url TEXT NOT NULL DEFAULT '',
      tags_json JSONB NOT NULL DEFAULT '[]'::jsonb,
      custom_fields_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      internal_note TEXT NOT NULL DEFAULT '',
      conversation_id INTEGER REFERENCES omnichannel_conversations(id) ON DELETE SET NULL,
      is_archived BOOLEAN NOT NULL DEFAULT false,
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS crm_pipeline_stages (
      id SERIAL PRIMARY KEY,
      name VARCHAR(100) NOT NULL,
      slug VARCHAR(60) NOT NULL UNIQUE,
      color VARCHAR(20) NOT NULL DEFAULT '#6366f1',
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS crm_deals (
      id SERIAL PRIMARY KEY,
      title VARCHAR(180) NOT NULL,
      contact_id INTEGER REFERENCES crm_contacts(id) ON DELETE SET NULL,
      conversation_id INTEGER REFERENCES omnichannel_conversations(id) ON DELETE SET NULL,
      stage_id INTEGER NOT NULL REFERENCES crm_pipeline_stages(id) ON DELETE RESTRICT,
      amount NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
      close_date VARCHAR(30) NOT NULL DEFAULT '',
      assigned_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      notes TEXT NOT NULL DEFAULT '',
      status VARCHAR(30) NOT NULL DEFAULT 'open', -- 'open' | 'won' | 'lost'
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    -- =========================================================================
    -- MÓDULO HELPDESK: Tickets con SLA, Prioridades y Estados
    -- =========================================================================
    CREATE TABLE IF NOT EXISTS crm_tickets (
      id SERIAL PRIMARY KEY,
      ticket_code VARCHAR(30) NOT NULL UNIQUE,
      subject VARCHAR(200) NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      category VARCHAR(80) NOT NULL DEFAULT 'Soporte',
      sub_category VARCHAR(80) NOT NULL DEFAULT '',
      ticket_type VARCHAR(60) NOT NULL DEFAULT 'Consulta',
      priority VARCHAR(20) NOT NULL DEFAULT 'medium', -- 'low' | 'medium' | 'high' | 'critical'
      status VARCHAR(30) NOT NULL DEFAULT 'open', -- 'open' | 'in_progress' | 'resolved' | 'closed' | 'rejected' | 'on_hold'
      source_channel VARCHAR(30) NOT NULL DEFAULT 'whatsapp',
      conversation_id INTEGER REFERENCES omnichannel_conversations(id) ON DELETE SET NULL,
      contact_id INTEGER REFERENCES crm_contacts(id) ON DELETE SET NULL,
      assigned_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_by_name VARCHAR(120) NOT NULL DEFAULT 'Sistema',
      sla_due_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    -- =========================================================================
    -- MÓDULO ENCUESTAS: CSAT / NPS / CES Automáticas
    -- =========================================================================
    CREATE TABLE IF NOT EXISTS crm_surveys (
      id SERIAL PRIMARY KEY,
      title VARCHAR(160) NOT NULL,
      type VARCHAR(20) NOT NULL DEFAULT 'csat', -- 'nps' | 'csat' | 'ces'
      question_text TEXT NOT NULL DEFAULT 'Del 1 al 10, ¿qué tan satisfecho estás con la atención recibida?',
      is_active BOOLEAN NOT NULL DEFAULT true,
      trigger_on_close BOOLEAN NOT NULL DEFAULT false,
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS crm_survey_responses (
      id SERIAL PRIMARY KEY,
      survey_id INTEGER NOT NULL REFERENCES crm_surveys(id) ON DELETE CASCADE,
      conversation_id INTEGER REFERENCES omnichannel_conversations(id) ON DELETE SET NULL,
      contact_id INTEGER REFERENCES crm_contacts(id) ON DELETE SET NULL,
      score INTEGER,
      comment TEXT NOT NULL DEFAULT '',
      status VARCHAR(20) NOT NULL DEFAULT 'answered', -- 'sent' | 'answered' | 'skipped'
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    -- =========================================================================
    -- MÓDULO IA CONVERSACIONAL Y BASE DE CONOCIMIENTOS (RAG Híbrido)
    -- =========================================================================
    CREATE TABLE IF NOT EXISTS ai_knowledge_bases (
      id SERIAL PRIMARY KEY,
      name VARCHAR(160) NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      is_active BOOLEAN NOT NULL DEFAULT true,
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS ai_knowledge_documents (
      id SERIAL PRIMARY KEY,
      kb_id INTEGER NOT NULL REFERENCES ai_knowledge_bases(id) ON DELETE CASCADE,
      title VARCHAR(200) NOT NULL,
      source_type VARCHAR(30) NOT NULL DEFAULT 'text', -- 'text' | 'faq' | 'file' | 'url'
      source_url TEXT NOT NULL DEFAULT '',
      raw_content TEXT NOT NULL DEFAULT '',
      metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      status VARCHAR(20) NOT NULL DEFAULT 'ready', -- 'ready' | 'processing' | 'error'
      chunk_count INTEGER NOT NULL DEFAULT 0,
      char_count INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS ai_knowledge_chunks (
      id SERIAL PRIMARY KEY,
      document_id INTEGER NOT NULL REFERENCES ai_knowledge_documents(id) ON DELETE CASCADE,
      kb_id INTEGER NOT NULL REFERENCES ai_knowledge_bases(id) ON DELETE CASCADE,
      chunk_index INTEGER NOT NULL DEFAULT 0,
      content TEXT NOT NULL,
      keywords_text TEXT NOT NULL DEFAULT '',
      embedding_json JSONB NOT NULL DEFAULT '[]'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS ai_bot_agents (
      id SERIAL PRIMARY KEY,
      name VARCHAR(160) NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      is_active BOOLEAN NOT NULL DEFAULT false,
      channel VARCHAR(30) NOT NULL DEFAULT 'all', -- 'all' | 'whatsapp' | 'facebook' | 'instagram' | 'tiktok'
      system_prompt TEXT NOT NULL DEFAULT '',
      tone VARCHAR(30) NOT NULL DEFAULT 'profesional', -- 'profesional' | 'amigable' | 'comercial' | 'soporte'
      kb_ids_json JSONB NOT NULL DEFAULT '[]'::jsonb,
      history_window INTEGER NOT NULL DEFAULT 12,
      fallback_message TEXT NOT NULL DEFAULT 'Gracias por tu consulta. No encontré esa información exacta en mi base de conocimientos, pero puedo conectarte con un asesor ahora mismo.',
      handoff_keywords_json JSONB NOT NULL DEFAULT '["asesor","humano","agente","persona","llamar","reclamo"]'::jsonb,
      auto_handoff_enabled BOOLEAN NOT NULL DEFAULT true,
      auto_ticket_enabled BOOLEAN NOT NULL DEFAULT false,
      do_rules_json JSONB NOT NULL DEFAULT '[]'::jsonb,
      dont_rules_json JSONB NOT NULL DEFAULT '[]'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    ALTER TABLE ai_bot_agents ADD COLUMN IF NOT EXISTS do_rules_json JSONB NOT NULL DEFAULT '[]'::jsonb;
    ALTER TABLE ai_bot_agents ADD COLUMN IF NOT EXISTS dont_rules_json JSONB NOT NULL DEFAULT '[]'::jsonb;

    -- Índices críticos para rendimiento y deduplicación atómica
    CREATE INDEX IF NOT EXISTS idx_ai_kb_docs_kb_id ON ai_knowledge_documents(kb_id);
    CREATE INDEX IF NOT EXISTS idx_ai_kb_chunks_kb_id ON ai_knowledge_chunks(kb_id, document_id);
    CREATE INDEX IF NOT EXISTS idx_omnichannel_messages_conv_id
      ON omnichannel_messages(conversation_id, id);
    CREATE INDEX IF NOT EXISTS idx_omnichannel_conversations_updated
      ON omnichannel_conversations(updated_at DESC, id ASC);
    CREATE INDEX IF NOT EXISTS idx_omnichannel_conversations_channel_handle
      ON omnichannel_conversations(channel, contact_handle);
    CREATE INDEX IF NOT EXISTS idx_conversation_notes_conv_id
      ON conversation_notes(conversation_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_crm_deals_stage_id ON crm_deals(stage_id);
    CREATE INDEX IF NOT EXISTS idx_crm_tickets_conv_id ON crm_tickets(conversation_id);
    CREATE INDEX IF NOT EXISTS idx_crm_tickets_status ON crm_tickets(status);
    CREATE INDEX IF NOT EXISTS idx_bot_sessions_conv_id ON bot_sessions(conversation_id);
    CREATE INDEX IF NOT EXISTS idx_survey_responses_survey_id ON crm_survey_responses(survey_id);
  `);

  // Limpiar posibles wa_message_id duplicados previos antes de crear el índice único parcial
  await db.exec(`
    DELETE FROM omnichannel_messages m
    USING omnichannel_messages dup
    WHERE m.wa_message_id <> ''
      AND m.wa_message_id = dup.wa_message_id
      AND m.id > dup.id;

    CREATE UNIQUE INDEX IF NOT EXISTS idx_omnichannel_messages_wa_id_unique
      ON omnichannel_messages(wa_message_id)
      WHERE wa_message_id <> '';
  `);

  // Ensure singleton row in system_settings
  const settingsCheck = await db.query('SELECT id FROM system_settings WHERE id = 1');
  if (settingsCheck.rowCount === 0) {
    await db.query(
      `INSERT INTO system_settings (id, favicon_url, pwa_logo_url) VALUES (1, $1, $2)`,
      [DEFAULT_SVG_ICON, DEFAULT_SVG_ICON]
    );
  }

  // Ensure singleton row in channel_connections
  const connCheck = await db.query('SELECT id FROM channel_connections WHERE id = 1');
  if (connCheck.rowCount === 0) {
    await db.query(`INSERT INTO channel_connections (id) VALUES (1)`);
  }

  // Desactivar y limpiar perfiles ficticios demo de redes no conectadas
  await db.query(`
    UPDATE channel_connections
    SET ig_connected = false,
        ig_username = '',
        ig_account_id = '',
        ig_access_token = ''
    WHERE ig_username = '@nexuscrm.oficial' OR ig_access_token = 'IGQVJTokenDirectMessagesSync2026';

    UPDATE channel_connections
    SET tt_connected = false,
        tt_account_handle = '',
        tt_client_key = '',
        tt_access_token = ''
    WHERE tt_account_handle = '@nexuscrm.latam' OR tt_access_token = 'act.TikTokBusinessMessagingToken2026';
  `).catch(() => {});

  // Asegurar credenciales y estado activo para el administrador maestro
  const adminHash = await bcrypt.hash('Admin123!', 10);
  await db.query(`UPDATE users SET password_hash = $1, status = 'active' WHERE id = 1 OR email = 'admin@nexuscrm.pe'`, [adminHash]).catch(() => {});

  // Catálogo oficial de módulos activos del sistema
  const activeModuleKeys = ['mensajes', 'chatbot', 'crm', 'tickets', 'encuestas', 'configuracion'];
  await db.query(
    `DELETE FROM role_permissions WHERE module_key NOT IN ('mensajes', 'chatbot', 'crm', 'tickets', 'encuestas', 'configuracion')`
  );
  await db.query(
    `DELETE FROM modules_catalog WHERE module_key NOT IN ('mensajes', 'chatbot', 'crm', 'tickets', 'encuestas', 'configuracion')`
  );

  const coreModules = [
    {
      key: 'mensajes',
      name: 'Bandeja de Mensajes',
      description: 'Bandeja omnicanal unificada para WhatsApp (QR y Cloud API), Facebook, Instagram y TikTok',
      category: 'Omnicanal',
      order: 1,
    },
    {
      key: 'chatbot',
      name: 'Chatbot Builder',
      description: 'Constructor visual de flujos automatizados de chatbot omnicanal y reglas Bot/Humano',
      category: 'Automatización',
      order: 2,
    },
    {
      key: 'crm',
      name: 'CRM y Pipeline',
      description: 'Tablero Kanban de oportunidades, leads y ficha 360 de contactos',
      category: 'Comercial',
      order: 3,
    },
    {
      key: 'tickets',
      name: 'Helpdesk y Tickets',
      description: 'Gestión de tickets con SLA, prioridades, asignación y tarjetas embebidas en chat',
      category: 'Soporte',
      order: 4,
    },
    {
      key: 'encuestas',
      name: 'Encuestas CSAT/NPS',
      description: 'Medición automática de satisfacción (CSAT, NPS y CES) al cierre de conversaciones',
      category: 'Analítica',
      order: 5,
    },
    {
      key: 'configuracion',
      name: 'Configuración',
      description: 'Configuración global de empresa, personalización de estilos/PWA, roles, usuarios y conexiones',
      category: 'Sistema',
      order: 6,
    },
  ];

  for (const m of coreModules) {
    await db.query(
      `INSERT INTO modules_catalog (module_key, name, description, category, sort_order)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (module_key) DO UPDATE SET
         name = EXCLUDED.name,
         description = EXCLUDED.description,
         category = EXCLUDED.category,
         sort_order = EXCLUDED.sort_order`,
      [m.key, m.name, m.description, m.category, m.order]
    );
  }

  // Seed default roles and micro-permissions if empty
  const rolesCheck = await db.query('SELECT COUNT(*) as count FROM roles');
  if (Number(rolesCheck.rows[0]?.count ?? 0) === 0) {
    const superAdminRes = await db.query<{ id: number }>(
      `INSERT INTO roles (name, slug, description, badge_color, is_system)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [
        'Super Administrador',
        'super-admin',
        'Control total de Bandeja Omnicanal, Conexiones QR/API, Personalización y Usuarios',
        '#4f46e5',
        true,
      ]
    );
    const editorConfigRes = await db.query<{ id: number }>(
      `INSERT INTO roles (name, slug, description, badge_color, is_system)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [
        'Supervisor Omnicanal',
        'supervisor-omnicanal',
        'Gestión completa de Bandeja de Mensajes, envíos masivos y configuración de canales',
        '#0ea5e9',
        false,
      ]
    );
    const operadorRes = await db.query<{ id: number }>(
      `INSERT INTO roles (name, slug, description, badge_color, is_system)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [
        'Agente de Atención',
        'agente-atencion',
        'Atención en vivo de mensajes de WhatsApp, Facebook, Instagram y TikTok',
        '#10b981',
        false,
      ]
    );
    const auditorRes = await db.query<{ id: number }>(
      `INSERT INTO roles (name, slug, description, badge_color, is_system)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [
        'Auditor / Solo Lectura',
        'auditor-lectura',
        'Visualización supervisada de conversaciones y configuración sin permisos de edición',
        '#f59e0b',
        false,
      ]
    );

    const rIds = [
      superAdminRes.rows[0].id,
      editorConfigRes.rows[0].id,
      operadorRes.rows[0].id,
      auditorRes.rows[0].id,
    ];

    for (const modKey of activeModuleKeys) {
      await db.query(
        `INSERT INTO role_permissions (role_id, module_key, can_view, can_create, can_edit, can_delete)
         VALUES
         ($1, $5, TRUE, TRUE, TRUE, TRUE),
         ($2, $5, TRUE, TRUE, TRUE, FALSE),
         ($3, $5, TRUE, TRUE, $6, FALSE),
         ($4, $5, TRUE, FALSE, FALSE, FALSE)
         ON CONFLICT (role_id, module_key) DO NOTHING`,
        [rIds[0], rIds[1], rIds[2], rIds[3], modKey, modKey !== 'configuracion']
      );
    }
  } else {
    const existingRoles = await db.query<{ id: number; is_system: boolean; slug: string }>('SELECT id, is_system, slug FROM roles');
    for (const r of existingRoles.rows) {
      const isSuper = r.is_system || r.slug === 'super-admin';
      const isAuditor = r.slug.includes('auditor');
      for (const modKey of activeModuleKeys) {
        await db.query(
          `INSERT INTO role_permissions (role_id, module_key, can_view, can_create, can_edit, can_delete)
           VALUES ($1, $2, TRUE, $3, $4, $5)
           ON CONFLICT (role_id, module_key) DO NOTHING`,
          [r.id, modKey, !isAuditor, !isAuditor, isSuper]
        );
      }
    }
  }

  // Seed default users if empty
  const usersCheck = await db.query('SELECT COUNT(*) as count FROM users');
  if (Number(usersCheck.rows[0]?.count ?? 0) === 0) {
    const rolesList = await db.query<{ id: number }>('SELECT id FROM roles ORDER BY id ASC');
    const r1 = rolesList.rows[0]?.id || 1;
    const r2 = rolesList.rows[1]?.id || r1;
    const r3 = rolesList.rows[2]?.id || r1;
    const r4 = rolesList.rows[3]?.id || r1;

    const passwordHash = await bcrypt.hash('Admin123!', 10);

    const avatar1 = `data:image/svg+xml;utf8,` + encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" rx="60" fill="#4f46e5"/><text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" fill="#fff" font-family="sans-serif" font-size="44" font-weight="700">CA</text></svg>`
    );
    const avatar2 = `data:image/svg+xml;utf8,` + encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" rx="60" fill="#0ea5e9"/><text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" fill="#fff" font-family="sans-serif" font-size="44" font-weight="700">VM</text></svg>`
    );
    const avatar3 = `data:image/svg+xml;utf8,` + encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" rx="60" fill="#10b981"/><text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" fill="#fff" font-family="sans-serif" font-size="44" font-weight="700">DR</text></svg>`
    );
    const avatar4 = `data:image/svg+xml;utf8,` + encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" rx="60" fill="#f59e0b"/><text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" fill="#fff" font-family="sans-serif" font-size="44" font-weight="700">LP</text></svg>`
    );

    await db.query(
      `INSERT INTO users (full_name, email, password_hash, phone, job_title, department, role_id, avatar_url, status, monthly_quota)
       VALUES
       ($1, $2, $3, $4, $5, $6, $7, $8, 'active', 45000.00),
       ($9, $10, $3, $11, $12, $13, $14, $15, 'active', 32000.00),
       ($16, $17, $3, $18, $19, $20, $21, $22, 'active', 18500.00),
       ($23, $24, $3, $25, $26, $27, $28, $29, 'inactive', 12000.00)`,
      [
        'César Administrador', 'admin@nexuscrm.pe', passwordHash, '+51 999 888 777', 'CEO & Founder', 'Dirección General', r1, avatar1,
        'Valeria Mendoza', 'valeria@nexuscrm.pe', '+51 987 111 222', 'Head of Omnichannel', 'Operaciones SaaS', r2, avatar2,
        'Diego Ramírez', 'diego@nexuscrm.pe', '+51 965 444 333', 'Especialista de Atención', 'Soporte & Ventas', r3, avatar3,
        'Lucía Paredes', 'lucia@nexuscrm.pe', '+51 944 555 666', 'Auditora Interna', 'Compliance', r4, avatar4
      ]
    );
  }

  // Eliminar los 5 chats de ejemplo para mostrar únicamente conversaciones reales
  await db.query(
    `DELETE FROM omnichannel_conversations
     WHERE contact_name IN (
       'Roberto Salazar • Grupo Gloria',
       'Camila Montes • Studio Moda',
       'Importaciones Andinas S.A.C.',
       'Sebastián Ríos • TechCreator',
       'Mariana Torres • Alicorp'
     )`
  );

  // Sembrar etiquetas modernas iniciales si crm_tags está vacío
  const tagsCheck = await db.query('SELECT COUNT(*) as count FROM crm_tags');
  if (Number(tagsCheck.rows[0]?.count ?? 0) === 0) {
    await db.query(
      `INSERT INTO crm_tags (name, color, scope) VALUES
       ('Cliente VIP', '#10b981', 'both'),
       ('Cotización', '#3b82f6', 'chat'),
       ('Seguimiento', '#f59e0b', 'chat'),
       ('Pendiente Pago', '#ef4444', 'chat'),
       ('Soporte Técnico', '#8b5cf6', 'both'),
       ('Ventas Senior', '#0ea5e9', 'user')`
    );
  }

  // Sembrar respuestas rápidas con "/" (Slash Commands) si quick_replies está vacío
  const qrCheck = await db.query('SELECT COUNT(*) as count FROM quick_replies');
  if (Number(qrCheck.rows[0]?.count ?? 0) === 0) {
    const sampleImageSvg =
      'data:image/svg+xml;utf8,' +
      encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="320" viewBox="0 0 600 320"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#0f172a"/><stop offset="100%" stop-color="#10b981"/></linearGradient></defs><rect width="600" height="320" rx="24" fill="url(#g)"/><text x="50%" y="44%" text-anchor="middle" fill="#ffffff" font-family="sans-serif" font-size="28" font-weight="700">Catálogo Corporativo 2026</text><text x="50%" y="60%" text-anchor="middle" fill="#cbd5e1" font-family="sans-serif" font-size="16">Soluciones Digitales • Atención Inmediata</text></svg>`
      );

    await db.query(
      `INSERT INTO quick_replies (shortcut, title, body, media_type, media_url, media_filename, media_mimetype)
       VALUES
       ('bienvenida', 'Saludo de Bienvenida', '¡Hola! Gracias por comunicarte con nosotros. Mi nombre es asesor comercial, ¿en qué podemos ayudarte hoy?', 'none', '', '', ''),
       ('precios', 'Lista de Planes y Tarifas', 'Te comparto nuestros planes actualizados:\n• Plan Emprendedor: S/ 149/mes\n• Plan Corporativo: S/ 299/mes\n• Plan Enterprise: A medida\n¿Deseas que te agendemos una demostración?', 'none', '', '', ''),
       ('catalogo', 'Enviar Imagen promocional + Catálogo', 'Aquí tienes nuestra tarjeta de presentación y resumen de servicios disponibles para entrega inmediata.', 'image', $1, 'Catalogo-Servicios.svg', 'image/svg+xml'),
       ('pagos', 'Cuentas Bancarias y Facturación', 'Puedes realizar el abono a nuestras cuentas corrientes corporativas (BCP / BBVA / Interbank). Una vez realizado, envíanos el comprobante por este medio para emitir tu factura electrónica.', 'none', '', '', '')`,
      [sampleImageSvg]
    );
  }

  // Sembrar etapas por defecto del Pipeline CRM Kanban si está vacío
  const stagesCheck = await db.query('SELECT COUNT(*) as count FROM crm_pipeline_stages');
  if (Number(stagesCheck.rows[0]?.count ?? 0) === 0) {
    await db.query(
      `INSERT INTO crm_pipeline_stages (name, slug, color, sort_order) VALUES
       ('Nuevo', 'new', '#64748b', 1),
       ('En Conversación', 'in_discussion', '#f59e0b', 2),
       ('Calificado', 'qualified', '#8b5cf6', 3),
       ('Propuesta Enviada', 'proposal_sent', '#10b981', 4),
       ('Ganado', 'won', '#0ea5e9', 5)`
    );
  }

  // Sembrar flujo plantilla inicial de Chatbot Builder (inactivo por defecto para no interrumpir chats reales)
  const botsCheck = await db.query('SELECT COUNT(*) as count FROM bot_flows');
  if (Number(botsCheck.rows[0]?.count ?? 0) === 0) {
    const defaultNodes = [
      {
        id: 'node_1',
        type: 'bot_says',
        label: 'Bienvenida Inicial',
        text: 'Hola, bienvenido a nuestro canal de atención. ¿En qué podemos ayudarte hoy?\n\n1. Cotizaciones y Ventas\n2. Soporte Técnico\n3. Hablar con un asesor',
      },
      {
        id: 'node_2',
        type: 'customer_says',
        label: 'Respuesta del Cliente',
        variable: 'motivo_consulta',
        placeholder: 'Espera respuesta del cliente...',
      },
      {
        id: 'node_3',
        type: 'decision_box',
        label: 'Clasificar Intención',
        variable: 'motivo_consulta',
        condition: 'contains',
        value: 'soporte',
        true_action: 'create_ticket',
        false_action: 'move_pipeline',
      },
      {
        id: 'node_4',
        type: 'create_ticket',
        label: 'Crear Ticket de Soporte',
        ticket_category: 'Soporte',
        ticket_priority: 'medium',
        ticket_subject: 'Consulta automática desde Bot',
      },
      {
        id: 'node_5',
        type: 'assign_agent',
        label: 'Derivar a Asesor',
        text: 'Hemos registrado tu solicitud y te estamos conectando con un especialista. En breve te responderemos.',
        pause_bot: true,
      },
    ];
    await db.query(
      `INSERT INTO bot_flows (name, description, channel, trigger_type, trigger_keywords, is_active, nodes_json)
       VALUES ($1, $2, 'all', 'keyword', $3::jsonb, false, $4::jsonb)`,
      [
        'Flujo de Bienvenida y Soporte',
        'Saluda al cliente, captura su consulta, crea ticket automático si solicita soporte y deriva a un asesor humano.',
        JSON.stringify(['hola', 'info', 'soporte', 'ayuda', 'precio']),
        JSON.stringify(defaultNodes),
      ]
    );
  }

  // Sembrar encuestas CSAT/NPS/CES por defecto
  const surveysCheck = await db.query('SELECT COUNT(*) as count FROM crm_surveys');
  if (Number(surveysCheck.rows[0]?.count ?? 0) === 0) {
    await db.query(
      `INSERT INTO crm_surveys (title, type, question_text, is_active, trigger_on_close) VALUES
       ('Satisfacción de Atención (CSAT)', 'csat', 'Del 1 al 10, ¿qué tan satisfecho estás con la atención recibida hoy?', true, false),
       ('Recomendación de Marca (NPS)', 'nps', 'Del 0 al 10, ¿qué tan probable es que nos recomiendes a un colega?', true, false),
       ('Facilidad de Resolución (CES)', 'ces', 'Del 1 al 10, ¿qué tan fácil fue resolver tu solicitud con nosotros?', true, false)`
    );
  }

  // Sembrar Base de Conocimientos y Agente IA inicial (inactivo por defecto)
  const kbCheck = await db.query('SELECT COUNT(*) as count FROM ai_knowledge_bases');
  if (Number(kbCheck.rows[0]?.count ?? 0) === 0) {
    const kbIns = await db.query<{ id: number }>(
      `INSERT INTO ai_knowledge_bases (name, description, is_active)
       VALUES ($1, $2, true) RETURNING id`,
      [
        'Base General de la Empresa',
        'Información general de productos, servicios, precios, horarios y preguntas frecuentes.',
      ]
    );
    const defaultKbId = kbIns.rows[0].id;

    const agentCheck = await db.query('SELECT COUNT(*) as count FROM ai_bot_agents');
    if (Number(agentCheck.rows[0]?.count ?? 0) === 0) {
      await db.query(
        `INSERT INTO ai_bot_agents (name, description, is_active, channel, system_prompt, tone, kb_ids_json)
         VALUES ($1, $2, false, 'all', $3, 'profesional', $4::jsonb)`,
        [
          'Asistente Conversacional IA',
          'Atiende dudas de clientes en lenguaje natural usando la Base de Conocimientos y deriva a un asesor cuando es necesario.',
          'Eres el asistente virtual oficial de la empresa. Responde de forma clara, breve y cordial en español usando únicamente la información de la Base de Conocimientos proporcionada. No inventes precios, políticas ni fechas. Si no tienes la respuesta o el cliente pide hablar con una persona, ofrece derivarlo a un asesor humano.',
          JSON.stringify([defaultKbId]),
        ]
      );
    }
  }
}
