import { Module } from '@nestjs/common';
import { MediaModule } from '../media/media.module.js';
import { AdminBoardController, BoardController } from './board.controller.js';
import { BoardService } from './board.service.js';

@Module({ imports: [MediaModule], controllers: [BoardController, AdminBoardController], providers: [BoardService] })
export class BoardModule {}
