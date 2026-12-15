export interface SystemSettings {
  id: number;
  commercial_name: string;
  legal_name: string;
  ruc: string;
  phone: string;
  email: string;
  currency: string;

  btn_bg_light: string;
  btn_text_light: string;
  widget_bg_light: string;
  widget_border_light: string;
  widget_accent_light: string;
  page_bg_light: string;

  btn_bg_dark: string;
  btn_text_dark: string;
  widget_bg_dark: string;
  widget_border_dark: string;
  widget_accent_dark: string;
  page_bg_dark: string;

  toast_style: 'glass' | 'minimal' | 'filled' | 'bordered-accent' | 'pill';
  toast_position: 'top-right' | 'top-left' | 'top-center' | 'bottom-right' | 'bottom-left' | 'bottom-center';
  toast_position_mobile?: 'top-right' | 'top-left' | 'top-center' | 'bottom-right' | 'bottom-left' | 'bottom-center';
  toast_position_tablet?: 'top-right' | 'top-left' | 'top-center' | 'bottom-right' | 'bottom-left' | 'bottom-center';

  modal_style: 'modern-clean' | 'glassmorphism' | 'corporate-bordered' | 'elevated-bold';
  modal_position: 'center' | 'top-center' | 'bottom-sheet' | 'top-right' | 'bottom-right';

  font_family: 'space-grotesk-inter' | 'space-grotesk' | 'inter' | 'plus-jakarta';
  font_scale: 'compact' | 'normal' | 'comfortable' | 'large';

  table_model: 'modern-minimal' | 'striped-corporate' | 'bordered-grid' | 'floating-rows';
  table_responsive_cards: boolean;
  table_card_collapse_threshold: number;

  favicon_url: string;
  pwa_logo_url: string;
  chat_theme?: 'material3' | 'ios' | 'whatsapp';
  datepicker_style?: 'm3-expressive' | 'm3-filled' | 'glass-ios' | 'compact-minimal';
  select_style?: 'm3-outlined' | 'm3-filled' | 'glass-ios' | 'compact-minimal';
  number_input_style?: 'm3-stepper' | 'm3-filled' | 'm3-pill' | 'compact-minimal';
  plan_name?: string;
  plan_price_usd?: number;
  plan_status?: 'active' | 'trial' | 'suspended' | string;
  plan_start_date?: string;
  plan_renewal_date?: string;
  storage_quota_gb?: number;
  storage_extra_price_usd?: number;
  storage_upgrade_url?: string;
  updated_at?: string;
}

export interface StorageUsageSummary {
  usedBytes: number;
  originalBytes: number;
  savedBytes: number;
  quotaGb: number;
  quotaBytes: number;
  percentUsed: number;
  fileCount: number;
  provider: 'r2' | 'local';
  bucketName: string;
  extraPriceUsd: number;
  upgradeUrl: string;
  planName: string;
  planPriceUsd: number;
  planStatus: string;
  planStartDate?: string;
  planRenewalDate: string;
  isExpired?: boolean;
  daysUntilExpiry?: number | null;
  byCategory: {
    images: { count: number; bytes: number };
    videos: { count: number; bytes: number };
    audios: { count: number; bytes: number };
    documents: { count: number; bytes: number };
  };
}

export interface StorageFileItem {
  id: number;
  storage_provider: 'r2' | 'local';
  object_key: string;
  public_url: string;
  filename: string;
  mime_type: string;
  folder: string;
  size_bytes: number;
  original_size_bytes: number;
  created_at: string;
}

export interface GodModeOverview {
  diagnostics: {
    dbEngine: string;
    nodeVersion: string;
    platform: string;
    uptimeSec: number;
    rssMb: number;
    heapUsedMb: number;
    totalMemMb: number;
    freeMemMb: number;
    sseClients: number;
    whatsappStatus: string;
    whatsappPhone: string;
    r2Configured: boolean;
    r2Bucket: string;
    counts: {
      users: number;
      conversations: number;
      messages: number;
      quickReplies: number;
      notes: number;
    };
  };
  storage: StorageUsageSummary;
  settings: SystemSettings;
  users: Array<{
    id: number;
    full_name: string;
    email: string;
    status: string;
    avatar_url: string;
    last_login?: string;
    role_name: string;
    role_color: string;
  }>;
  files: StorageFileItem[];
}

export interface ChannelConnections {
  id: number;
  wa_active_mode: 'qr' | 'api';
  wa_qr_status: 'disconnected' | 'awaiting_scan' | 'connected';
  wa_qr_phone: string;
  wa_qr_device: string;
  wa_qr_session_code: string;

  wa_api_status: 'disconnected' | 'connected';
  wa_phone_number_id: string;
  wa_business_account_id: string;
  wa_access_token: string;
  wa_verify_token: string;
  wa_mass_messaging_enabled: boolean;
  wa_chatbot_enabled: boolean;
  wa_chatbot_prompt: string;

  fb_connected: boolean;
  fb_page_name: string;
  fb_page_id: string;
  fb_access_token: string;
  fb_auto_sync: boolean;

  ig_connected: boolean;
  ig_username: string;
  ig_account_id: string;
  ig_access_token: string;
  ig_sync_stories: boolean;

  tt_connected: boolean;
  tt_account_handle: string;
  tt_client_key: string;
  tt_access_token: string;
  tt_sync_leads: boolean;
  octuvia_api_key?: string;
  octuvia_account_id?: string;
  octuvia_webhook_secret?: string;
  octuvia_platform?: string;

  r2_account_id?: string;
  r2_access_key_id?: string;
  r2_secret_access_key?: string;
  r2_bucket_name?: string;
  r2_public_url?: string;

  ai_enabled?: boolean;
  ai_provider?: 'gemini' | 'openai' | 'openai_compatible';
  ai_api_key?: string;
  ai_base_url?: string;
  ai_model?: string;
  ai_embedding_model?: string;
  ai_temperature?: number;
  ai_max_tokens?: number;
}

export interface OmnichannelConversation {
  id: number;
  channel: 'whatsapp' | 'facebook' | 'instagram' | 'tiktok';
  contact_name: string;
  contact_handle: string;
  avatar_color: string;
  avatar_url?: string;
  is_archived?: boolean;
  is_closed?: boolean;
  unread_count: number;
  estimated_value: number;
  tag: string;
  tags_json?: string;
  assigned_user_id?: number | null;
  bot_enabled?: boolean;
  bot_paused_by?: number | null;
  last_message_text: string;
  last_message_time: string;
}

export interface OmnichannelMessage {
  id: number;
  conversation_id: number;
  sender_type: 'contact' | 'agent' | 'chatbot' | 'broadcast';
  sender_name: string;
  body: string;
  delivery_via: 'wa-qr' | 'wa-api' | 'wa-chatbot' | 'wa-broadcast' | 'meta' | 'tiktok';
  time_label: string;
  media_type?: 'none' | 'image' | 'video' | 'audio' | 'document' | 'sticker';
  media_url?: string;
  media_filename?: string;
  media_mimetype?: string;
  delivery_status?: 'sent' | 'delivered' | 'read';
  reply_to_id?: number | null;
  reply_to_sender?: string;
  reply_to_body?: string;
  reply_to_media_url?: string;
  reply_to_media_type?: string;
  is_forwarded?: boolean;
  is_edited?: boolean;
  is_deleted?: boolean;
  is_pinned?: boolean;
  reactions_json?: string | Array<{ emoji: string; user_id?: number; user_name?: string }>;
  system_event_type?: string;
  system_event_meta?: Record<string, any> | string;
}

export interface QuickReplyItem {
  id: number;
  shortcut: string;
  title: string;
  body: string;
  media_type: 'none' | 'image' | 'video' | 'audio' | 'document' | 'sticker';
  media_url: string;
  media_filename: string;
  media_mimetype: string;
  created_at?: string;
}

export interface CrmTagItem {
  id: number;
  name: string;
  color: string;
  scope: 'chat' | 'user' | 'both';
  created_at?: string;
}

export interface ConversationNoteItem {
  id: number;
  conversation_id: number;
  author_name: string;
  content: string;
  color: string;
  created_at: string;
  updated_at?: string;
}

export interface ModulePermission {
  module_key: string;
  module_name: string;
  category: string;
  can_view: boolean;
  can_create: boolean;
  can_edit: boolean;
  can_delete: boolean;
}

export interface RoleItem {
  id: number;
  name: string;
  slug: string;
  description: string;
  badge_color: string;
  is_system: boolean;
  user_count?: number;
  permissions: ModulePermission[];
}

export interface UserItem {
  id: number;
  full_name: string;
  email: string;
  phone: string;
  job_title: string;
  department: string;
  role_id: number;
  role_name?: string;
  role_color?: string;
  avatar_url: string;
  status: 'active' | 'inactive';
  monthly_quota: number;
  tags_json?: string;
  last_login?: string;
  created_at?: string;
  role?: RoleItem;
}

export interface ModuleCatalogItem {
  module_key: string;
  name: string;
  description: string;
  category: string;
  sort_order: number;
}

export interface GlobalTableColumn<T> {
  key: string;
  label: string;
  render: (row: T) => string;
  isActions?: boolean;
}

export type BotNodeType =
  | 'bot_says'
  | 'customer_says'
  | 'interactive_buttons'
  | 'interactive_list'
  | 'cta_url_button'
  | 'send_media'
  | 'octuvia_template'
  | 'octuvia_flow'
  | 'send_location'
  | 'octuvia_webhook'
  | 'menu_options'
  | 'decision_box'
  | 'wait_followup'
  | 'create_ticket'
  | 'assign_agent'
  | 'add_tag'
  | 'move_pipeline'
  | 'custom_field'
  | 'ai_agent'
  | 'end_connection';

export interface BotButtonOption {
  id: string;
  title: string;
  description?: string;
  next_node_id?: string;
  next_node_ids?: string[];
}

export interface BotNodeItem {
  id: string;
  type: BotNodeType;
  label: string;
  pos_x?: number;
  pos_y?: number;
  is_entry?: boolean;
  text?: string;
  header_text?: string;
  footer_text?: string;
  variable?: string;
  placeholder?: string;
  options?: string[];
  option_targets?: Record<string, string>;
  buttons?: BotButtonOption[];
  list_button_label?: string;
  cta_label?: string;
  cta_url?: string;
  media_type?: 'image' | 'video' | 'audio' | 'document';
  media_url?: string;
  media_filename?: string;
  template_name?: string;
  template_lang?: string;
  template_params?: string[];
  flow_id?: string;
  flow_cta?: string;
  flow_screen?: string;
  location_name?: string;
  location_address?: string;
  location_lat?: string;
  location_lng?: string;
  webhook_url?: string;
  webhook_method?: 'POST' | 'GET';
  condition?: 'contains' | 'equals' | 'starts_with' | 'not_empty';
  value?: string;
  true_action?: string;
  false_action?: string;
  true_node_id?: string;
  false_node_id?: string;
  next_node_id?: string;
  next_node_ids?: string[];
  delay_amount?: number;
  delay_unit?: 'minutes' | 'hours' | 'days';
  cancel_on_reply?: boolean;
  reply_delay_sec?: number;
  crm_field?: 'none' | 'full_name' | 'email' | 'company' | 'phone' | 'tax_id' | 'job_position' | 'address' | 'website' | 'custom';
  ticket_category?: string;
  ticket_priority?: 'low' | 'medium' | 'high' | 'critical';
  ticket_subject?: string;
  assigned_user_id?: number | null;
  pause_bot?: boolean;
  tag_name?: string;
  stage_slug?: string;
  deal_amount?: number;
  field_name?: string;
  trigger_survey?: boolean;
  ai_agent_id?: number | null;
  ai_instructions?: string;
  ai_kb_ids?: number[];
  ai_keep_conversing?: boolean;
}

export interface AiKnowledgeBaseItem {
  id: number;
  name: string;
  description: string;
  is_active: boolean;
  doc_count?: number;
  chunk_count?: number;
  embedded_count?: number;
  created_at?: string;
  updated_at?: string;
}

export interface AiKnowledgeDocumentItem {
  id: number;
  kb_id: number;
  title: string;
  source_type: 'text' | 'faq' | 'file' | 'url';
  source_url: string;
  raw_content: string;
  metadata_json?: Record<string, any> | string;
  status: 'ready' | 'processing' | 'error';
  chunk_count: number;
  char_count: number;
  created_at?: string;
  updated_at?: string;
}

export interface AiBotAgentItem {
  id: number;
  name: string;
  description: string;
  is_active: boolean;
  channel: 'all' | 'whatsapp' | 'facebook' | 'instagram' | 'tiktok';
  system_prompt: string;
  tone: 'profesional' | 'amigable' | 'comercial' | 'soporte';
  kb_ids_json: number[] | string;
  history_window: number;
  fallback_message: string;
  handoff_keywords_json: string[] | string;
  auto_handoff_enabled: boolean;
  auto_ticket_enabled: boolean;
  do_rules_json?: string[] | string;
  dont_rules_json?: string[] | string;
  created_at?: string;
  updated_at?: string;
}

export interface BotFlowItem {
  id: number;
  name: string;
  description: string;
  channel: 'all' | 'whatsapp' | 'facebook' | 'instagram' | 'tiktok';
  trigger_type: 'keyword' | 'first_message' | 'always';
  trigger_keywords: string[] | string;
  is_active: boolean;
  nodes_json: BotNodeItem[] | string;
  updated_at?: string;
  created_at?: string;
}

export interface CrmStageItem {
  id: number;
  name: string;
  slug: string;
  color: string;
  sort_order: number;
}

export interface CrmDealItem {
  id: number;
  title: string;
  contact_id?: number | null;
  conversation_id?: number | null;
  stage_id: number;
  amount: number | string;
  close_date: string;
  assigned_user_id?: number | null;
  notes: string;
  status: 'open' | 'won' | 'lost';
  contact_name?: string;
  contact_company?: string;
  contact_avatar?: string;
  assigned_name?: string;
  assigned_avatar?: string;
  stage_name?: string;
  stage_color?: string;
}

export interface CrmContactItem {
  id: number;
  full_name: string;
  company: string;
  contact_type: 'individual' | 'company';
  phone: string;
  email: string;
  tax_id: string;
  address: string;
  job_position: string;
  website: string;
  language: string;
  country: string;
  avatar_url: string;
  tags_json?: string | string[];
  custom_fields_json?: string | Record<string, any>;
  internal_note: string;
  conversation_id?: number | null;
  is_archived?: boolean;
  created_at?: string;
}

export interface CrmTicketItem {
  id: number;
  ticket_code: string;
  subject: string;
  description: string;
  category: string;
  sub_category: string;
  ticket_type: string;
  priority: 'low' | 'medium' | 'high' | 'critical';
  status: 'open' | 'in_progress' | 'resolved' | 'closed' | 'rejected' | 'on_hold';
  source_channel: string;
  conversation_id?: number | null;
  contact_id?: number | null;
  assigned_user_id?: number | null;
  created_by_name: string;
  sla_due_at?: string;
  assigned_name?: string;
  assigned_avatar?: string;
  contact_name?: string;
  contact_email?: string;
  contact_company?: string;
  conv_contact_name?: string;
  conv_handle?: string;
  created_at: string;
  updated_at?: string;
}

export interface CrmSurveyItem {
  id: number;
  title: string;
  type: 'nps' | 'csat' | 'ces';
  question_text: string;
  is_active: boolean;
  trigger_on_close: boolean;
  created_at?: string;
}

export interface SurveyMetricBreakdown {
  count: number;
  avg: number;
  npsPct: number;
  promotersPct: number;
  passivePct: number;
  detractorsPct: number;
}

export interface SurveyDashboardData {
  surveys: CrmSurveyItem[];
  responses: Array<{
    id: number;
    survey_id: number;
    survey_title: string;
    survey_type: string;
    conversation_id?: number | null;
    contact_name?: string;
    channel?: string;
    score: number | null;
    comment: string;
    status: 'sent' | 'answered' | 'skipped';
    created_at: string;
  }>;
  summary: {
    total: number;
    answered: number;
    skipped: number;
    pending: number;
    nps: SurveyMetricBreakdown;
    ces: SurveyMetricBreakdown;
    csat: SurveyMetricBreakdown;
  };
}
