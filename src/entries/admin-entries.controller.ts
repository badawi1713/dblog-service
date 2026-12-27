import { Body, Controller, Delete, Get, Header, HttpCode, Inject, Param, Patch, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { auditContext } from '../audit/audit.service.js';
import { SessionGuard } from '../auth/session.guard.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { type AdminListQuery, adminListSchema, type CreateEntry, createEntrySchema, type UpdateEntry, updateEntrySchema } from './entries.dto.js';
import { EntriesService } from './entries.service.js';

const idPipe = new ZodPipe(z.uuid());

@Controller('admin/entries')
@UseGuards(SessionGuard)
export class AdminEntriesController {
  constructor(@Inject(EntriesService) private readonly entries: EntriesService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  list(@Query(new ZodPipe(adminListSchema)) query: AdminListQuery) {
    return this.entries.listAdmin(query);
  }

  @Get(':id')
  @Header('Cache-Control', 'no-store')
  async get(@Param('id', idPipe) id: string) {
    return { data: await this.entries.getAdmin(id) };
  }

  @Post()
  async create(@Body(new ZodPipe(createEntrySchema)) body: CreateEntry, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const data = await this.entries.create(body, auditContext(req));
    res.setHeader('Location', `/api/v1/admin/entries/${data.id}`);
    return { data };
  }

  @Patch(':id')
  async update(@Param('id', idPipe) id: string, @Body(new ZodPipe(updateEntrySchema)) body: UpdateEntry, @Req() req: Request) {
    return { data: await this.entries.update(id, body, auditContext(req)) };
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@Param('id', idPipe) id: string, @Req() req: Request) {
    await this.entries.remove(id, auditContext(req));
  }
}
