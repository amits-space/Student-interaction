import { z } from 'zod';

// Auth Validation
export const studentRegisterSchema = z.object({
  usn: z.string().regex(/^1MV2[45]\d{5}$/, 'Invalid USN format'),
  email: z.string().email(),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  name: z.string().min(2),
});

export const adminRegisterSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  name: z.string().min(2),
  admin_secret_key: z.string().min(1),
});

export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

// User Profile Validation
export const updateProfileSchema = z.object({
  name: z.string().min(2).optional(),
  avatar_url: z.string().url().optional(),
});

// Thread Validation
export const createThreadSchema = z.object({
  title: z.string().min(5).max(150),
  body: z.string().min(10),
  tags: z.array(z.string()).max(5),
});

export const updateThreadSchema = z.object({
  title: z.string().min(5).max(150).optional(),
  body: z.string().min(10).optional(),
  tags: z.array(z.string()).max(5).optional(),
});

// Reply Validation
export const createReplySchema = z.object({
  body: z.string().min(1),
  parent_reply_id: z.string().uuid().optional(),
});

// Vote Validation
export const voteSchema = z.object({
  vote: z.union([z.literal(1), z.literal(-1), z.literal(0)]),
});

// Report Validation
export const createReportSchema = z.object({
  content_type: z.enum(['thread', 'reply', 'resource']),
  content_id: z.string().uuid(),
  reason: z.string().min(5).max(500),
});

export const resolveReportSchema = z.object({
  status: z.enum(['resolved', 'dismissed']),
  action: z.enum(['delete_content', 'ban_user']).optional(),
});

// Admin User actions Validation
export const banUserSchema = z.object({
  banned: z.boolean(),
});
