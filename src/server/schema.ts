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

    ALTER TABLE channel_connections ALTER COLUMN wa_qr_session_code TYPE TEXT;
    ALTER TABLE omnichannel_conversations ADD COLUMN IF NOT EXISTS tags_json JSONB NOT NULL DEFAULT '[]'::jsonb;
    ALTER TABLE omnichannel_conversations ADD COLUMN IF NOT EXISTS assigned_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS tags_json JSONB NOT NULL DEFAULT '[]'::jsonb;
    ALTER TABLE omnichannel_messages ADD COLUMN IF NOT EXISTS media_type VARCHAR(20) NOT NULL DEFAULT 'none';
    ALTER TABLE omnichannel_messages ADD COLUMN IF NOT EXISTS media_url TEXT NOT NULL DEFAULT '';
    ALTER TABLE omnichannel_messages ADD COLUMN IF NOT EXISTS media_filename VARCHAR(180) NOT NULL DEFAULT '';
    ALTER TABLE omnichannel_messages ADD COLUMN IF NOT EXISTS media_mimetype VARCHAR(100) NOT NULL DEFAULT '';
    ALTER TABLE omnichannel_messages ADD COLUMN IF NOT EXISTS wa_message_id VARCHAR(120) NOT NULL DEFAULT '';
    ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS toast_position_mobile VARCHAR(40) NOT NULL DEFAULT 'top-center';
    ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS toast_position_tablet VARCHAR(40) NOT NULL DEFAULT 'top-right';
    ALTER TABLE omnichannel_messages ADD COLUMN IF NOT EXISTS delivery_status VARCHAR(20) NOT NULL DEFAULT 'read';
    ALTER TABLE omnichannel_messages ADD COLUMN IF NOT EXISTS reply_to_id INTEGER REFERENCES omnichannel_messages(id) ON DELETE SET NULL;
    ALTER TABLE omnichannel_messages ADD COLUMN IF NOT EXISTS reply_to_sender VARCHAR(120) NOT NULL DEFAULT '';
    ALTER TABLE omnichannel_messages ADD COLUMN IF NOT EXISTS reply_to_body TEXT NOT NULL DEFAULT '';
    ALTER TABLE omnichannel_messages ADD COLUMN IF NOT EXISTS reply_to_media_url TEXT NOT NULL DEFAULT '';
    ALTER TABLE omnichannel_messages ADD COLUMN IF NOT EXISTS reply_to_media_type VARCHAR(20) NOT NULL DEFAULT 'none';
    ALTER TABLE omnichannel_messages ADD COLUMN IF NOT EXISTS is_forwarded BOOLEAN NOT NULL DEFAULT false;
    ALTER TABLE omnichannel_messages ADD COLUMN IF NOT EXISTS is_edited BOOLEAN NOT NULL DEFAULT false;
    ALTER TABLE omnichannel_messages ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN NOT NULL DEFAULT false;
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

  // Keep ONLY 'mensajes' (Bandeja Principal) and 'configuracion' in modules_catalog
  await db.query(`DELETE FROM role_permissions WHERE module_key NOT IN ('mensajes', 'configuracion')`);
  await db.query(`DELETE FROM modules_catalog WHERE module_key NOT IN ('mensajes', 'configuracion')`);

  const coreModules = [
    {
      key: 'mensajes',
      name: 'Bandeja de Mensajes',
      description: 'Bandeja omnicanal unificada para WhatsApp (QR y Cloud API), Facebook, Instagram y TikTok',
      category: 'Omnicanal',
      order: 1,
    },
    {
      key: 'configuracion',
      name: 'Configuración',
      description: 'Configuración global de empresa, personalización de estilos/PWA, roles, usuarios y conexiones',
      category: 'Sistema',
      order: 2,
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

    for (const modKey of ['mensajes', 'configuracion']) {
      await db.query(
        `INSERT INTO role_permissions (role_id, module_key, can_view, can_create, can_edit, can_delete)
         VALUES
         ($1, $5, TRUE, TRUE, TRUE, TRUE),
         ($2, $5, TRUE, TRUE, TRUE, FALSE),
         ($3, $5, TRUE, TRUE, $6, FALSE),
         ($4, $5, TRUE, FALSE, FALSE, FALSE)
         ON CONFLICT (role_id, module_key) DO NOTHING`,
        [rIds[0], rIds[1], rIds[2], rIds[3], modKey, modKey === 'mensajes']
      );
    }
  } else {
    const existingRoles = await db.query<{ id: number; is_system: boolean; slug: string }>('SELECT id, is_system, slug FROM roles');
    for (const r of existingRoles.rows) {
      const isSuper = r.is_system || r.slug === 'super-admin';
      const isAuditor = r.slug.includes('auditor');
      for (const modKey of ['mensajes', 'configuracion']) {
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
}
