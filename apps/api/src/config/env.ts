import 'dotenv/config';
import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  MAIL_MODE: z.enum(['off', 'preview', 'resend']).optional(),
  MAIL_FROM: z.string().email().optional(),
  RESEND_API_KEY: z.string().min(1).optional(),
  TRUSTED_PROXY: z.string().ip().optional(),
  PORT: z.coerce.number().default(4000),
  DATABASE_URL: z.string().min(1),
  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  ACCESS_TOKEN_TTL: z.string().default('15m'),
  REFRESH_TOKEN_DAYS: z.coerce.number().default(14),
  PUBLIC_WEB_URL: z.string().url().regex(/^https?:\/\/[^/?#]+\/?$/).optional(),
  APPROVAL_DIRECTOR_EMAIL: z.string().email().optional(),
  APPROVAL_SIGNATURE_PATH: z.string().min(1).optional(),
  APPROVAL_STAMP_PATH: z.string().min(1).optional(),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  // 'local' stores files on disk (development); 's3' uses any S3-compatible service (production)
  STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
  STORAGE_DIR: z.string().default('./storage'),
  S3_ENDPOINT: z.string().optional(),
  S3_REGION: z.string().default('us-east-1'),
  S3_BUCKET: z.string().optional(),
  S3_ACCESS_KEY: z.string().optional(),
  S3_SECRET_KEY: z.string().optional(),
}).superRefine((e, ctx) => {
  if (e.APPROVAL_SIGNATURE_PATH && !e.APPROVAL_DIRECTOR_EMAIL)
    ctx.addIssue({ code: 'custom', message: 'Set APPROVAL_DIRECTOR_EMAIL for the signature' });
  if (e.NODE_ENV === 'production' && e.MAIL_MODE === 'preview')
    ctx.addIssue({code:'custom',message:'Mail preview is restricted to local development'});
  if (e.MAIL_MODE === 'resend' && (!e.RESEND_API_KEY || !e.MAIL_FROM || !e.PUBLIC_WEB_URL?.startsWith('https://')))
    ctx.addIssue({code:'custom',message:'Resend needs RESEND_API_KEY, MAIL_FROM and HTTPS PUBLIC_WEB_URL'});
  if (e.STORAGE_DRIVER !== 's3') return;
  for (const k of ['S3_BUCKET', 'S3_ACCESS_KEY', 'S3_SECRET_KEY'] as const) {
    if (!e[k]) ctx.addIssue({ code: 'custom', path: [k], message: `${k} is required when STORAGE_DRIVER=s3` });
  }
});

export const env = schema.parse(process.env);
export const isProd = env.NODE_ENV === 'production';
