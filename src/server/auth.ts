import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import dotenv from 'dotenv';
import { db } from './db';

dotenv.config();

const DEV_EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');

function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET?.trim();
  if (secret && secret.length >= 16) {
    return secret;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('FATAL: JWT_SECRET debe estar configurado en las variables de entorno en producción.');
  }
  console.warn('[AUTH] Advertencia: JWT_SECRET no definido o muy corto en .env; usando secreto efímero de desarrollo.');
  return DEV_EPHEMERAL_SECRET;
}

export interface AuthPayload {
  userId: number;
  email: string;
  roleId: number;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthPayload;
}

export function signToken(payload: AuthPayload): string {
  return jwt.sign(payload, getJwtSecret(), { expiresIn: '7d' });
}

export function verifyToken(token: string): AuthPayload {
  return jwt.verify(token, getJwtSecret()) as AuthPayload;
}

export async function authenticateToken(token: string): Promise<AuthPayload | null> {
  try {
    const decoded = verifyToken(token);
    const userRes = await db.query<{ id: number; email: string; role_id: number; status: string }>(
      'SELECT id, email, role_id, status FROM users WHERE id = $1',
      [decoded.userId]
    );
    if (userRes.rowCount === 0 || userRes.rows[0].status !== 'active') {
      return null;
    }
    return {
      userId: userRes.rows[0].id,
      email: userRes.rows[0].email,
      roleId: userRes.rows[0].role_id,
    };
  } catch {
    return null;
  }
}

export async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'No autorizado. Inicie sesión.' });
    return;
  }

  const token = authHeader.slice(7);
  const user = await authenticateToken(token);
  if (!user) {
    res.status(401).json({ error: 'Token expirado, inválido o usuario inactivo.' });
    return;
  }

  req.user = user;
  next();
}
