import { Controller, Get, Inject, Module } from '@nestjs/common';
import { VisitorsService } from './visitors.service.js';

@Controller('visitors')
export class VisitorsController {
  constructor(@Inject(VisitorsService) private readonly visitors: VisitorsService) {}

  @Get()
  async stats() {
    return { data: await this.visitors.stats() };
  }
}

@Module({ controllers: [VisitorsController], providers: [VisitorsService] })
export class VisitorsModule {}
