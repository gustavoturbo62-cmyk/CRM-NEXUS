import { Pool } from 'pg';
import { PGlite } from '@electric-sql/pglite';
import path from 'path';
import fs from 'fs';
import dotenv from 'dotenv';

dotenv.config();

export interface QueryResult<T = any> {
  rows: T[];
  rowCount: number;
}

class DatabaseManager {
  private pgPool: Pool | null = null;
  private pglite: PGlite | null = null;
  private mode: 'pg-pool' | 'pglite' = 'pglite';
  private initialized = false;

  public async init(): Promise<void> {
    if (this.initialized) return;

    const databaseUrl = process.env.DATABASE_URL?.trim();
    if (databaseUrl) {
      try {
        this.pgPool = new Pool({
          connectionString: databaseUrl,
          connectionTimeoutMillis: 4000,
        });
        await this.pgPool.query('SELECT 1');
        this.mode = 'pg-pool';
        this.initialized = true;
        console.log('[DB] Conectado a servidor PostgreSQL externo via DATABASE_URL');
        return;
      } catch (err) {
        console.warn('[DB] No se pudo conectar a DATABASE_URL externa, activando motor PostgreSQL embebido persistente (PGlite):', (err as Error).message);
        this.pgPool = null;
      }
    }

    const dataDir = path.join(process.cwd(), 'data', 'postgres-db');
    fs.mkdirSync(dataDir, { recursive: true });

    // Limpiar lock huérfano postmaster.pid en Windows si un proceso previo se cerró abruptamente
    const pidFile = path.join(dataDir, 'postmaster.pid');
    const lockFile = path.join(dataDir, '.s.PGSQL.5432.lock.out');
    for (const f of [pidFile, lockFile]) {
      if (fs.existsSync(f)) {
        try {
          fs.unlinkSync(f);
        } catch {
          // Ignorar si no se puede eliminar
        }
      }
    }

    try {
      this.pglite = new PGlite(dataDir);
      await this.pglite.waitReady;
    } catch (pgErr) {
      const backupDir = `${dataDir}.backup.${Date.now()}`;
      console.warn(
        `[DB] Almacén PGlite con checkpoint interrumpido (${(pgErr as Error).message}). Moviendo respaldo a ${backupDir} antes de reinicializar.`
      );
      try {
        if (fs.existsSync(dataDir)) {
          fs.renameSync(dataDir, backupDir);
        }
      } catch (renameErr) {
        console.error('[DB] No se pudo respaldar la carpeta corrupta:', (renameErr as Error).message);
      }
      fs.mkdirSync(dataDir, { recursive: true });
      this.pglite = new PGlite(dataDir);
      await this.pglite.waitReady;
    }

    this.mode = 'pglite';
    this.initialized = true;
    console.log(`[DB] Motor PostgreSQL 16 (PGlite) inicializado y persistido en: ${dataDir}`);
  }

  public getEngineMode(): string {
    return this.mode === 'pg-pool' ? 'PostgreSQL Server (pg.Pool)' : 'PostgreSQL 16 Embedded (PGlite Persistent)';
  }

  public async query<T = any>(sql: string, params: any[] = []): Promise<QueryResult<T>> {
    if (!this.initialized) {
      await this.init();
    }

    if (this.mode === 'pg-pool' && this.pgPool) {
      const res = await this.pgPool.query(sql, params);
      return {
        rows: res.rows as T[],
        rowCount: res.rowCount ?? res.rows.length,
      };
    }

    if (this.pglite) {
      const res = await this.pglite.query<T>(sql, params);
      return {
        rows: res.rows,
        rowCount: res.rows.length > 0 ? res.rows.length : (res.affectedRows ?? 0),
      };
    }

    throw new Error('Database engine not initialized');
  }

  public async exec(sql: string): Promise<void> {
    if (!this.initialized) {
      await this.init();
    }

    if (this.mode === 'pg-pool' && this.pgPool) {
      await this.pgPool.query(sql);
      return;
    }

    if (this.pglite) {
      await this.pglite.exec(sql);
      return;
    }
  }
}

export const db = new DatabaseManager();
