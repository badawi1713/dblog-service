import { Module } from '@nestjs/common';
import { AdminCoursesController } from './courses.controller.js';
import { CoursesService } from './courses.service.js';

@Module({ controllers: [AdminCoursesController], providers: [CoursesService] })
export class CoursesModule {}
