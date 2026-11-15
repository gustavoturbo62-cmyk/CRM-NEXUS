import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { db } from './db';

const JWT_SECRET = process.env.JWT_SECRET || 'nexus_crm_saas_super_secret_key_2026_production';

export interface AuthPayload {
  userId: number;
  email: string;
  roleId: number;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthPayload;
}

export function signToken(payload: AuthPayload): string {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: '7d' });
}

export async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'No autorizado. Inicie sesión.' });
      return;
    }

    const token = authHeader.slice(7);
    const decoded = jwt.verify(token, JWT_SECRET) as AuthPayload;

    const userRes = await db.query<{ id: number; email: string; role_id: number; status: string }>(
      'SELECT id, email, role_id, status FROM users WHERE id = $1',
      [decoded.userId]
    );

    if (userRes.rowCount === 0 || userRes.rows[0].status !== 'active') {
      res.status(401).json({ error: 'Sesión inválida o usuario inactivo.' });
      return;
    }

    req.user = {
      userId: userRes.rows[0].id,
      email: userRes.rows[0].email,
      roleId: userRes.rows[0].role_id,
    };
    next();
  } catch (err) {
    res.status(401).json({ error: 'Token expirado o inválido.' });
  }
}
