import { Inject, Injectable, Logger, type OnApplicationShutdown } from '@nestjs/common';
import { createTransport } from 'nodemailer';
import { describeError } from '../common/error.filter.js';
import { ENV, type Env } from '../config/env.js';

export interface WaitingNote { name: string; body: string; image: boolean; edited: boolean }
export interface Mail { subject: string; text: string }
type Deliver = (mail: Mail) => Promise<unknown>;

/** Yang datang berdekatan digabung, supaya serangan ke papan tidak ikut membanjiri email admin. */
const GAP_MS = 10 * 60_000;
const MAX_LISTED = 10;

/** Aplikasi email mengubah alamat menjadi tautan. Tulisan pengunjung bisa berisi tautan jebakan, jadi alamatnya dipisah. */
const unlink = (text: string) => text.replace(/:\/\//g, ': //').replace(/(?<=[\p{L}\p{N}])([.@])(?=[\p{L}\p{N}])/gu, ' $1 ');

export function composeMail(notes: WaitingNote[], origin: string): Mail {
  const listed = notes.slice(0, MAX_LISTED).map(({ name, body, image, edited }) =>
    `${unlink(name) || 'Anonim'}${edited ? ' (diedit)' : ''}${image ? ' (ada gambar)' : ''}:\n${unlink(body)}`);
  const rest = notes.length - listed.length;
  return {
    // Tanpa tulisan pengunjung, karena judul inilah yang muncul di layar kunci HP.
    subject: notes.length === 1 ? 'Ada catatan baru di Mading' : `Ada ${notes.length} catatan baru di Mading`,
    text: [...listed, ...(rest > 0 ? [`Dan ${rest} catatan lagi.`] : []), `Review di sini: ${new URL('/admin/mading', origin).href}`].join('\n\n'),
  };
}

/** Null kalau emailnya belum diatur. Pengirimnya Gmail, jadi tidak perlu server email atau catatan DNS sendiri. */
export function mailerOf({ MAIL_USER: user, MAIL_PASSWORD: pass, NOTIFY_EMAIL: to }: Env): Deliver | null {
  if (!user || !pass || !to) return null;
  const transport = createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user, pass }, connectionTimeout: 15_000, greetingTimeout: 15_000, socketTimeout: 30_000 });
  return (mail) => transport.sendMail({ from: `db-log <${user}>`, to, ...mail });
}

@Injectable()
export class Notifier implements OnApplicationShutdown {
  private readonly logger = new Logger('Notifikasi');
  private readonly deliver: Deliver | null;
  private waiting: WaitingNote[] = [];
  private lastSent = -Infinity;
  private timer: NodeJS.Timeout | undefined;

  constructor(@Inject(ENV) private readonly env: Env) {
    this.deliver = mailerOf(env);
  }

  /** Tidak ditunggu dan tidak pernah gagal, jadi catatan pengunjung tetap tersimpan walau emailnya bermasalah. */
  noteWaiting(note: WaitingNote) {
    if (!this.deliver) return;
    this.waiting.push(note);
    this.timer ??= setTimeout(() => void this.flush(), Math.max(0, this.lastSent + GAP_MS - Date.now()));
    this.timer.unref();
  }

  onApplicationShutdown() {
    clearTimeout(this.timer);
  }

  private async flush() {
    this.timer = undefined;
    const notes = this.waiting;
    this.waiting = [];
    this.lastSent = Date.now();
    try {
      await this.deliver!(composeMail(notes, this.env.WEB_ORIGIN));
    } catch (error) {
      this.logger.error(`Email untuk ${notes.length} catatan tidak terkirim. ${describeError(error)}`);
    }
  }
}
