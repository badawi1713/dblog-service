import { Module } from '@nestjs/common';
import { AdminGoalsController, GoalsController } from './goals.controller.js';
import { GoalsService } from './goals.service.js';

@Module({ controllers: [GoalsController, AdminGoalsController], providers: [GoalsService] })
export class GoalsModule {}
