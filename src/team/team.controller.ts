import { Body, Controller, Delete, Get, Header, HttpCode, Inject, Param, Post, Put, Req, Res, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { auditContext } from '../audit/audit.service.js';
import { SessionGuard } from '../auth/session.guard.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { PokedexService } from './pokedex.service.js';
import { type CreateMember, createMemberSchema, pokemonNumber, type ReplaceMember, replaceMemberSchema } from './team.dto.js';
import { TeamService } from './team.service.js';

const idPipe = new ZodPipe(z.uuid());

@Controller('team')
export class TeamController {
  constructor(@Inject(TeamService) private readonly team: TeamService) {}

  @Get()
  async list() {
    return { data: await this.team.listPublic() };
  }
}

const numberPipe = new ZodPipe(z.string().regex(/^\d{1,4}$/).transform(Number).pipe(pokemonNumber));

/** Terbuka untuk pengunjung, karena form Mading memakainya. Tiap nomor hanya sekali diambil dari PokeAPI, jadi paling banyak 1025 kali. */
@Controller('pokedex')
export class PokedexController {
  constructor(@Inject(PokedexService) private readonly pokedex: PokedexService) {}

  @Get()
  @Header('Cache-Control', 'public, max-age=3600')
  async list() {
    return { data: await this.pokedex.list() };
  }

  @Get(':number')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  async find(@Param('number', numberPipe) number: number) {
    return { data: await this.pokedex.find(number) };
  }

  @Get(':number/sprite')
  async sprite(@Param('number', numberPipe) number: number, @Res() res: Response) {
    const { sprite } = await this.pokedex.find(number);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.type('png').send(Buffer.from(sprite.slice(sprite.indexOf(',') + 1), 'base64'));
  }
}

@Controller('admin/team')
@UseGuards(SessionGuard)
export class AdminTeamController {
  constructor(@Inject(TeamService) private readonly team: TeamService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  async list() {
    return { data: await this.team.list() };
  }

  @Get(':id')
  @Header('Cache-Control', 'no-store')
  async get(@Param('id', idPipe) id: string) {
    return { data: await this.team.get(id) };
  }

  @Post()
  async create(@Body(new ZodPipe(createMemberSchema)) body: CreateMember, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const data = await this.team.create(body, auditContext(req));
    res.setHeader('Location', `/api/v1/admin/team/${data.id}`);
    return { data };
  }

  @Put(':id')
  async replace(@Param('id', idPipe) id: string, @Body(new ZodPipe(replaceMemberSchema)) body: ReplaceMember, @Req() req: Request) {
    return { data: await this.team.replace(id, body, auditContext(req)) };
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@Param('id', idPipe) id: string, @Req() req: Request) {
    await this.team.remove(id, auditContext(req));
  }
}
