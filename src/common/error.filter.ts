import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import { DrizzleQueryError } from 'drizzle-orm';
import type { Request, Response } from 'express';

const ERRORS: Record<number, [code: string, message: string]> = {
  400: ['BAD_REQUEST', 'Permintaan tidak bisa dibaca.'],
  401: ['UNAUTHENTICATED', 'Kamu perlu masuk dulu.'],
  403: ['FORBIDDEN', 'Permintaan ini tidak diizinkan.'],
  404: ['NOT_FOUND', 'Tidak ditemukan.'],
  409: ['CONFLICT', 'Data sudah berubah sejak dibuka.'],
  413: ['PAYLOAD_TOO_LARGE', 'Ukuran kiriman terlalu besar.'],
  415: ['UNSUPPORTED_MEDIA_TYPE', 'Jenis kiriman tidak didukung.'],
  422: ['VALIDATION_FAILED', 'Ada isian yang perlu diperbaiki.'],
  429: ['TOO_MANY_REQUESTS', 'Terlalu banyak percobaan. Coba lagi sebentar lagi.'],
  500: ['SERVER_ERROR', 'Terjadi kesalahan di server.'],
  503: ['SERVICE_UNAVAILABLE', 'Layanan sedang tidak tersedia.'],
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
