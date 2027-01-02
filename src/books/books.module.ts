import { Module } from '@nestjs/common';
import { MediaModule } from '../media/media.module.js';
import { AdminBooksController } from './books.controller.js';
import { BooksService } from './books.service.js';
import { ShelfController } from './shelf.controller.js';
import { ShelfService } from './shelf.service.js';

@Module({ imports: [MediaModule], controllers: [AdminBooksController, ShelfController], providers: [BooksService, ShelfService] })
export class BooksModule {}
