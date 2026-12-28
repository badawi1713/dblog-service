import { loadEnv } from '../config/env.js';
import { mailerOf } from '../notify/notifier.service.js';

const deliver = mailerOf(loadEnv());
if (!deliver) {
  console.error('Email belum diatur. Isi MAIL_USER, MAIL_PASSWORD, dan NOTIFY_EMAIL dulu.');
  process.exit(1);
}
try {
  await deliver({ subject: 'Tes notifikasi db-log', text: 'Kalau email ini sampai, notifikasi Mading sudah siap.' });
  console.log('Email percobaan terkirim.');
} catch (error) {
  // Hanya kodenya, supaya balasan server email tidak ikut tercetak.
  console.error(`Email percobaan gagal: ${(error as { code?: string }).code ?? 'tidak diketahui'}. EAUTH berarti alamat atau sandi aplikasinya salah.`);
  process.exit(1);
}
