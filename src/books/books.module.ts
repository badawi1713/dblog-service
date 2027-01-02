import { Module } from '@nestjs/common';
import { AdminBooksController } from './books.controller.js';
import { BooksService } from './books.service.js';

@Module({ controllers: [AdminBooksController], providers: [BooksService] })
export class BooksModule {}
