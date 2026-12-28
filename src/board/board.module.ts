import { Module } from '@nestjs/common';
import { MediaModule } from '../media/media.module.js';
import { NotifyModule } from '../notify/notify.module.js';
import { TeamModule } from '../team/team.module.js';
import { AdminBoardController, BoardController } from './board.controller.js';
import { BoardService } from './board.service.js';

@Module({ imports: [MediaModule, NotifyModule, TeamModule], controllers: [BoardController, AdminBoardController], providers: [BoardService] })
export class BoardModule {}
