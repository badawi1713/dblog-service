import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Pool } from 'pg';
import request from 'supertest';
import { PG_POOL } from '../src/database/database.module.js';
import { createApp } from './create-app.js';

describe('GET /api/v1/health', () => {
  let app: NestExpressApplication;
  beforeAll(async () => { app = await createApp(); });
  afterAll(() => app.close());
  afterEach(() => vi.restoreAllMocks());

  it('memberi 200 saat database hidup', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/health').expect(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('memberi 503 saat database mati', async () => {
    vi.spyOn(app.get<Pool>(PG_POOL), 'query').mockRejectedValue(new Error('mati') as never);
    await request(app.getHttpServer()).get('/api/v1/health').expect(503);
  });
});
