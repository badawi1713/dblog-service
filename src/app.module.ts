import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { ActivityModule } from './audit/activity.module.js';
import { AuthModule } from './auth/auth.module.js';
import { OriginGuard } from './auth/origin.guard.js';
import { BoardModule } from './board/board.module.js';
import { BooksModule } from './books/books.module.js';
import { CoursesModule } from './courses/courses.module.js';
import { CategoriesModule } from './categories/categories.module.js';
import { ErrorFilter } from './common/error.filter.js';
import { DailyHoursModule } from './daily-hours/daily-hours.module.js';
import { DatabaseModule } from './database/database.module.js';
import { EntriesModule } from './entries/entries.module.js';
import { EventsModule } from './events/events.module.js';
import { FeedbackModule } from './feedback/feedback.module.js';
import { GoalsModule } from './goals/goals.module.js';
import { GymModule } from './gym/gym.module.js';
import { HealthController } from './health/health.controller.js';
import { MediaModule } from './media/media.module.js';
import { PortfolioModule } from './portfolio/portfolio.module.js';
import { RecapModule } from './recap/recap.module.js';
import { TeamModule } from './team/team.module.js';
import { VisitorsModule } from './visitors/visitors.module.js';
import { WeatherModule } from './weather/weather.module.js';

@Module({
  imports: [
    // Satu kunjungan beranda memakai 10 permintaan baca, jadi batas umumnya longgar. Login punya batas sendiri.
    ThrottlerModule.forRoot({ throttlers: [{ ttl: 60_000, limit: 300 }] }),
    DatabaseModule,
    AuthModule,
    CategoriesModule,
    BooksModule,
    CoursesModule,
    EntriesModule,
    MediaModule,
    PortfolioModule,
    DailyHoursModule,
    WeatherModule,
    RecapModule,
    GymModule,
    VisitorsModule,
    EventsModule,
    GoalsModule,
    BoardModule,
    FeedbackModule,
    TeamModule,
    ActivityModule,
  ],
  controllers: [HealthController],
  providers: [
    { provide: APP_FILTER, useClass: ErrorFilter },
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: OriginGuard },
  ],
})
export class AppModule {}
