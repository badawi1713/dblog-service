import { Controller, Get, Inject, Param, Query } from '@nestjs/common';
import { z } from 'zod';
import { ZodPipe } from '../common/zod.pipe.js';
import { type PublicListQuery, publicListSchema } from './entries.dto.js';
import { EntriesRepository } from './entries.repository.js';
import { EntriesService } from './entries.service.js';

@Controller()
export class EntriesController {
  constructor(
    @Inject(EntriesService) private readonly entries: EntriesService,
    @Inject(EntriesRepository) private readonly repo: EntriesRepository,
  ) {}

  @Get('entries')
  list(@Query(new ZodPipe(publicListSchema)) query: PublicListQuery) {
    return this.entries.listPublic(query);
  }

  @Get('entries/:slug')
  async get(@Param('slug', new ZodPipe(z.string())) slug: string) {
    return { data: await this.entries.getPublic(slug) };
  }

  @Get('tags')
  async tags() {
    return { data: await this.repo.publicTags() };
  }

  @Get('archive-months')
  async months() {
    return { data: await this.repo.publicMonths() };
  }
}
