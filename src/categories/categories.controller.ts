import { Body, Controller, Delete, Get, Header, HttpCode, Inject, Param, Post, Put, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { auditContext } from '../audit/audit.service.js';
import { SessionGuard } from '../auth/session.guard.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { type CreateCategory, createCategorySchema, type ReplaceCategory, replaceCategorySchema } from './categories.dto.js';
import { CategoriesService } from './categories.service.js';

const idPipe = new ZodPipe(z.uuid());

@Controller('categories')
export class CategoriesController {
  constructor(@Inject(CategoriesService) private readonly categories: CategoriesService) {}

  @Get()
  async list() {
    return { data: await this.categories.listPublic() };
  }
}

@Controller('admin/categories')
@UseGuards(SessionGuard)
export class AdminCategoriesController {
  constructor(@Inject(CategoriesService) private readonly categories: CategoriesService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  async list() {
    return { data: await this.categories.listAdmin() };
  }

  @Get(':id')
  @Header('Cache-Control', 'no-store')
  async get(@Param('id', idPipe) id: string) {
    return { data: await this.categories.get(id) };
  }

  @Post()
  async create(@Body(new ZodPipe(createCategorySchema)) body: CreateCategory, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const data = await this.categories.create(body, auditContext(req));
    res.setHeader('Location', `/api/v1/admin/categories/${data.id}`);
    return { data };
  }

  @Put(':id')
  async replace(@Param('id', idPipe) id: string, @Body(new ZodPipe(replaceCategorySchema)) body: ReplaceCategory, @Req() req: Request) {
    return { data: await this.categories.replace(id, body, auditContext(req)) };
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@Param('id', idPipe) id: string, @Req() req: Request) {
    await this.categories.remove(id, auditContext(req));
  }
}
