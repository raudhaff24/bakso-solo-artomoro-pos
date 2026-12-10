import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import { db } from './db.ts';
import type { UserDTO, UserRole } from '../types/pos.ts';

export const BCRYPT_COST = 12;

const TOKEN_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const TOKEN_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours (jam operasional kedai)
const revokedTokens = new Set<string>();

interface TokenPayload {
  id_user: number;
  role: UserRole;
  exp: number;
  jti: string;
}

export interface AuthenticatedRequest extends Request {
  user?: UserDTO;
  token?: string;
}

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, BCRYPT_COST);
}

export async function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

export function signAuthToken(user: Pick<UserDTO, 'id_user' | 'role'>): string {
  const payload: TokenPayload = {
    id_user: user.id_user,
    role: user.role,
    exp: Date.now() + TOKEN_TTL_MS,
    jti: crypto.randomUUID(),
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', TOKEN_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function revokeAuthToken(token: string): void {
  revokedTokens.add(token);
}

export function verifyAuthToken(token: string): TokenPayload | null {
  if (!token || revokedTokens.has(token)) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', TOKEN_SECRET).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as TokenPayload;
    if (!parsed || typeof parsed.id_user !== 'number' || typeof parsed.exp !== 'number') {
      return null;
    }
    if (Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Sesi autentikasi diperlukan. Silakan masuk terlebih dahulu.' });
    return;
  }
  const token = authHeader.slice(7).trim();
  const payload = verifyAuthToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Sesi tidak valid atau telah berakhir. Silakan masuk kembali.' });
    return;
  }

  const row = db
    .prepare('SELECT id_user, nama, username, role, status_akun, created_at FROM users WHERE id_user = ?')
    .get(payload.id_user) as UserDTO | undefined;

  if (!row) {
    res.status(401).json({ error: 'Akun pengguna tidak ditemukan.' });
    return;
  }
  if (row.status_akun !== 'Aktif') {
    res.status(403).json({ error: 'Akun Anda dinonaktifkan, hubungi Pemilik Usaha.' });
    return;
  }

  req.user = row;
  req.token = token;
  next();
}

export function requirePemilik(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Sesi autentikasi diperlukan.' });
    return;
  }
  if (req.user.role !== 'Pemilik') {
    res.status(403).json({ error: 'Akses ditolak: hanya Pemilik Usaha yang diizinkan mengakses modul ini.' });
    return;
  }
  next();
}
