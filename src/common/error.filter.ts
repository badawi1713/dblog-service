import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import { DrizzleQueryError } from 'drizzle-orm';
import type { Request, Response } from 'express';

const ERRORS: Record<number, [code: string, message: string]> = {
  400: ['BAD_REQUEST', 'Datanya nggak bisa dibaca. Muat ulang halamannya, lalu coba lagi.'],
  401: ['UNAUTHENTICATED', 'Login dulu, ya.'],
  403: ['FORBIDDEN', 'Permintaannya ditolak. Muat ulang halamannya, lalu coba lagi.'],
  404: ['NOT_FOUND', 'Datanya nggak ketemu. Mungkin sudah dihapus.'],
  409: ['CONFLICT', 'Datanya sudah berubah sejak kamu buka. Muat ulang halamannya dulu.'],
  413: ['PAYLOAD_TOO_LARGE', 'Ukurannya kebesaran. Kecilkan dulu, lalu coba lagi.'],
  415: ['UNSUPPORTED_MEDIA_TYPE', 'Jenis datanya belum didukung.'],
  422: ['VALIDATION_FAILED', 'Belum tersimpan. Cek isian yang ditandai merah.'],
  429: ['TOO_MANY_REQUESTS', 'Kebanyakan percobaan. Tunggu satu menit, lalu coba lagi.'],
  500: ['SERVER_ERROR', 'Servernya lagi bermasalah. Tunggu sebentar, lalu coba lagi.'],
  503: ['SERVICE_UNAVAILABLE', 'Servernya lagi nggak bisa dipakai. Tunggu sebentar, lalu coba lagi.'],
};

/** Rincian per isian. Hanya nilai dari kelas ini yang dikirim apa adanya ke klien. */
export class DetailedException extends HttpException {
  constructor(status: number, readonly details: Record<string, string[]>) {
    super('detailed', status);
  }
}

/**
 * Pesan galat database memuat nilai query, termasuk isi catatan privat dan hash kata sandi.
 * Yang ditulis ke log hanya teks SQL berparameter dan kode PostgreSQL.
 */
export function describeError(error: unknown): string {
  if (error instanceof DrizzleQueryError) return `Query gagal (${codeOf(error.cause)}): ${error.query}`;
  if (error instanceof Error && 'severity' in error) return `Galat PostgreSQL (${codeOf(error)})`;
  return error instanceof Error ? (error.stack ?? error.message) : 'Galat tanpa keterangan';
}

function codeOf(error: unknown): string {
  const code = (error as { code?: unknown } | undefined)?.code;
  return typeof code === 'string' ? code : 'tanpa kode';
}

@Catch()
export class ErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger('HTTP');

  catch(error: unknown, host: ArgumentsHost) {
    const req = host.switchToHttp().getRequest<Request>();
    const res = host.switchToHttp().getResponse<Response>();
    const status = this.statusOf(error);
    const [code, message] = ERRORS[status] ?? ERRORS[500]!;
    if (status >= 500) {
      this.logger.error(describeError(error), `request_id=${req.requestId}`);
    }
    if (res.headersSent) return res.end();
    return res.status(status).json({
      error: {
        code,
        message,
        details: error instanceof DetailedException ? error.details : {},
        request_id: req.requestId,
      },
    });
  }

  private statusOf(error: unknown): number {
    if (error instanceof HttpException) return error.getStatus();
    // Galat dari body parser Express membawa status sendiri, misalnya 413.
    const status = (error as { status?: unknown } | null)?.status;
    return typeof status === 'number' && status >= 400 && status < 500 ? status : 500;
  }
}
