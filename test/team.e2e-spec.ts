import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { type Pokemon, PokedexService } from '../src/team/pokedex.service.js';
import { loginAsAdmin, ORIGIN, resetDatabase } from './admin.js';
import { createApp } from './create-app.js';

const MISSING = '01900000-0000-7000-8000-000000000000';
const fake = (number: number): Pokemon => ({ number, dex: number, name: `Uji ${number}`, types: ['fire', 'flying'], stats: [78, 84, 78, 109, 85, 100], genders: ['none'], sprite: 'data:image/png;base64,iVBORw==', sprite_female: null });
const shown = ({ genders: _genders, sprite_female: _female, ...rest }: Pokemon) => rest;

describe('tim Pokémon', () => {
  let app: NestExpressApplication;
  let cookie: string;
  type Method = 'get' | 'post' | 'put' | 'delete';
  const api = (method: Method, path: string) => request(app.getHttpServer())[method](`/api/v1${path}`);
  const admin = (method: Method, path: string) => api(method, `/admin${path}`).set('Origin', ORIGIN).set('Cookie', cookie);
  const add = (number: number, rest = {}) => admin('post', '/team').send({ number, ...rest });
  const order = async () => (await api('get', '/team').expect(200)).body.data.map((m: { number: number }) => m.number);

  beforeAll(async () => { app = await createApp(); });
  beforeEach(async () => {
    vi.spyOn(app.get(PokedexService), 'find').mockImplementation((number) => Promise.resolve(fake(number)));
    await resetDatabase(app);
    cookie = await loginAsAdmin(app);
  });
  afterEach(() => { vi.restoreAllMocks(); });
  afterAll(async () => { await app.close(); });

  it('menolak yang belum login', async () => {
    const paths: [Method, string][] = [['get', '/team'], ['post', '/team'], ['get', `/team/${MISSING}`], ['put', `/team/${MISSING}`], ['delete', `/team/${MISSING}`]];
    for (const [method, path] of paths) await api(method, `/admin${path}`).set('Origin', ORIGIN).expect(401);
  });

  it('menyimpan data Pokémonnya, dan tidak mengirim email admin ke pengunjung', async () => {
    await add(6, { nickname: ' Oren ', level: 72, reason: 'Teman sejak SD.' }).expect(201);
    const [member] = (await api('get', '/team').expect(200)).body.data;
    expect(member).toMatchObject({ ...shown(fake(6)), nickname: 'Oren', level: 72, gender: 'none', reason: 'Teman sejak SD.', position: 1 });
    expect(member).not.toHaveProperty('created_by');
    expect(member).not.toHaveProperty('updated_by');
  });

  it('memeriksa isian', async () => {
    for (const number of [0, 1026, 1.5, '6']) expect((await add(number as number).expect(422)).body.error.details.number).toBeDefined();
    for (const level of [0, 101]) expect((await add(6, { level }).expect(422)).body.error.details.level).toBeDefined();
    await add(6, { nickname: 'a'.repeat(25) }).expect(422);
    await api('get', '/pokedex/1026').expect(422);
    await api('get', '/pokedex/abc').expect(422);
  });

  it('gender mengikuti spesiesnya, dan betina memakai sprite-nya sendiri', async () => {
    const find = vi.spyOn(app.get(PokedexService), 'find');
    find.mockImplementation((number) => Promise.resolve({ ...fake(number), genders: ['male', 'female'], sprite_female: 'data:image/png;base64,iVBORwF=' }));
    for (const gender of [undefined, null, 'none', 'x']) expect((await add(25, { gender }).expect(422)).body.error.details.gender).toBeDefined();
    expect((await add(25, { gender: 'female' }).expect(201)).body.data).toMatchObject({ gender: 'female', sprite: 'data:image/png;base64,iVBORwF=' });
    expect((await add(25, { gender: 'male' }).expect(201)).body.data).toMatchObject({ gender: 'male', sprite: fake(25).sprite });
    // Spesies yang cuma punya satu gender tidak bisa diisi gender lain.
    find.mockImplementation((number) => Promise.resolve(fake(number)));
    expect((await add(81, { gender: 'male' }).expect(201)).body.data.gender).toBe('none');
  });

  it('mengambil tiap Pokémon sekali saja, lalu memakai simpanannya', async () => {
    vi.restoreAllMocks();
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1]);
    const answers: [string, () => Response][] = [
      ['/pokemon-species/25', () => Response.json({ gender_rate: 4, names: [{ name: 'Pikachu', language: { name: 'en' } }] })],
      ['/pokemon/25', () => Response.json({ types: [{ type: { name: 'electric' } }], stats: [35, 55, 40, 50, 50, 90].map((base_stat) => ({ base_stat })), sprites: { front_female: 'https://jahat.example/x.png' } })],
      ['/female/25.png', () => new Response(new Uint8Array([...png, 2]))],
      ['/pokemon/25.png', () => new Response(png)],
    ];
    const outside = vi.spyOn(globalThis, 'fetch').mockImplementation((url) => Promise.resolve(answers.find(([end]) => (url as string).endsWith(end))![1]()));
    const [one, two] = await Promise.all([api('get', '/pokedex/25').expect(200), api('get', '/pokedex/25').expect(200)]);
    expect(one.body.data).toMatchObject({ number: 25, name: 'Pikachu', genders: ['male', 'female'] });
    expect(one.body.data.sprite_female).not.toBe(one.body.data.sprite);
    expect(two.body).toEqual(one.body);
    expect(outside.mock.calls.filter(([url]) => !/^https:\/\/(pokeapi\.co|raw\.githubusercontent\.com)\//.test(url as string))).toEqual([]);
    outside.mockRejectedValue(new TypeError('fetch failed'));
    const image = await api('get', '/pokedex/25/sprite').expect(200).expect('Content-Type', /image\/png/);
    expect(Buffer.from(image.body)).toEqual(Buffer.from(png));
    // Yang gagal diistirahatkan dulu, jadi permintaan berikutnya tidak menghubungi PokeAPI lagi.
    await api('get', '/pokedex/26').expect(503);
    const calls = outside.mock.calls.length;
    await api('get', '/pokedex/26').expect(503);
    expect(outside.mock.calls).toHaveLength(calls);
  });

  it('mengenal bentuk regional dan shiny, dengan nomor dex spesies asalnya', async () => {
    vi.restoreAllMocks();
    const png = (last: number) => new Response(new Uint8Array([0x89, 0x50, 0x4e, 0x47, last]));
    const answers: [string, () => Response][] = [
      ['/pokemon-species/571', () => Response.json({ gender_rate: 1, names: [{ name: 'Zoroark', language: { name: 'en' } }] })],
      ['/pokemon/10239', () => Response.json({ types: ['normal', 'ghost'].map((name) => ({ type: { name } })), stats: [55, 100, 60, 125, 60, 110].map((base_stat) => ({ base_stat })), sprites: { front_female: 'ada' } })],
      // Disebut ada, tapi berkasnya hilang.
      ['female/10239.png', () => new Response('', { status: 404 })],
      ['/shiny/10239.png', () => png(2)],
      ['/pokemon/10239.png', () => png(1)],
    ];
    vi.spyOn(globalThis, 'fetch').mockImplementation((url) => Promise.resolve(answers.find(([end]) => (url as string).endsWith(end))![1]()));
    const plain = (await api('get', '/pokedex/10239').expect(200)).body.data;
    expect(plain).toMatchObject({ number: 10239, dex: 571, name: 'Hisuian Zoroark', types: ['normal', 'ghost'], sprite_female: null });
    const shiny = (await api('get', '/pokedex/30239').expect(200)).body.data;
    expect(shiny).toMatchObject({ number: 30239, dex: 571, name: 'Shiny Hisuian Zoroark' });
    expect(shiny.sprite).not.toBe(plain.sprite);
    // Yang kedua dari simpanan, dan isinya sama.
    expect((await api('get', '/pokedex/30239').expect(200)).body.data).toEqual(shiny);
    expect((await add(30239, { gender: 'female' }).expect(201)).body.data).toMatchObject({ number: 30239, dex: 571, sprite: shiny.sprite });
    expect((await api('get', '/team').expect(200)).body.data[0].dex).toBe(571);
    for (const wrong of [10093, 20000, 21026, 30093, 99999]) await api('get', `/pokedex/${wrong}`).expect(422);
  });

  it('paling banyak enam, juga saat ditambah bersamaan, dan mengisi tempat yang kosong', async () => {
    const results = await Promise.all([1, 2, 3, 4, 5, 6, 7].map((number) => add(number)));
    expect(results.map(({ status }) => status).toSorted((a, b) => a - b)).toEqual([201, 201, 201, 201, 201, 201, 422]);
    expect(results.find(({ status }) => status === 422)!.body.error.details.number[0]).toContain('penuh');
    const team = (await admin('get', '/team')).body.data;
    expect(team.map((m: { position: number }) => m.position)).toEqual([1, 2, 3, 4, 5, 6]);
    await admin('delete', `/team/${team[2].id}`).expect(204);
    await admin('delete', `/team/${team[2].id}`).expect(404);
    expect((await add(25).expect(201)).body.data.position).toBe(3);
  });

  it('bertukar tempat, dan menolak versi lama', async () => {
    const first = (await add(1)).body.data;
    await add(4);
    await add(7);
    const body = { number: 1, nickname: '', level: null, gender: null, reason: '', position: 3, updated_at: first.updated_at };
    await admin('put', `/team/${first.id}`).send(body).expect(200);
    expect(await order()).toEqual([7, 4, 1]);
    await admin('put', `/team/${first.id}`).send(body).expect(409);
    await admin('put', `/team/${first.id}`).send({ ...body, position: 7 }).expect(422);
  });

  it('memberi 503 saat PokeAPI mati, dan tim yang tersimpan tetap tampil', async () => {
    await add(1).expect(201);
    vi.restoreAllMocks();
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('fetch failed'));
    await add(4).expect(503);
    await api('get', '/pokedex').expect(503);
    expect(await order()).toEqual([1]);
  });
});
