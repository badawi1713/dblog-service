import { Body, Controller, Delete, Get, Header, HttpCode, Inject, Param, Post, Put, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { auditContext } from '../audit/audit.service.js';
import { SessionGuard } from '../auth/session.guard.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { type CreateCourse, createCourseSchema, type ReplaceCourse, replaceCourseSchema } from './courses.dto.js';
import { CoursesService } from './courses.service.js';

const idPipe = new ZodPipe(z.uuid());

@Controller('admin/courses')
@UseGuards(SessionGuard)
export class AdminCoursesController {
  constructor(@Inject(CoursesService) private readonly courses: CoursesService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  async list() {
    return { data: await this.courses.list() };
  }

  @Get(':id')
  @Header('Cache-Control', 'no-store')
  async get(@Param('id', idPipe) id: string) {
    return { data: await this.courses.get(id) };
  }

  @Post()
  async create(@Body(new ZodPipe(createCourseSchema)) body: CreateCourse, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const data = await this.courses.create(body, auditContext(req));
    res.setHeader('Location', `/api/v1/admin/courses/${data.id}`);
    return { data };
  }

  @Put(':id')
  async replace(@Param('id', idPipe) id: string, @Body(new ZodPipe(replaceCourseSchema)) body: ReplaceCourse, @Req() req: Request) {
    return { data: await this.courses.replace(id, body, auditContext(req)) };
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@Param('id', idPipe) id: string, @Req() req: Request) {
    await this.courses.remove(id, auditContext(req));
  }
}
