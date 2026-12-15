import { Pool } from 'pg';
import { PGlite } from '@electric-sql/pglite';
import path from 'path';
import fs from 'fs';

export interface QueryResult<T = any> {
  rows: T[];
  rowCount: number;
}

class MasterDatabase {
  private pgPool: Pool | null = null;
  private pglite: PGlite | null = null;
  private mode = 'uninitialized';

  async init(): Promise<void> {
    if (this.pgPool || this.pglite) return;

    const dbUrl = process.env.DATABASE_URL;
    if (dbUrl && dbUrl.trim() !== '') {
      try {
        const pool = new Pool({ connectionString: dbUrl });
        await pool.query('SELECT 1');
        this.pgPool = pool;
        this.mode = 'PostgreSQL (External)';
        console.log('[MASTER-DB] Conectado a PostgreSQL:', dbUrl.replace(/:[^:@]+@/, ':****@'));
        return;
      } catch (err) {
        console.warn('[MASTER-DB] Falló PostgreSQL externo, usando PGlite local:', (err as Error).message);
      }
    }

    const dataDir = path.join(process.cwd(), 'data', 'master-db');
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    this.pglite = new PGlite(dataDir);
    this.mode = 'PostgreSQL 16 Embedded (PGlite)';
    console.log('[MASTER-DB] Motor PostgreSQL persistido en:', dataDir);
  }

  getMode(): string {
    return this.mode;
  }

  async query<T = any>(sql: string, params: any[] = []): Promise<QueryResult<T>> {
    await this.init();
    if (this.pgPool) {
      const r = await this.pgPool.query(sql, params);
      return { rows: r.rows as T[], rowCount: r.rowCount ?? r.rows.length };
    }
    const r = await this.pglite!.query<T>(sql, params);
    return { rows: r.rows, rowCount: r.rows.length };
  }

  async exec(sql: string): Promise<void> {
    await this.init();
    if (this.pgPool) {
      await this.pgPool.query(sql);
      return;
    }
    await this.pglite!.exec(sql);
  }
}

export const masterDb = new MasterDatabase();

export async function initMasterSchema(): Promise<void> {
  await masterDb.exec(`
    CREATE TABLE IF NOT EXISTS master_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      panel_title VARCHAR(120) NOT NULL DEFAULT 'Control Plane SaaS',
      panel_domain VARCHAR(160) NOT NULL DEFAULT 'app.midominio.com',
      global_pool_gb NUMERIC(10, 2) NOT NULL DEFAULT 10.00,
      default_quota_gb NUMERIC(10, 2) NOT NULL DEFAULT 3.00,
      extra_storage_price_usd NUMERIC(10, 2) NOT NULL DEFAULT 2.00,
      support_whatsapp VARCHAR(30) NOT NULL DEFAULT '51998289752',
      r2_account_id VARCHAR(120) NOT NULL DEFAULT '',
      r2_access_key_id VARCHAR(160) NOT NULL DEFAULT '',
      r2_secret_access_key TEXT NOT NULL DEFAULT '',
      r2_bucket_name VARCHAR(120) NOT NULL DEFAULT '',
      r2_public_url TEXT NOT NULL DEFAULT '',
      latest_version VARCHAR(40) NOT NULL DEFAULT '1.0.0',
      release_notes TEXT NOT NULL DEFAULT '',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    ALTER TABLE master_settings ADD COLUMN IF NOT EXISTS latest_version VARCHAR(40) NOT NULL DEFAULT '1.0.0';
    ALTER TABLE master_settings ADD COLUMN IF NOT EXISTS release_notes TEXT NOT NULL DEFAULT '';

    CREATE TABLE IF NOT EXISTS crm_instances (
      id SERIAL PRIMARY KEY,
      name VARCHAR(150) NOT NULL,
      slug VARCHAR(80) NOT NULL UNIQUE,
      subdomain_url VARCHAR(255) NOT NULL DEFAULT '',
      instance_key VARCHAR(120) NOT NULL UNIQUE,
      r2_prefix VARCHAR(160) NOT NULL DEFAULT '',
      plan_name VARCHAR(80) NOT NULL DEFAULT 'Plan Emprendedor',
      plan_price_usd NUMERIC(10, 2) NOT NULL DEFAULT 19.00,
      plan_status VARCHAR(30) NOT NULL DEFAULT 'active',
      plan_start_date VARCHAR(40) NOT NULL DEFAULT '',
      plan_renewal_date VARCHAR(40) NOT NULL DEFAULT '',
      storage_quota_gb NUMERIC(10, 2) NOT NULL DEFAULT 3.00,
      storage_extra_price_usd NUMERIC(10, 2) NOT NULL DEFAULT 2.00,
      used_bytes BIGINT NOT NULL DEFAULT 0,
      saved_bytes BIGINT NOT NULL DEFAULT 0,
      file_count INTEGER NOT NULL DEFAULT 0,
      last_seen_at TIMESTAMPTZ,
      telemetry_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      pending_cleanup_json JSONB,
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  const check = await masterDb.query('SELECT id FROM master_settings WHERE id = 1');
  if (check.rowCount === 0) {
    await masterDb.query(
      `INSERT INTO master_settings (id, panel_title, panel_domain, global_pool_gb, default_quota_gb, extra_storage_price_usd, support_whatsapp)
       VALUES (1, 'Panel Maestro CRM', $1, 10.00, 3.00, 2.00, '51998289752')`,
      [process.env.MASTER_DOMAIN || 'app.midominio.com']
    );
  }
}
