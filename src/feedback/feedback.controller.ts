import { Body, Controller, Delete, Get, Header, HttpCode, Inject, Param, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { z } from 'zod';
import { auditContext } from '../audit/audit.service.js';
import { SessionGuard } from '../auth/session.guard.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { type FeedbackInput, type FeedbackQuery, feedbackQuerySchema, feedbackSchema, type ReadInput, readSchema } from './feedback.dto.js';
import { FeedbackService } from './feedback.service.js';

const idPipe = new ZodPipe(z.uuid());

@Controller('feedback')
export class FeedbackController {
  constructor(@Inject(FeedbackService) private readonly feedback: FeedbackService) {}

  @Post()
  @HttpCode(204)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async submit(@Body(new ZodPipe(feedbackSchema)) body: FeedbackInput, @Req() req: Request) {
    await this.feedback.submit(body, req.ip ?? null);
  }
}

@Controller('admin/feedback')
@UseGuards(SessionGuard)
export class AdminFeedbackController {
  constructor(@Inject(FeedbackService) private readonly feedback: FeedbackService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  list(@Query(new ZodPipe(feedbackQuerySchema)) query: FeedbackQuery) {
    return this.feedback.list(query);
  }

  @Put(':id')
  async mark(@Param('id', idPipe) id: string, @Body(new ZodPipe(readSchema)) { read }: ReadInput, @Req() req: Request) {
    return { data: await this.feedback.mark(id, read, auditContext(req)) };
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@Param('id', idPipe) id: string, @Req() req: Request) {
    await this.feedback.remove(id, auditContext(req));
  }
}
