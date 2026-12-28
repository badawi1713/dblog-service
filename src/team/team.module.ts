import { Module } from '@nestjs/common';
import { PokedexService } from './pokedex.service.js';
import { AdminTeamController, PokedexController, TeamController } from './team.controller.js';
import { TeamService } from './team.service.js';

/** Tim Pokémon pemilik, dan Pokédex yang juga dipakai Mading dan editor Log. */
@Module({ controllers: [TeamController, PokedexController, AdminTeamController], providers: [PokedexService, TeamService], exports: [PokedexService] })
export class TeamModule {}
