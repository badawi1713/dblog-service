import { Body, Controller, Delete, Get, Header, HttpCode, Inject, Param, Post, Put, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { auditContext } from '../audit/audit.service.js';
import { SessionGuard } from '../auth/session.guard.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { type CreateBook, createBookSchema, type ReplaceBook, replaceBookSchema } from './books.dto.js';
import { BooksService } from './books.service.js';

const idPipe = new ZodPipe(z.uuid());

@Controller('admin/books')
@UseGuards(SessionGuard)
export class AdminBooksController {
  constructor(@Inject(BooksService) private readonly books: BooksService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  async list() {
    return { data: await this.books.list() };
  }

  @Get(':id')
  @Header('Cache-Control', 'no-store')
  async get(@Param('id', idPipe) id: string) {
    return { data: await this.books.get(id) };
  }

  @Post()
  async create(@Body(new ZodPipe(createBookSchema)) body: CreateBook, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const data = await this.books.create(body, auditContext(req));
    res.setHeader('Location', `/api/v1/admin/books/${data.id}`);
    return { data };
  }

  @Put(':id')
  async replace(@Param('id', idPipe) id: string, @Body(new ZodPipe(replaceBookSchema)) body: ReplaceBook, @Req() req: Request) {
    return { data: await this.books.replace(id, body, auditContext(req)) };
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@Param('id', idPipe) id: string, @Req() req: Request) {
    await this.books.remove(id, auditContext(req));
  }
}
