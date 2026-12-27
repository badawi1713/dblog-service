import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { requestId } from './common/request-id.js';

/** Dipakai oleh main.ts dan tes e2e, supaya yang diuji sama dengan yang berjalan. */
export function configureApp(app: NestExpressApplication) {
  // Hanya percaya satu proxy (Caddy), supaya IP pengunjung tidak bisa dipalsukan.
  app.set('trust proxy', 1);
  app.setGlobalPrefix('api/v1');
  app.use(requestId);
  app.use(helmet());
  app.use(cookieParser());
  app.useBodyParser('json', { limit: '1mb' });
  app.enableShutdownHooks();
}
