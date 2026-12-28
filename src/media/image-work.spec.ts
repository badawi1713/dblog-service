import sharp, { type Metadata } from 'sharp';
import { describe, expect, it } from 'vitest';
import { processImage, unpackedBytes } from './image-work.js';

const image = (over: Partial<Metadata>) => ({ format: 'jpeg', width: 8000, height: 5000, channels: 3, depth: 'uchar', ...over }) as Metadata;

describe('perkiraan memori gambar', () => {
  it('foto biasa hampir gratis, sedangkan yang harus dibuka utuh dihitung', () => {
    expect(unpackedBytes(image({}))).toBe(0);
    expect(unpackedBytes(image({ isProgressive: true }))).toBe(240_000_000);
    expect(unpackedBytes(image({ isProgressive: true, orientation: 6 }))).toBe(360_000_000);
    expect(unpackedBytes(image({ isProgressive: true, channels: 4 }))).toBe(320_000_000);
    expect(unpackedBytes(image({ format: 'webp' }))).toBe(160_000_000);
    expect(unpackedBytes(image({ format: 'png', isProgressive: true, depth: 'ushort', channels: 4 }))).toBe(640_000_000);
    expect(unpackedBytes(image({ format: 'svg', width: 1, height: 1 }))).toBe(Infinity);
  });
});

it('hanya pembaca JPEG, PNG, WebP, dan GIF yang aktif', async () => {
  const source = sharp({ create: { width: 4, height: 4, channels: 3, background: 'red' } });
  const read = async (file: Buffer) => (await sharp(file).metadata()).format;
  expect(await Promise.all([source.clone().jpeg(), source.clone().png(), source.clone().webp(), source.clone().gif()].map(async (i) => read(await i.toBuffer())))).toEqual(['jpeg', 'png', 'webp', 'gif']);
  await expect(read(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>'))).rejects.toThrow();
  await expect(read(await source.clone().tiff().toBuffer())).rejects.toThrow();
});

describe('antrean gambar', () => {
  it('bergantian, menolak saat penuh, dan jalan lagi setelah ada yang gagal', async () => {
    const order: string[] = [];
    let release!: () => void;
    const slow = processImage(2, () => new Promise<void>((done) => { order.push('a'); release = done; }));
    const broken = processImage(2, async () => { order.push('b'); throw new Error('rusak'); });
    await expect(processImage(2, async () => 1)).rejects.toMatchObject({ status: 503 });
    expect(order).toEqual(['a']);
    release();
    await slow;
    await expect(broken).rejects.toThrow('rusak');
    await expect(processImage(2, async () => 'c')).resolves.toBe('c');
    expect(order).toEqual(['a', 'b']);
  });
});
