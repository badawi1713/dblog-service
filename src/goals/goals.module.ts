import { Module } from '@nestjs/common';
import { AdminGoalsController, GoalsController } from './goals.controller.js';
import { GoalCardService } from './goal-card.service.js';
import { MediaModule } from '../media/media.module.js';
import { GoalsService } from './goals.service.js';

@Module({ imports: [MediaModule], controllers: [GoalsController, AdminGoalsController], providers: [GoalsService, GoalCardService] })
export class GoalsModule {}
