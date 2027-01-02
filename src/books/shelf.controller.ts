import { Controller, Get, Inject, Param, Res } from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { ZodPipe } from '../common/zod.pipe.js';
import { ShelfService } from './shelf.service.js';

const yearPipe = new ZodPipe(z.string().regex(/^\d{4}$/).transform(Number));

@Controller('bookshelf')
export class ShelfController {
  constructor(@Inject(ShelfService) private readonly shelf: ShelfService) {}

  @Get()
  async years() {
    return { data: await this.shelf.years() };
  }

  /** Gambar pratinjau link. Hanya satu jam, supaya ikut berubah tidak lama setelah catatannya dijadikan privat. */
  @Get(':year/card')
  async card(@Param('year', yearPipe) year: number, @Res() res: Response) {
    const image = await this.shelf.card(year);
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.type('jpeg').send(image);
  }
}
