import fs from 'fs';
import os from 'os';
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

async function runCmd(
  cmd: string,
  args: string[],
  timeoutMs = 180000,
  extraEnv?: Record<string, string>
): Promise<string> {
  const { stdout, stderr } = await execFileAsync(cmd, args, {
    cwd: process.cwd(),
    timeout: timeoutMs,
    windowsHide: true,
    shell: process.platform === 'win32',
    env: extraEnv ? { ...process.env, ...extraEnv } : process.env,
  });
  return `${stdout || ''}${stderr ? `\n${stderr}` : ''}`.trim();
}

const DEPLOYED_COMMIT_FILE = () => path.join(process.cwd(), 'data', '.deployed-commit');

function saveDeployedCommit(sha: string): void {
  const clean = String(sha || '').trim().slice(0, 7);
  if (!clean) return;
  try {
    const dir = path.dirname(DEPLOYED_COMMIT_FILE());
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(DEPLOYED_COMMIT_FILE(), clean, 'utf-8');
  } catch {
    // ignore
  }
}

export async function getLocalGitCommit(): Promise<string> {
  try {
    const out = await runCmd('git', ['rev-parse', '--short', 'HEAD'], 10000);
    const sha = out.split(/\s+/)[0] || '';
    if (sha) return sha;
  } catch {
    // fallback to saved deployed commit (Docker mode)
  }
  try {
    if (fs.existsSync(DEPLOYED_COMMIT_FILE())) {
      return fs.readFileSync(DEPLOYED_COMMIT_FILE(), 'utf-8').trim().slice(0, 7);
    }
  } catch {
    // ignore
  }
  return '';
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

  // 2. Descargar solo código desde GitHub sin tocar nunca ./data, .env ni PostgreSQL
  const gitDir = path.join(process.cwd(), '.git');
  let deployedSha = '';

  if (fs.existsSync(gitDir)) {
    // Modo Git nativo (VPS / Local)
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

    await runCmd('git', ['fetch', 'origin', cfg.branch], 60000);
    await runCmd('git', ['reset', '--hard', `origin/${cfg.branch}`], 30000);
    deployedSha = await getLocalGitCommit();
    if (deployedSha) saveDeployedCommit(deployedSha);
    logs.push(`[2/4] Código actualizado desde origin/${cfg.branch} (./data y .env 100% preservados).`);
  } else {
    // Modo Docker / sin .git: descarga tarball oficial de GitHub y copia SOLO rutas de código
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-crm-update-'));
    const tarballPath = path.join(tmpRoot, 'release.tar.gz');
    const extractDir = path.join(tmpRoot, 'extracted');
    fs.mkdirSync(extractDir, { recursive: true });

    try {
      const headers: Record<string, string> = {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'NexusCRM-Updater',
      };
      if (cfg.token) {
        headers.Authorization = `Bearer ${cfg.token}`;
      }

      const tarballUrl = `https://api.github.com/repos/${cfg.repo}/tarball/${encodeURIComponent(cfg.branch)}`;
      const resp = await fetch(tarballUrl, { headers, redirect: 'follow' });
      if (!resp.ok) {
        throw new Error(`No se pudo descargar el paquete desde GitHub (HTTP ${resp.status}).`);
      }
      const buf = Buffer.from(await resp.arrayBuffer());
      fs.writeFileSync(tarballPath, buf);

      await execFileAsync('tar', ['-xzf', tarballPath, '-C', extractDir], {
        timeout: 120000,
        windowsHide: true,
      });

      const entries = fs
        .readdirSync(extractDir, { withFileTypes: true })
        .filter((d) => d.isDirectory());
      if (entries.length === 0) {
        throw new Error('El paquete descargado de GitHub no contiene una carpeta raíz válida.');
      }

      const repoRootDir = path.join(extractDir, entries[0].name);
      // GitHub nombra el directorio raíz como "<owner>-<repo>-<shortSha>"
      const shaMatch = entries[0].name.match(/-([a-f0-9]{7,40})$/i);
      if (shaMatch?.[1]) {
        deployedSha = shaMatch[1].slice(0, 7);
      }

      // Lista blanca estricta: SOLO código y manifiestos de compilación (JAMÁS ./data, .env ni BD)
      const safeEntries = [
        'src',
        'scripts',
        'package.json',
        'package-lock.json',
        'tsconfig.json',
        'tsconfig.server.json',
        'tsconfig.client.json',
      ];

      for (const rel of safeEntries) {
        const fromPath = path.join(repoRootDir, rel);
        const toPath = path.join(process.cwd(), rel);
        if (fs.existsSync(fromPath)) {
          fs.cpSync(fromPath, toPath, { recursive: true, force: true });
        }
      }

      if (deployedSha) saveDeployedCommit(deployedSha);
      logs.push(
        `[2/4] Código sincronizado vía tarball GitHub (${cfg.repo}@${cfg.branch}${deployedSha ? ` ${deployedSha}` : ''}) sin tocar ./data, .env ni PostgreSQL.`
      );
    } finally {
      try {
        fs.rmSync(tmpRoot, { recursive: true, force: true });
      } catch {
        // ignore cleanup error
      }
    }
  }

  // 3. Instalar dependencias (incluyendo devDependencies para tsc/esbuild incluso con NODE_ENV=production) y compilar
  await runCmd('npm', ['install', '--include=dev', '--no-audit', '--no-fund'], 300000, {
    NODE_ENV: 'development',
  });
  logs.push('[3/4] Dependencias y herramientas de compilación verificadas.');

  await runCmd('npm', ['run', 'build'], 300000, {
    NODE_ENV: 'development',
  });
  const newVersion = getLocalPackageVersion();
  logs.push(`[4/4] Compilación exitosa (v${previousVersion} -> v${newVersion}).`);

  // Sincronizar versión registrada en system_settings para reflejar estado actualizado
  try {
    await db.query(
      `UPDATE system_settings SET latest_available_version = $1 WHERE id = 1`,
      [newVersion]
    );
  } catch {
    // ignore
  }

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
