import { Module } from '@nestjs/common';
import { AdminBoardController, BoardController } from './board.controller.js';
import { BoardService } from './board.service.js';

@Module({ controllers: [BoardController, AdminBoardController], providers: [BoardService] })
export class BoardModule {}
