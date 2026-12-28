/** Bentuk regional punya nomor sendiri di PokeAPI, dan memakai nomor National Dex spesies asalnya. Disalin dari PokeAPI 28 Desember 2026. */
export const REGIONAL: ReadonlyMap<number, { dex: number; name: string }> = new Map(([
  [10091, 19, 'Alolan Rattata'], [10092, 20, 'Alolan Raticate'], [10100, 26, 'Alolan Raichu'], [10101, 27, 'Alolan Sandshrew'], [10102, 28, 'Alolan Sandslash'],
  [10103, 37, 'Alolan Vulpix'], [10104, 38, 'Alolan Ninetales'], [10105, 50, 'Alolan Diglett'], [10106, 51, 'Alolan Dugtrio'], [10107, 52, 'Alolan Meowth'],
  [10108, 53, 'Alolan Persian'], [10109, 74, 'Alolan Geodude'], [10110, 75, 'Alolan Graveler'], [10111, 76, 'Alolan Golem'], [10112, 88, 'Alolan Grimer'],
  [10113, 89, 'Alolan Muk'], [10114, 103, 'Alolan Exeggutor'], [10115, 105, 'Alolan Marowak'], [10161, 52, 'Galarian Meowth'], [10162, 77, 'Galarian Ponyta'],
  [10163, 78, 'Galarian Rapidash'], [10164, 79, 'Galarian Slowpoke'], [10165, 80, 'Galarian Slowbro'], [10166, 83, "Galarian Farfetch’d"],
  [10167, 110, 'Galarian Weezing'], [10168, 122, 'Galarian Mr. Mime'], [10169, 144, 'Galarian Articuno'], [10170, 145, 'Galarian Zapdos'],
  [10171, 146, 'Galarian Moltres'], [10172, 199, 'Galarian Slowking'], [10173, 222, 'Galarian Corsola'], [10174, 263, 'Galarian Zigzagoon'],
  [10175, 264, 'Galarian Linoone'], [10176, 554, 'Galarian Darumaka'], [10177, 555, 'Galarian Darmanitan'], [10179, 562, 'Galarian Yamask'],
  [10180, 618, 'Galarian Stunfisk'], [10229, 58, 'Hisuian Growlithe'], [10230, 59, 'Hisuian Arcanine'], [10231, 100, 'Hisuian Voltorb'],
  [10232, 101, 'Hisuian Electrode'], [10233, 157, 'Hisuian Typhlosion'], [10234, 211, 'Hisuian Qwilfish'], [10235, 215, 'Hisuian Sneasel'],
  [10236, 503, 'Hisuian Samurott'], [10237, 549, 'Hisuian Lilligant'], [10238, 570, 'Hisuian Zorua'], [10239, 571, 'Hisuian Zoroark'], [10240, 628, 'Hisuian Braviary'],
  [10241, 705, 'Hisuian Sliggoo'], [10242, 706, 'Hisuian Goodra'], [10243, 713, 'Hisuian Avalugg'], [10244, 724, 'Hisuian Decidueye'],
  [10250, 128, 'Paldean Tauros (Combat)'], [10251, 128, 'Paldean Tauros (Blaze)'], [10252, 128, 'Paldean Tauros (Aqua)'], [10253, 194, 'Paldean Wooper'],
] as const).map(([number, dex, name]) => [number, { dex, name }]));

export const LAST_NUMBER = 1025;
/**
 * Versi shiny disimpan sebagai Pokémon tersendiri dengan nomor + 20000, misalnya 20025 untuk Pikachu shiny.
 * Jadi tim, Mading, dan isi Log cukup menyimpan satu nomor. Nilai yang sama ada di frontend/src/lib/pokemon.ts.
 */
export const SHINY = 20_000;
/** Nomor tanpa penanda shiny, seperti di PokeAPI. */
export const baseOf = (number: number) => (number > SHINY ? number - SHINY : number);
/** Nomor National Dex, juga untuk shiny dan bentuk regional. */
export const dexOf = (number: number) => REGIONAL.get(baseOf(number))?.dex ?? baseOf(number);
export const isPokemon = (number: number) => Number.isInteger(number) && ((baseOf(number) >= 1 && baseOf(number) <= LAST_NUMBER) || REGIONAL.has(baseOf(number)));
