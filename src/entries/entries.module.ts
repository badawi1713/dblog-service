import { Module } from '@nestjs/common';
import { MediaModule } from '../media/media.module.js';
import { TeamModule } from '../team/team.module.js';
import { AdminEntriesController } from './admin-entries.controller.js';
import { CardService } from './card.service.js';
import { EntriesController } from './entries.controller.js';
import { EntriesRepository } from './entries.repository.js';
import { EntriesService } from './entries.service.js';

@Module({
  imports: [MediaModule, TeamModule],
  controllers: [EntriesController, AdminEntriesController],
  providers: [EntriesService, EntriesRepository, CardService],
})
export class EntriesModule {}
