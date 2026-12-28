import { Controller, Get, Inject, Param, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { ZodPipe } from '../common/zod.pipe.js';
import { CardService } from './card.service.js';
import { onThisDaySchema, type PublicListQuery, publicListSchema } from './entries.dto.js';
import { EntriesRepository } from './entries.repository.js';
import { EntriesService } from './entries.service.js';

@Controller()
export class EntriesController {
  constructor(
    @Inject(EntriesService) private readonly entries: EntriesService,
    @Inject(EntriesRepository) private readonly repo: EntriesRepository,
    @Inject(CardService) private readonly cards: CardService,
  ) {}

  @Get('entries')
  list(@Query(new ZodPipe(publicListSchema)) query: PublicListQuery) {
    return this.entries.listPublic(query);
  }

  @Get('entries/:slug')
  async get(@Param('slug', new ZodPipe(z.string())) slug: string) {
    return { data: await this.entries.getPublic(slug) };
  }

  /** Gambar pratinjau link. Hanya satu jam, supaya ikut hilang tidak lama setelah catatannya dijadikan privat. */
  @Get('entries/:slug/card')
  async card(@Param('slug', new ZodPipe(z.string())) slug: string, @Res() res: Response) {
    const image = await this.cards.card(await this.entries.getPublic(slug));
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.type('jpeg').send(image);
  }

  /** Dipisah dari isi catatannya, supaya halaman tetap terbuka walau bagian ini gagal. */
  @Get('entries/:slug/neighbors')
  async neighbors(@Param('slug', new ZodPipe(z.string())) slug: string) {
    return { data: await this.repo.neighbors(slug) };
  }

  @Get('on-this-day')
  async onThisDay(@Query(new ZodPipe(onThisDaySchema)) { date }: z.infer<typeof onThisDaySchema>) {
    return { data: await this.entries.onThisDay(date) };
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
