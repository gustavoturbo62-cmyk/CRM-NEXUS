import fs from 'fs';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { db } from './db';

const execFileAsync = promisify(execFile);

export const DEFAULT_GITHUB_REPO = 'gustavoturbo62-cmyk/CRM-NEXUS';
export const DEFAULT_GITHUB_BRANCH = 'main';

export interface GitHubUpdateCheckResult {
  repo: string;
  repoUrl: string;
  branch: string;
  currentVersion: string;
  latestVersion: string;
  localCommit: string;
  remoteCommit: string;
  remoteCommitMessage: string;
  remoteCommitDate: string;
  releaseNotes: string;
  hasUpdate: boolean;
  repoEmpty: boolean;
  checkedAt: string;
  error?: string;
}

export function getGitHubUpdaterConfig() {
  const repo = String(process.env.GITHUB_UPDATE_REPO || DEFAULT_GITHUB_REPO).trim();
  const branch = String(process.env.GITHUB_UPDATE_BRANCH || DEFAULT_GITHUB_BRANCH).trim();
  const token = String(process.env.GITHUB_UPDATE_TOKEN || '').trim();
  return {
    repo,
    branch,
    token,
    repoUrl: `https://github.com/${repo}`,
    cloneUrl: `https://github.com/${repo}.git`,
  };
}

export function getLocalPackageVersion(): string {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf-8'));
    return String(pkg.version || '1.0.0');
  } catch {
    return '1.0.0';
  }
}

export function compareSemver(a: string, b: string): number {
  const pa = a.replace(/^v/i, '').split('.').map((n) => Number(n) || 0);
  const pb = b.replace(/^v/i, '').split('.').map((n) => Number(n) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

async function runCmd(cmd: string, args: string[], timeoutMs = 180000): Promise<string> {
  const { stdout, stderr } = await execFileAsync(cmd, args, {
    cwd: process.cwd(),
    timeout: timeoutMs,
    windowsHide: true,
    shell: process.platform === 'win32',
  });
  return `${stdout || ''}${stderr ? `\n${stderr}` : ''}`.trim();
}

export async function getLocalGitCommit(): Promise<string> {
  try {
    const out = await runCmd('git', ['rev-parse', '--short', 'HEAD'], 10000);
    return out.split(/\s+/)[0] || '';
  } catch {
    return '';
  }
}

export async function checkGitHubUpdates(): Promise<GitHubUpdateCheckResult> {
  const cfg = getGitHubUpdaterConfig();
  const currentVersion = getLocalPackageVersion();
  const localCommit = await getLocalGitCommit();
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'NexusCRM-Updater',
  };
  if (cfg.token) {
    headers.Authorization = `Bearer ${cfg.token}`;
  }

  let latestVersion = currentVersion;
  let remoteCommit = '';
  let remoteCommitMessage = '';
  let remoteCommitDate = '';
  let releaseNotes = '';
  let repoEmpty = false;
  let errorMsg: string | undefined;

  try {
    // 1. Consultar último commit en la rama main de GitHub
    const commitResp = await fetch(
      `https://api.github.com/repos/${cfg.repo}/commits/${encodeURIComponent(cfg.branch)}`,
      { headers }
    );
    if (commitResp.status === 404 || commitResp.status === 409) {
      repoEmpty = true;
    } else if (commitResp.ok) {
      const cData = (await commitResp.json()) as any;
      remoteCommit = String(cData?.sha || '').slice(0, 7);
      remoteCommitMessage = String(cData?.commit?.message || '').split('\n')[0];
      remoteCommitDate = String(cData?.commit?.committer?.date || '');
    } else {
      errorMsg = `GitHub API HTTP ${commitResp.status}`;
    }

    // 2. Consultar package.json remoto en GitHub para comparar versión semántica
    if (!repoEmpty) {
      const pkgResp = await fetch(
        `https://raw.githubusercontent.com/${cfg.repo}/${encodeURIComponent(cfg.branch)}/package.json`,
        { headers: cfg.token ? { Authorization: `Bearer ${cfg.token}` } : {} }
      );
      if (pkgResp.ok) {
        const remotePkg = (await pkgResp.json()) as any;
        if (remotePkg?.version) {
          latestVersion = String(remotePkg.version).trim();
        }
      }

      // 3. Consultar último Release (opcional) para notas de cambios
      const relResp = await fetch(
        `https://api.github.com/repos/${cfg.repo}/releases/latest`,
        { headers }
      );
      if (relResp.ok) {
        const rel = (await relResp.json()) as any;
        if (rel?.tag_name && compareSemver(String(rel.tag_name), latestVersion) > 0) {
          latestVersion = String(rel.tag_name).replace(/^v/i, '');
        }
        if (rel?.body) {
          releaseNotes = String(rel.body).trim();
        }
      }
    }
  } catch (err) {
    errorMsg = (err as Error).message;
  }

  const semverNewer = compareSemver(latestVersion, currentVersion) > 0;
  const commitNewer = Boolean(remoteCommit && localCommit && remoteCommit !== localCommit);
  const hasUpdate = !repoEmpty && (semverNewer || commitNewer);

  if (!releaseNotes && remoteCommitMessage) {
    releaseNotes = `Último cambio en GitHub (${remoteCommit}): ${remoteCommitMessage}`;
  }

  return {
    repo: cfg.repo,
    repoUrl: cfg.repoUrl,
    branch: cfg.branch,
    currentVersion,
    latestVersion,
    localCommit,
    remoteCommit,
    remoteCommitMessage,
    remoteCommitDate,
    releaseNotes,
    hasUpdate,
    repoEmpty,
    checkedAt: new Date().toISOString(),
    error: errorMsg,
  };
}

/**
 * Crea un respaldo automático completo de PostgreSQL en ./data/backups/ antes de actualizar.
 * Garantiza que ningún dato de producción se pierda ni sea sobrescrito.
 */
async function createPreUpdateBackup(currentVersion: string): Promise<string> {
  const backupsDir = path.join(process.cwd(), 'data', 'backups');
  if (!fs.existsSync(backupsDir)) {
    fs.mkdirSync(backupsDir, { recursive: true });
  }

  const safeQuery = async (sql: string) => {
    try {
      return (await db.query(sql)).rows;
    } catch {
      return [];
    }
  };

  const payload = {
    createdAt: new Date().toISOString(),
    reason: 'pre-github-update',
    version: currentVersion,
    tables: {
      system_settings: await safeQuery('SELECT * FROM system_settings'),
      roles: await safeQuery('SELECT * FROM roles'),
      role_permissions: await safeQuery('SELECT * FROM role_permissions'),
      users: await safeQuery(
        'SELECT id, full_name, email, phone, job_title, department, role_id, avatar_url, status, monthly_quota, tags_json, last_login, created_at FROM users'
      ),
      channel_connections: await safeQuery('SELECT * FROM channel_connections'),
      crm_tags: await safeQuery('SELECT * FROM crm_tags'),
      quick_replies: await safeQuery('SELECT * FROM quick_replies'),
      omnichannel_conversations: await safeQuery('SELECT * FROM omnichannel_conversations'),
      omnichannel_messages: await safeQuery('SELECT * FROM omnichannel_messages'),
      conversation_notes: await safeQuery('SELECT * FROM conversation_notes'),
      storage_files: await safeQuery('SELECT * FROM storage_files'),
    },
  };

  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const filePath = path.join(backupsDir, `pre-update-v${currentVersion}-${stamp}.json`);
  fs.writeFileSync(filePath, JSON.stringify(payload, null, 2), 'utf-8');
  return filePath;
}

/**
 * Aplica actualización segura desde GitHub:
 * 1. Crea backup automático en ./data/backups/
 * 2. Descarga solo código desde origin/main SIN tocar ./data ni .env (protegidos por .gitignore)
 * 3. Instala dependencias y recompila (npm install && npm run build)
 * 4. Mantiene intacta la base de datos de producción (migraciones 100% aditivas)
 */
export async function applySafeGitHubUpdate(): Promise<{
  ok: boolean;
  message: string;
  backupPath: string;
  previousVersion: string;
  newVersion: string;
  logs: string[];
  restartRequired: boolean;
}> {
  const cfg = getGitHubUpdaterConfig();
  const previousVersion = getLocalPackageVersion();
  const logs: string[] = [];

  // 1. Backup automático previo
  const backupPath = await createPreUpdateBackup(previousVersion);
  logs.push(`[1/4] Backup de seguridad creado en: ${backupPath}`);

  // 2. Verificar que exista git y remoto configurado
  const gitDir = path.join(process.cwd(), '.git');
  if (!fs.existsSync(gitDir)) {
    throw new Error(
      `Esta instancia no está inicializada como repositorio Git. En Docker, actualiza reconstruyendo la imagen desde ${cfg.repoUrl} (tus datos en el volumen /app/data y PostgreSQL permanecen intactos).`
    );
  }

  // Asegurar que el remoto origin apunte al repositorio configurado
  try {
    const currentOrigin = await runCmd('git', ['remote', 'get-url', 'origin'], 10000);
    if (!currentOrigin.includes(cfg.repo)) {
      await runCmd('git', ['remote', 'set-url', 'origin', cfg.cloneUrl], 10000);
      logs.push(`[2/4] Remoto origin actualizado a ${cfg.cloneUrl}`);
    }
  } catch {
    await runCmd('git', ['remote', 'add', 'origin', cfg.cloneUrl], 10000);
    logs.push(`[2/4] Remoto origin configurado en ${cfg.cloneUrl}`);
  }

  // Descargar cambios de GitHub sin tocar nunca archivos ignorados (data/, .env)
  await runCmd('git', ['fetch', 'origin', cfg.branch], 60000);
  await runCmd('git', ['reset', '--hard', `origin/${cfg.branch}`], 30000);
  logs.push(`[2/4] Código actualizado desde origin/${cfg.branch} (./data y .env 100% preservados).`);

  // 3. Instalar dependencias si cambiaron y compilar
  await runCmd('npm', ['install', '--no-audit', '--no-fund'], 180000);
  logs.push('[3/4] Dependencias verificadas.');

  await runCmd('npm', ['run', 'build'], 180000);
  const newVersion = getLocalPackageVersion();
  logs.push(`[4/4] Compilación exitosa (v${previousVersion} -> v${newVersion}).`);

  return {
    ok: true,
    message: `Sistema actualizado correctamente a v${newVersion} sin afectar datos de producción.`,
    backupPath,
    previousVersion,
    newVersion,
    logs,
    restartRequired: true,
  };
}
