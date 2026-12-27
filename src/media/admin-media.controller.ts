import { Body, Controller, Inject, Post, Req, Res, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { auditContext } from '../audit/audit.service.js';
import { SessionGuard } from '../auth/session.guard.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { MAX_BYTES, MediaService } from './media.service.js';

const uploadSchema = z.object({ alt: z.string().trim().max(300).default('') });

@Controller('admin/media')
@UseGuards(SessionGuard)
export class AdminMediaController {
  constructor(@Inject(MediaService) private readonly media: MediaService) {}

  @Post()
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_BYTES, files: 1, fields: 5 } }))
  async upload(
    @UploadedFile() file: { buffer: Buffer } | undefined,
    @Body(new ZodPipe(uploadSchema)) body: { alt: string },
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const data = await this.media.store(file?.buffer, body.alt, auditContext(req));
    res.setHeader('Location', data.url);
    return { data };
  }
}
