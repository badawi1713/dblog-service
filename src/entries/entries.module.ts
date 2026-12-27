import { Module } from '@nestjs/common';
import { AdminEntriesController } from './admin-entries.controller.js';
import { EntriesController } from './entries.controller.js';
import { EntriesRepository } from './entries.repository.js';
import { EntriesService } from './entries.service.js';

@Module({
  controllers: [EntriesController, AdminEntriesController],
  providers: [EntriesService, EntriesRepository],
})
export class EntriesModule {}
