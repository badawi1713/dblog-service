import { createHash, randomBytes } from 'node:crypto';
import { HttpException, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { hash, verify as verifyHash } from 'argon2';
import { and, eq, gt, inArray, isNull, lt, ne, or, sql } from 'drizzle-orm';
import { verify as verifyTotp } from 'otplib';
import { type AuditContext, AuditService } from '../audit/audit.service.js';
import { DetailedException } from '../common/error.filter.js';
import { ENV, type Env } from '../config/env.js';
import { DB, type Database } from '../database/database.module.js';
import { loginAttempts, sessions, users } from '../database/schema.js';
import { networkOf } from './network.js';
import { decryptSecret } from './totp.crypto.js';

export const MAX_ATTEMPTS = 5;
export const LOCKOUT_SECONDS = 60;
export const SESSION_HOURS = 12;
const IDLE_MINUTES = 30;
const MAX_TOTP_ATTEMPTS = 10;
const TOTP_LOCKOUT_SECONDS = 900;

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

const totpKey = (userId: string) => sha256(`totp:${userId}`);

export interface Credentials {
  email: string;
  password: string;
  code: string;
}

@Injectable()
export class AuthService {
  // Dipakai saat email tidak terdaftar, supaya lama jawabannya sama dengan email yang ada.
  private readonly dummyHash = hash(randomBytes(16).toString('hex'));

  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(ENV) private readonly env: Env,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async login({ email, password, code }: Credentials, ctx: AuditContext) {
    // Per email dan jaringan, supaya orang lain tidak bisa mengunci pemilik akun dengan sengaja salah login.
    const loginKey = sha256(`login:${email.toLowerCase()}:${networkOf(ctx.ip)}`);
    if (await this.isLocked(loginKey, MAX_ATTEMPTS, LOCKOUT_SECONDS)) {
      throw new HttpException('locked', 429);
    }

    const user = await this.db.query.users.findFirst({
      where: and(eq(sql`lower(${users.email})`, email.toLowerCase()), isNull(users.deletedAt)),
    });
    const passwordOk = await verifyHash(user?.passwordHash ?? (await this.dummyHash), password);
    if (!user || !passwordOk || !(await this.checkTotp(user, code))) {
      await this.audit.record(ctx, 'login_failed', { type: 'user', id: user?.id ?? null });
      throw new UnauthorizedException();
    }

    const token = randomBytes(32).toString('base64url');
    await this.db.transaction(async (tx) => {
      await tx.delete(loginAttempts).where(or(
        inArray(loginAttempts.key, [loginKey, totpKey(user.id)]),
        lt(loginAttempts.updatedAt, sql`now() - interval '1 day'`),
      ));
      await tx.delete(sessions).where(lt(sessions.expiresAt, sql`now()`));
      await tx.insert(sessions).values({
        userId: user.id,
        tokenHash: sha256(token),
        expiresAt: sql`now() + make_interval(hours => ${SESSION_HOURS})`,
      });
      await this.audit.record({ ...ctx, actorId: user.id }, 'login', { type: 'user', id: user.id }, {}, tx);
    });
    return { token, user: { id: user.id, email: user.email } };
  }

  async logout(token: string, ctx: AuditContext) {
    await this.db.delete(sessions).where(eq(sessions.tokenHash, sha256(token)));
    await this.audit.record(ctx, 'logout', { type: 'user', id: ctx.actorId });
  }

  /**
   * Sesi saja tidak cukup: password lama dan kode 2FA diminta lagi, supaya orang yang memegang perangkatmu tidak bisa mengambil alih akun.
   * Pesan galatnya sama untuk password dan kode yang salah, supaya tidak ketahuan mana yang benar.
   */
  async changePassword(userId: string, token: string, input: { current: string; next: string; code: string }, ctx: AuditContext) {
    const key = sha256(`password:${userId}`);
    if (await this.isLocked(key, MAX_ATTEMPTS, LOCKOUT_SECONDS)) throw new HttpException('locked', 429);
    const user = await this.db.query.users.findFirst({ where: and(eq(users.id, userId), isNull(users.deletedAt)) });
    if (!user || !(await verifyHash(user.passwordHash, input.current)) || !(await this.checkTotp(user, input.code))) {
      await this.audit.record(ctx, 'password_change_failed', { type: 'user', id: userId });
      throw new DetailedException(422, { current_password: ['Password lama atau kodenya nggak cocok. Kalau kodenya sudah dipakai, tunggu kode berikutnya.'] });
    }
    const passwordHash = await hash(input.next);
    await this.db.transaction(async (tx) => {
      // Hash lama ikut jadi syarat, jadi dua penggantian yang bersamaan tidak saling menimpa.
      const changed = await tx.update(users).set({ passwordHash, updatedAt: sql`now()` })
        .where(and(eq(users.id, userId), eq(users.passwordHash, user.passwordHash))).returning({ id: users.id });
      if (changed.length === 0) throw new HttpException('changed', 409);
      await tx.delete(sessions).where(and(eq(sessions.userId, userId), ne(sessions.tokenHash, sha256(token))));
      await tx.delete(loginAttempts).where(inArray(loginAttempts.key, [key, totpKey(userId)]));
      await this.audit.record(ctx, 'password_changed', { type: 'user', id: userId }, {}, tx);
    });
  }

  /** Satu UPDATE sekaligus memeriksa dan memperpanjang sesi, jadi tidak ada celah di antara keduanya. */
  async resolveSession(token: string) {
    const [row] = await this.db
      .update(sessions)
      .set({ lastSeenAt: sql`now()` })
      .from(users)
      .where(and(
        eq(sessions.tokenHash, sha256(token)),
        eq(users.id, sessions.userId),
        isNull(users.deletedAt),
        gt(sessions.expiresAt, sql`now()`),
        gt(sessions.lastSeenAt, sql`now() - make_interval(mins => ${IDLE_MINUTES})`),
      ))
      .returning({ id: users.id, email: users.email });
    return row ?? null;
  }

  /**
   * Menghitung percobaan sebelum isiannya diperiksa. INSERT ... ON CONFLICT bersifat atomik,
   * jadi banyak permintaan serentak tetap dihitung satu per satu.
   */
  private async isLocked(key: string, max: number, lockSeconds: number): Promise<boolean> {
    const { rows } = await this.db.execute<{ failed: number }>(sql`
      insert into login_attempts as a (key, failed) values (${key}, 1)
      on conflict (key) do update set
        failed = case
          when a.locked_until <= now() or a.updated_at < now() - interval '15 minutes' then 1
          else a.failed + 1
        end,
        locked_until = case
          when a.locked_until <= now() or a.updated_at < now() - interval '15 minutes' then null
          when a.failed + 1 >= ${max}::int then coalesce(a.locked_until, now() + make_interval(secs => ${lockSeconds}))
        end,
        updated_at = now()
      returning failed`);
    return rows[0]!.failed > max;
  }

  /**
   * Batas ini berlaku untuk semua jaringan, tetapi baru dihitung setelah kata sandinya benar.
   * Penebak kode dari banyak IP tertahan, sedangkan orang tanpa kata sandi tidak bisa memicunya.
   */
  private async checkTotp(user: typeof users.$inferSelect, code: string) {
    if (await this.isLocked(totpKey(user.id), MAX_TOTP_ATTEMPTS, TOTP_LOCKOUT_SECONDS)) return false;
    return this.consumeTotp(user, code);
  }

  private async consumeTotp(user: typeof users.$inferSelect, code: string): Promise<boolean> {
    const secret = decryptSecret(user.totpSecret, this.env.TOTP_ENCRYPTION_KEY);
    const result = await verifyTotp({ secret, token: code, epochTolerance: 30 });
    if (!result.valid || !('timeStep' in result)) return false;
    // Hanya berhasil kalau langkah waktu ini belum pernah dipakai.
    const used = await this.db
      .update(users)
      .set({ totpLastStep: result.timeStep })
      .where(and(eq(users.id, user.id), lt(users.totpLastStep, result.timeStep)))
      .returning({ id: users.id });
    return used.length === 1;
  }
}
