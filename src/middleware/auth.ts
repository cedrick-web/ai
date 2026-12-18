import type { NextFunction, Request, Response } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth } from '../lib/firebase-admin.ts';
import { getOrCreateUser } from '../db/studioStore.ts';

export interface AuthUserRecord {
  id: string;
  uid: string;
  email: string;
  displayName: string;
  avatarPath: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AuthRequest extends Request {
  user?: AuthUserRecord;
  firebaseToken?: DecodedIdToken;
  authToken?: string;
}

async function verifyAndSyncToken(token: string): Promise<{ decoded: DecodedIdToken; user: AuthUserRecord }> {
  const decoded = await adminAuth.verifyIdToken(token);
  const email = decoded.email ?? '';
  const dbUser = await getOrCreateUser({
    uid: decoded.uid,
    email,
    displayName: typeof decoded.name === 'string' ? decoded.name : null,
    avatarPath: typeof decoded.picture === 'string' ? decoded.picture : null,
  });

  return {
    decoded,
    user: {
      id: dbUser.uid,
      uid: dbUser.uid,
      email: dbUser.email,
      displayName: dbUser.displayName || (dbUser.email ? dbUser.email.split('@')[0] : 'Creator'),
      avatarPath: dbUser.avatarPath ?? null,
      createdAt: dbUser.createdAt.toISOString(),
      updatedAt: dbUser.updatedAt.toISOString(),
    },
  };
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized: Missing token' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Unauthorized: Empty token' });
    return;
  }

  try {
    const { decoded, user } = await verifyAndSyncToken(token);
    req.firebaseToken = decoded;
    req.user = user;
    req.authToken = token;
    next();
  } catch (error) {
    console.error('Error verifying Firebase ID token:', error);
    res.status(401).json({ error: 'Unauthorized: Invalid token' });
  }
};

export const requireMediaAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  const queryToken = typeof req.query.token === 'string' ? req.query.token.trim() : '';
  const token =
    authHeader && authHeader.startsWith('Bearer ')
      ? authHeader.slice('Bearer '.length).trim()
      : queryToken;

  if (!token) {
    res.status(401).json({ error: 'Unauthorized: Missing media token' });
    return;
  }

  try {
    const { decoded, user } = await verifyAndSyncToken(token);
    req.firebaseToken = decoded;
    req.user = user;
    req.authToken = token;
    next();
  } catch (error) {
    console.error('Error verifying Firebase ID token for media:', error);
    res.status(401).json({ error: 'Unauthorized: Invalid media token' });
  }
};
