import {
  Sun,
  Moon,
  Settings,
  Building2,
  Palette,
  Shield,
  Save,
  Smartphone,
  ExternalLink,
  Type,
  Bell,
  Zap,
  SlidersHorizontal,
  Table2,
  Eye,
  EyeOff,
  Plus,
  Pencil,
  Trash2,
  Users,
  Lock,
  Sparkles,
  LogOut,
  Menu,
  X,
  ChevronUp,
  ChevronDown,
  ChevronRight,
  CheckCircle2,
  Info,
  AlertTriangle,
  XCircle,
  LayoutPanelLeft,
  Check,
  MessageSquare,
  Link2,
  QrCode,
  Bot,
  Megaphone,
  Send,
  RefreshCw,
  Copy,
  Tag,
  StickyNote,
  Image,
  Video,
  Music,
  FileText,
  Paperclip,
  Slash,
  ArrowLeft,
  ArrowRight,
  Play,
  Pause,
  Square,
  Circle,
  Clock,
  MapPin,
  Smile,
  Undo2,
  RotateCw,
  Download,
  Mic,
  CornerUpLeft,
  CornerUpRight,
  Forward,
  UploadCloud,
  Volume2,
  VolumeX,
  Maximize2,
  Minus,
  Search,
  User,
  Pin,
  Folder,
  Camera,
  Calendar,
  Server,
  Activity,
  Kanban,
  Ticket,
  BarChart3,
  GitBranch,
  Flag,
  ListChecks,
  UserCheck,
  Headphones,
  Wrench,
  Code2,
  type IconNode,
} from 'lucide';

export type IconName =
  | 'sun'
  | 'moon'
  | 'settings'
  | 'building'
  | 'palette'
  | 'shield'
  | 'save'
  | 'smartphone'
  | 'externalLink'
  | 'type'
  | 'bell'
  | 'zap'
  | 'sliders'
  | 'table'
  | 'eye'
  | 'eyeOff'
  | 'plus'
  | 'edit'
  | 'trash'
  | 'users'
  | 'lock'
  | 'sparkles'
  | 'logOut'
  | 'menu'
  | 'close'
  | 'chevronUp'
  | 'chevronDown'
  | 'checkCircle'
  | 'info'
  | 'alertTriangle'
  | 'xCircle'
  | 'layout'
  | 'check'
  | 'messageSquare'
  | 'link'
  | 'whatsapp'
  | 'facebook'
  | 'instagram'
  | 'tiktok'
  | 'qrCode'
  | 'bot'
  | 'megaphone'
  | 'send'
  | 'refresh'
  | 'copy'
  | 'tag'
  | 'stickyNote'
  | 'image'
  | 'video'
  | 'music'
  | 'fileText'
  | 'paperclip'
  | 'slash'
  | 'arrowLeft'
  | 'arrowRight'
  | 'play'
  | 'pause'
  | 'square'
  | 'circle'
  | 'clock'
  | 'mapPin'
  | 'smile'
  | 'undo'
  | 'rotateCw'
  | 'download'
  | 'mic'
  | 'cornerUpLeft'
  | 'cornerUpRight'
  | 'forward'
  | 'uploadCloud'
  | 'chevronRight'
  | 'volume2'
  | 'volumeX'
  | 'maximize'
  | 'minus'
  | 'search'
  | 'user'
  | 'pin'
  | 'folder'
  | 'camera'
  | 'calendar'
  | 'server'
  | 'activity'
  | 'kanban'
  | 'ticket'
  | 'barChart'
  | 'gitBranch'
  | 'flag'
  | 'listChecks'
  | 'userCheck'
  | 'headphones'
  | 'wrench'
  | 'code';

const LUCIDE_MAP: Record<Exclude<IconName, 'whatsapp' | 'facebook' | 'instagram' | 'tiktok'>, IconNode> = {
  sun: Sun,
  moon: Moon,
  settings: Settings,
  building: Building2,
  palette: Palette,
  shield: Shield,
  save: Save,
  smartphone: Smartphone,
  externalLink: ExternalLink,
  type: Type,
  bell: Bell,
  zap: Zap,
  sliders: SlidersHorizontal,
  table: Table2,
  eye: Eye,
  eyeOff: EyeOff,
  plus: Plus,
  edit: Pencil,
  trash: Trash2,
  users: Users,
  lock: Lock,
  sparkles: Sparkles,
  logOut: LogOut,
  menu: Menu,
  close: X,
  chevronUp: ChevronUp,
  chevronDown: ChevronDown,
  chevronRight: ChevronRight,
  checkCircle: CheckCircle2,
  info: Info,
  alertTriangle: AlertTriangle,
  xCircle: XCircle,
  layout: LayoutPanelLeft,
  check: Check,
  messageSquare: MessageSquare,
  link: Link2,
  qrCode: QrCode,
  bot: Bot,
  megaphone: Megaphone,
  send: Send,
  refresh: RefreshCw,
  copy: Copy,
  tag: Tag,
  stickyNote: StickyNote,
  image: Image,
  video: Video,
  music: Music,
  fileText: FileText,
  paperclip: Paperclip,
  slash: Slash,
  arrowLeft: ArrowLeft,
  arrowRight: ArrowRight,
  play: Play,
  pause: Pause,
  square: Square,
  circle: Circle,
  clock: Clock,
  mapPin: MapPin,
  smile: Smile,
  undo: Undo2,
  rotateCw: RotateCw,
  download: Download,
  mic: Mic,
  cornerUpLeft: CornerUpLeft,
  cornerUpRight: CornerUpRight,
  forward: Forward,
  uploadCloud: UploadCloud,
  volume2: Volume2,
  volumeX: VolumeX,
  maximize: Maximize2,
  minus: Minus,
  search: Search,
  user: User,
  pin: Pin,
  folder: Folder,
  camera: Camera,
  calendar: Calendar,
  server: Server,
  activity: Activity,
  kanban: Kanban,
  ticket: Ticket,
  barChart: BarChart3,
  gitBranch: GitBranch,
  flag: Flag,
  listChecks: ListChecks,
  userCheck: UserCheck,
  headphones: Headphones,
  wrench: Wrench,
  code: Code2,
};

const BRAND_STROKE_PATHS: Record<'whatsapp' | 'facebook' | 'instagram' | 'tiktok', string> = {
  whatsapp: `<path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/>`,
  facebook: `<path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z"/>`,
  instagram: `<rect x="2" y="2" width="20" height="20" rx="5" ry="5"/><path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"/><line x1="17.5" y1="6.5" x2="17.51" y2="6.5"/>`,
  tiktok: `<path d="M9 12a4 4 0 1 0 4 4V4a5 5 0 0 0 5 5"/>`,
};

function renderLucideNode(node: IconNode): string {
  return node
    .map(([tag, attrs]) => {
      const attrStr = Object.entries(attrs)
        .map(([k, v]) => `${k}="${String(v)}"`)
        .join(' ');
      return `<${tag} ${attrStr}/>`;
    })
    .join('');
}

export function svgIcon(name: IconName, size = 16, extraClass = ''): string {
  if (name === 'whatsapp' || name === 'facebook' || name === 'instagram' || name === 'tiktok') {
    const path = BRAND_STROKE_PATHS[name];
    return `<svg class="crm-svg-icon ${extraClass}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${path}</svg>`;
  }
  const node = LUCIDE_MAP[name] || LUCIDE_MAP.info;
  const inner = renderLucideNode(node);
  return `<svg class="crm-svg-icon ${extraClass}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${inner}</svg>`;
}

export type BrandChannelName = 'all' | 'whatsapp' | 'facebook' | 'instagram' | 'tiktok';

const FILLED_BRAND_PATHS: Record<BrandChannelName, string> = {
  all: `<path d="M20 2H4c-1.1 0-2 .9-2 2v18l4-4h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm-2 12H6v-2h12v2zm0-3H6V9h12v2zm0-3H6V6h12v2z"/>`,
  whatsapp: `<path d="M12.031 0C5.397 0 0 5.397 0 12.031c0 2.12.552 4.183 1.6 6l-1.7 6.208 6.353-1.666a11.968 11.968 0 0 0 5.778 1.488h.005c6.633 0 12.03-5.397 12.03-12.03C24.066 5.397 18.669 0 12.031 0zm0 22.028a9.988 9.988 0 0 1-5.093-1.39l-.365-.216-3.784.993 1.01-3.69-.237-.378a9.976 9.976 0 0 1-1.53-5.316c0-5.518 4.49-10.008 10.009-10.008 2.673 0 5.186 1.04 7.076 2.93a9.94 9.94 0 0 1 2.93 7.078c0 5.519-4.49 10.007-10.016 10.007zm5.485-7.502c-.3-.15-1.776-.877-2.051-.977-.275-.1-.475-.15-.675.15s-.775.976-.95 1.176-.35.226-.65.076c-.3-.15-1.267-.467-2.413-1.489-.893-.796-1.495-1.78-1.67-2.08-.175-.3-.019-.463.131-.612.135-.135.3-.35.45-.525.15-.175.2-.3.3-.5.1-.2.05-.375-.025-.525s-.675-1.626-.925-2.226c-.244-.585-.492-.505-.675-.514l-.576-.01c-.2 0-.525.075-.8.375s-1.05 1.026-1.05 2.502 1.075 2.902 1.225 3.102c.15.2 2.115 3.23 5.124 4.53.716.31 1.275.495 1.71.633.719.228 1.373.196 1.89.119.577-.086 1.776-.726 2.026-1.426.25-.7.25-1.301.175-1.426-.075-.126-.275-.2-.575-.35z"/>`,
  facebook: `<path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/>`,
  instagram: `<path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838c-3.403 0-6.162 2.759-6.162 6.162s2.759 6.163 6.162 6.163 6.162-2.759 6.162-6.163c0-3.403-2.759-6.162-6.162-6.162zm0 10.162c-2.209 0-4-1.79-4-4 0-2.209 1.791-4 4-4s4 1.791 4 4c0 2.21-1.791 4-4 4zm6.406-11.845c-.796 0-1.441.645-1.441 1.44s.645 1.44 1.441 1.44c.795 0 1.439-.645 1.439-1.44s-.644-1.44-1.439-1.44z"/>`,
  tiktok: `<path d="M19.589 6.686a4.793 4.793 0 0 1-3.77-4.245V2h-3.445v13.672a2.896 2.896 0 0 1-2.903 2.89 2.893 2.893 0 0 1-2.892-2.89 2.894 2.894 0 0 1 2.892-2.89c.306 0 .598.046.877.127V9.418a6.34 6.34 0 0 0-.877-.061 6.336 6.336 0 0 0-6.336 6.335 6.336 6.336 0 0 0 6.336 6.336 6.336 6.336 0 0 0 6.336-6.336V9.01a8.163 8.163 0 0 0 4.782 1.543V7.108a4.8 4.8 0 0 1-.996-.422z"/>`,
};

export function filledBrandIcon(channel: BrandChannelName, size = 18, extraClass = ''): string {
  const path = FILLED_BRAND_PATHS[channel] || FILLED_BRAND_PATHS.all;
  return `<svg class="crm-svg-icon crm-brand-filled-icon ${extraClass}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">${path}</svg>`;
}
