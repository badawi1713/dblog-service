import { Body, Controller, Delete, Get, Header, HttpCode, Inject, Param, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { auditContext } from '../audit/audit.service.js';
import { SessionGuard } from '../auth/session.guard.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { type CreateEvent, createEventSchema, type Range, rangeSchema, type ReplaceEvent, replaceEventSchema } from './events.dto.js';
import { EventsService } from './events.service.js';

const idPipe = new ZodPipe(z.uuid());

@Controller('events')
export class EventsController {
  constructor(@Inject(EventsService) private readonly events: EventsService) {}

  @Get()
  async list(@Query(new ZodPipe(rangeSchema)) range: Range) {
    return { data: await this.events.listPublic(range) };
  }

  @Get('upcoming')
  async upcoming() {
    return { data: await this.events.upcoming() };
  }
}

@Controller('admin/events')
@UseGuards(SessionGuard)
export class AdminEventsController {
  constructor(@Inject(EventsService) private readonly events: EventsService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  async list(@Query(new ZodPipe(rangeSchema)) range: Range) {
    return { data: await this.events.listAdmin(range) };
  }

  @Get(':id')
  @Header('Cache-Control', 'no-store')
  async get(@Param('id', idPipe) id: string) {
    return { data: await this.events.get(id) };
  }

  @Post()
  async create(@Body(new ZodPipe(createEventSchema)) body: CreateEvent, @Req() req: Request) {
    return { data: await this.events.create(body, auditContext(req)) };
  }

  @Put(':id')
  async replace(@Param('id', idPipe) id: string, @Body(new ZodPipe(replaceEventSchema)) body: ReplaceEvent, @Req() req: Request) {
    return { data: await this.events.replace(id, body, auditContext(req)) };
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@Param('id', idPipe) id: string, @Req() req: Request) {
    await this.events.remove(id, auditContext(req));
  }
}
