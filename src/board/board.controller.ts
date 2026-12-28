import { randomBytes } from 'node:crypto';
import { Body, Controller, Delete, Get, Header, HttpCode, Inject, NotFoundException, Param, Post, Put, Query, Req, Res, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { auditContext } from '../audit/audit.service.js';
import { SessionGuard } from '../auth/session.guard.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { ENV, type Env } from '../config/env.js';
import { type AdminBoardQuery, adminBoardQuerySchema, type BoardQuery, boardQuerySchema, type EditNote, editNoteSchema, type NoteInput, noteSchema, type Review, reviewSchema } from './board.dto.js';
import { BoardService } from './board.service.js';
import { hashOwner, OWNER_COOKIE, ownerToken } from './owner.js';

const YEAR_MS = 365 * 86_400_000;
const idPipe = new ZodPipe(z.uuid());

/** Website mengecilkan fotonya dulu, jadi 2 MB lebih dari cukup. JSON biasa tetap diterima untuk catatan tanpa gambar. */
/** Batas untuk GIF. Foto tetap paling besar 2 MB, diperiksa di MediaService. */
const Picture = () => UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 6, fieldSize: 10_000 } }));
type Upload = { buffer: Buffer } | undefined;

function requireOwner(req: Request): string {
  const token = ownerToken(req);
  if (!token) throw new NotFoundException();
  return hashOwner(token);
}

@Controller('board/notes')
export class BoardController {
  constructor(@Inject(BoardService) private readonly board: BoardService, @Inject(ENV) private readonly env: Env) {}

  @Get()
  list(@Query(new ZodPipe(boardQuerySchema)) { page }: BoardQuery) {
    return this.board.listPublic(page);
  }

  @Get('mine')
  @Header('Cache-Control', 'no-store')
  async mine(@Req() req: Request) {
    const token = ownerToken(req);
    return { data: token ? await this.board.listOwn(hashOwner(token)) : [] };
  }

  @Post()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Picture()
  async submit(@Body(new ZodPipe(noteSchema)) body: NoteInput, @UploadedFile() file: Upload, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const token = ownerToken(req) ?? randomBytes(32).toString('base64url');
    const data = await this.board.submit(body, file?.buffer, hashOwner(token), auditContext(req));
    res.cookie(OWNER_COOKIE, token, { httpOnly: true, secure: this.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', maxAge: YEAR_MS });
    return { data };
  }

  @Put(':id')
  @Throttle({ default: { limit: 10, ttl: 3_600_000 } })
  @Picture()
  async edit(@Param('id', idPipe) id: string, @Body(new ZodPipe(editNoteSchema)) body: EditNote, @UploadedFile() file: Upload, @Req() req: Request) {
    return { data: await this.board.editOwn(id, body, file?.buffer, requireOwner(req), auditContext(req)) };
  }

  @Delete(':id')
  @HttpCode(204)
  @Throttle({ default: { limit: 10, ttl: 3_600_000 } })
  async remove(@Param('id', idPipe) id: string, @Req() req: Request) {
    await this.board.removeOwn(id, requireOwner(req), auditContext(req));
  }
}

@Controller('admin/board/notes')
@UseGuards(SessionGuard)
export class AdminBoardController {
  constructor(@Inject(BoardService) private readonly board: BoardService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  list(@Query(new ZodPipe(adminBoardQuerySchema)) query: AdminBoardQuery) {
    return this.board.listAdmin(query);
  }

  @Get(':id/history')
  @Header('Cache-Control', 'no-store')
  async history(@Param('id', idPipe) id: string) {
    return { data: await this.board.history(id) };
  }

  @Post()
  @Picture()
  async create(@Body(new ZodPipe(noteSchema)) body: NoteInput, @UploadedFile() file: Upload, @Req() req: Request) {
    return { data: await this.board.createAsAdmin(body, file?.buffer, auditContext(req)) };
  }

  @Put(':id/review')
  async review(@Param('id', idPipe) id: string, @Body(new ZodPipe(reviewSchema)) body: Review, @Req() req: Request) {
    return { data: await this.board.review(id, body, auditContext(req)) };
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@Param('id', idPipe) id: string, @Req() req: Request) {
    await this.board.removeAsAdmin(id, auditContext(req));
  }
}
