import { Body, Controller, Delete, Get, Header, HttpCode, Inject, Param, Post, Put, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { auditContext } from '../audit/audit.service.js';
import { SessionGuard } from '../auth/session.guard.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { ExperiencesService } from './experiences.service.js';
import {
  type CreateExperience, createExperienceSchema, type CreateProject, createProjectSchema, type ProfileInput, profileSchema,
  type ReplaceExperience, replaceExperienceSchema, type ReplaceProject, replaceProjectSchema,
} from './portfolio.dto.js';
import { ProfileService } from './profile.service.js';
import { ProjectsService } from './projects.service.js';

const idPipe = new ZodPipe(z.uuid());

@Controller('admin/profile')
@UseGuards(SessionGuard)
export class AdminProfileController {
  constructor(@Inject(ProfileService) private readonly profile: ProfileService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  async get() {
    return { data: await this.profile.get() };
  }

  @Put()
  async save(@Body(new ZodPipe(profileSchema)) body: ProfileInput, @Req() req: Request) {
    return { data: await this.profile.save(body, auditContext(req)) };
  }
}

@Controller('admin/projects')
@UseGuards(SessionGuard)
export class AdminProjectsController {
  constructor(@Inject(ProjectsService) private readonly projects: ProjectsService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  async list() {
    return { data: await this.projects.listAdmin() };
  }

  @Get(':id')
  @Header('Cache-Control', 'no-store')
  async get(@Param('id', idPipe) id: string) {
    return { data: await this.projects.getAdmin(id) };
  }

  @Post()
  async create(@Body(new ZodPipe(createProjectSchema)) body: CreateProject, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const data = await this.projects.create(body, auditContext(req));
    res.setHeader('Location', `/api/v1/admin/projects/${data.id}`);
    return { data };
  }

  @Put(':id')
  async replace(@Param('id', idPipe) id: string, @Body(new ZodPipe(replaceProjectSchema)) body: ReplaceProject, @Req() req: Request) {
    return { data: await this.projects.replace(id, body, auditContext(req)) };
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@Param('id', idPipe) id: string, @Req() req: Request) {
    await this.projects.remove(id, auditContext(req));
  }
}

@Controller('admin/experiences')
@UseGuards(SessionGuard)
export class AdminExperiencesController {
  constructor(@Inject(ExperiencesService) private readonly experiences: ExperiencesService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  async list() {
    return { data: await this.experiences.list() };
  }

  @Get(':id')
  @Header('Cache-Control', 'no-store')
  async get(@Param('id', idPipe) id: string) {
    return { data: await this.experiences.get(id) };
  }

  @Post()
  async create(@Body(new ZodPipe(createExperienceSchema)) body: CreateExperience, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const data = await this.experiences.create(body, auditContext(req));
    res.setHeader('Location', `/api/v1/admin/experiences/${data.id}`);
    return { data };
  }

  @Put(':id')
  async replace(@Param('id', idPipe) id: string, @Body(new ZodPipe(replaceExperienceSchema)) body: ReplaceExperience, @Req() req: Request) {
    return { data: await this.experiences.replace(id, body, auditContext(req)) };
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@Param('id', idPipe) id: string, @Req() req: Request) {
    await this.experiences.remove(id, auditContext(req));
  }
}
