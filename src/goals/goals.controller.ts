import { Body, Controller, Delete, Get, Header, HttpCode, Inject, Param, Post, Put, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { auditContext } from '../audit/audit.service.js';
import { SessionGuard } from '../auth/session.guard.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { type AddSavings, addSavingsSchema, type CreateGoal, createGoalSchema, type ReplaceGoal, replaceGoalSchema } from './goals.dto.js';
import { GoalCardService } from './goal-card.service.js';
import { GoalsService } from './goals.service.js';

const idPipe = new ZodPipe(z.uuid());

@Controller('goals')
export class GoalsController {
  constructor(@Inject(GoalsService) private readonly goals: GoalsService, @Inject(GoalCardService) private readonly cards: GoalCardService) {}

  @Get()
  async list() {
    return { data: await this.goals.listPublic() };
  }

  /** Gambar pratinjau link. Hanya satu jam, supaya ikut hilang tidak lama setelah targetnya disembunyikan. */
  @Get(':id/card')
  async card(@Param('id', idPipe) id: string, @Res() res: Response) {
    const image = await this.cards.card(await this.goals.getPublic(id));
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.type('jpeg').send(image);
  }
}

@Controller('admin/goals')
@UseGuards(SessionGuard)
export class AdminGoalsController {
  constructor(@Inject(GoalsService) private readonly goals: GoalsService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  async list() {
    return { data: await this.goals.list() };
  }

  @Get(':id')
  @Header('Cache-Control', 'no-store')
  async get(@Param('id', idPipe) id: string) {
    return { data: await this.goals.get(id) };
  }

  @Post()
  async create(@Body(new ZodPipe(createGoalSchema)) body: CreateGoal, @Req() req: Request) {
    return { data: await this.goals.create(body, auditContext(req)) };
  }

  @Put(':id')
  async replace(@Param('id', idPipe) id: string, @Body(new ZodPipe(replaceGoalSchema)) body: ReplaceGoal, @Req() req: Request) {
    return { data: await this.goals.replace(id, body, auditContext(req)) };
  }

  @Post(':id/savings')
  @HttpCode(200)
  async addSavings(@Param('id', idPipe) id: string, @Body(new ZodPipe(addSavingsSchema)) body: AddSavings, @Req() req: Request) {
    return { data: await this.goals.addSavings(id, body, auditContext(req)) };
  }

  @Delete(':id/savings/:savingsId')
  async removeSavings(@Param('id', idPipe) id: string, @Param('savingsId', idPipe) savingsId: string, @Req() req: Request) {
    return { data: await this.goals.removeSavings(id, savingsId, auditContext(req)) };
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@Param('id', idPipe) id: string, @Req() req: Request) {
    await this.goals.remove(id, auditContext(req));
  }
}
