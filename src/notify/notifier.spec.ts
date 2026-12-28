import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Env } from '../config/env.js';
import { composeMail, Notifier, type WaitingNote } from './notifier.service.js';

const sendMail = vi.hoisted(() => vi.fn());
vi.mock('nodemailer', () => ({ createTransport: () => ({ sendMail }) }));

const note = (change: Partial<WaitingNote> = {}): WaitingNote => ({ name: 'Rio', body: 'Halo!', image: false, edited: false, ...change });
const env = { MAIL_USER: 'pengirim@example.test', MAIL_PASSWORD: 'x', NOTIFY_EMAIL: 'admin@example.test', WEB_ORIGIN: 'https://contoh.test' } as Env;

describe('composeMail', () => {
  it('berisi tulisannya dan alamat review, tanpa tulisan pengunjung di judul', () => {
    expect(composeMail([note({ image: true })], env.WEB_ORIGIN)).toEqual({
      subject: 'Ada catatan baru di Mading',
      text: 'Rio (ada gambar):\nHalo!\n\nReview di sini: https://contoh.test/admin/mading',
    });
    expect(composeMail([note({ name: '', edited: true })], env.WEB_ORIGIN).text).toContain('Anonim (diedit):');
  });

  it('memisah alamat di tulisan pengunjung supaya tidak menjadi tautan', () => {
    const { text } = composeMail([note({ body: 'Klik https://jahat.com/login atau a@b.id ya. Oke' })], env.WEB_ORIGIN);
    expect(text).toContain('Klik https: //jahat . com/login atau a @ b . id ya. Oke');
  });

  it('meringkas kalau catatannya banyak', () => {
    const { subject, text } = composeMail(Array.from({ length: 13 }, () => note()), env.WEB_ORIGIN);
    expect(subject).toBe('Ada 13 catatan baru di Mading');
    expect(text).toContain('Dan 3 catatan lagi.');
  });
});

describe('Notifier', () => {
  beforeEach(() => { vi.useFakeTimers(); sendMail.mockReset().mockResolvedValue({}); });
  afterEach(() => { vi.useRealTimers(); });

  it('mengirim yang pertama langsung, lalu menggabung yang berdekatan', async () => {
    const notifier = new Notifier(env);
    notifier.noteWaiting(note());
    await vi.advanceTimersByTimeAsync(1);
    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(sendMail.mock.calls[0]![0]).toMatchObject({ to: 'admin@example.test', subject: 'Ada catatan baru di Mading' });
    for (let i = 0; i < 5; i += 1) notifier.noteWaiting(note());
    await vi.advanceTimersByTimeAsync(9 * 60_000);
    expect(sendMail).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sendMail).toHaveBeenCalledTimes(2);
    expect(sendMail.mock.calls[1]![0]).toMatchObject({ subject: 'Ada 5 catatan baru di Mading' });
  });

  it('tidak melempar galat saat emailnya gagal, dan tetap mengirim yang berikutnya', async () => {
    sendMail.mockRejectedValueOnce(new Error('putus'));
    const notifier = new Notifier(env);
    notifier.noteWaiting(note());
    await vi.advanceTimersByTimeAsync(1);
    notifier.noteWaiting(note());
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(sendMail).toHaveBeenCalledTimes(2);
  });

  it('diam saja kalau emailnya belum diatur', async () => {
    new Notifier({ ...env, MAIL_PASSWORD: undefined }).noteWaiting(note());
    await vi.advanceTimersByTimeAsync(1);
    expect(sendMail).not.toHaveBeenCalled();
  });
});
