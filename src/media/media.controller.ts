import { Controller, Get, Inject, NotFoundException, Param, Query, Req, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { AuthService } from '../auth/auth.service.js';
import { sessionToken } from '../auth/session.guard.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { MediaService, VARIANT_WIDTHS } from './media.service.js';

const sizeSchema = z.object({ w: z.coerce.number().pipe(z.literal(VARIANT_WIDTHS)).optional() });

@Controller('media')
export class MediaController {
  constructor(
    @Inject(MediaService) private readonly media: MediaService,
    @Inject(AuthService) private readonly auth: AuthService,
  ) {}

  @Get(':id')
  // Satu halaman bisa memuat banyak gambar, jadi batasnya lebih longgar.
  @Throttle({ default: { limit: 600, ttl: 60_000 } })
  async get(@Param('id', new ZodPipe(z.uuid())) id: string, @Query(new ZodPipe(sizeSchema)) { w }: z.infer<typeof sizeSchema>, @Req() req: Request, @Res() res: Response) {
    const file = await this.media.find(id, w);
    if (!file.isPublic) {
      const token = sessionToken(req);
      // 404, bukan 401, supaya orang lain tidak tahu gambar ini ada.
      if (!token || !(await this.auth.resolveSession(token))) throw new NotFoundException();
    }
    res.setHeader('Content-Type', file.mime);
    // Hanya satu jam, supaya gambar ikut hilang tidak lama setelah catatannya dijadikan privat.
    res.setHeader('Cache-Control', file.isPublic ? 'public, max-age=3600' : 'private, no-store');
    await new Promise<void>((done, fail) => {
      res.sendFile(file.path, { cacheControl: false }, (error) => {
        // Pengunjung menutup halaman di tengah unduhan bukan kesalahan server.
        if (!error || res.headersSent) done();
        else fail('status' in error && error.status === 404 ? new NotFoundException() : error);
      });
    });
  }
}
