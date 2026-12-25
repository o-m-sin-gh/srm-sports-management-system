import adminRoutes from './modules/admin/admin.routes';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { env } from './config/env';
import { errorHandler } from './middleware/error';
import applicationRoutes from './modules/applications/applications.routes';
import authRoutes from './modules/auth/auth.routes';
import competitionRoutes from './modules/competitions/competitions.routes';
import intelligenceRoutes from './modules/intelligence/intelligence.routes';
import fileRoutes from './modules/files/files.routes';
import gymRoutes from './modules/gym/gym.routes';
import meRoutes from './modules/me/me.routes';
import notificationRoutes from './modules/notifications/notifications.routes';
import referenceRoutes from './modules/reference/reference.routes';
import sessionRoutes from './modules/sessions/sessions.routes';
import dashboardRoutes from './modules/dashboard/dashboard.routes';
import reportRoutes from './modules/reports/reports.routes';
import enrollmentRoutes from './modules/sports/enrollments.routes';
import sportRoutes from './modules/sports/sports.routes';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(cors({ origin: env.CORS_ORIGIN.split(','), credentials: true }));
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  app.get('/health', (_req, res) => res.json({ status: 'ok' }));

  app.use('/api/v1/admin', adminRoutes);
  app.use('/api/v1/auth', authRoutes);
  app.use('/api/v1/applications', applicationRoutes);
  app.use('/api/v1/notifications', notificationRoutes);
  app.use('/api/v1/sports', sportRoutes);
  app.use('/api/v1/enrollments', enrollmentRoutes);
  app.use('/api/v1/sessions', sessionRoutes);
  app.use('/api/v1/me', meRoutes);
  app.use('/api/v1/competitions', competitionRoutes);
  app.use('/api/v1/intelligence', intelligenceRoutes);
  app.use('/api/v1/files', fileRoutes);
  app.use('/api/v1/gym', gymRoutes);
  app.use('/api/v1/reports', reportRoutes);
  app.use('/api/v1/dashboard', dashboardRoutes);
  app.use('/api/v1', referenceRoutes);

  app.use((_req, res) => res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Route not found' } }));
  app.use(errorHandler);
  return app;
}
