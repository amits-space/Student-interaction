import { D1Database, R2Bucket } from '@cloudflare/workers-types';

export type UserRole = 'student' | 'admin';

export interface Env {
  DB: D1Database;
  BUCKET: R2Bucket;
  JWT_SECRET: string;
  ADMIN_SECRET_KEY: string;
  R2_PUBLIC_URL: string;
}

export interface JWTPayload {
  sub: string; // user id
  role: UserRole;
  exp?: number;
  iat?: number;
}

export interface AuthUser {
  id: string;
  usn: string | null;
  email: string;
  name: string;
  role: UserRole;
  avatar_url: string | null;
  is_banned: number;
}

export type Variables = {
  user: AuthUser;
};
