import { Body, Controller, Get, Header, HttpCode, Inject, Post, Req, Res, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { CookieOptions, Request, Response } from 'express';
import { z } from 'zod';
import { auditContext } from '../audit/audit.service.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { ENV, type Env } from '../config/env.js';
import { AuthService, type Credentials, LOCKOUT_SECONDS, SESSION_HOURS } from './auth.service.js';
import { CurrentUser, SESSION_COOKIE, SessionGuard, sessionToken } from './session.guard.js';

const loginSchema = z.object({
  email: z.email('Tulis email yang lengkap.').max(254, 'Emailnya kepanjangan.'),
  password: z.string().min(1, 'Password-nya belum diisi.').max(200, 'Password-nya maksimal 200 karakter.'),
  code: z.string().regex(/^\d{6}$/, 'Kodenya 6 angka.'),
});

@Controller('auth')
export class AuthController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  @Post('login')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async login(
    @Body(new ZodPipe(loginSchema)) body: Credentials,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    try {
      const { token, user } = await this.auth.login(body, auditContext(req));
      res.cookie(SESSION_COOKIE, token, { ...this.cookie(), maxAge: SESSION_HOURS * 3_600_000 });
      return { data: user };
    } catch (error) {
      if ((error as { status?: number }).status === 429) res.setHeader('Retry-After', LOCKOUT_SECONDS);
      throw error;
    }
  }

  @Post('logout')
  @HttpCode(204)
  @UseGuards(SessionGuard)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.auth.logout(sessionToken(req)!, auditContext(req));
    res.clearCookie(SESSION_COOKIE, this.cookie());
  }

  @Get('me')
  @Header('Cache-Control', 'no-store')
  @UseGuards(SessionGuard)
  me(@CurrentUser() user: { id: string; email: string }) {
    return { data: user };
  }

  private cookie(): CookieOptions {
    return { httpOnly: true, secure: this.env.NODE_ENV === 'production', sameSite: 'lax', path: '/' };
  }
}
