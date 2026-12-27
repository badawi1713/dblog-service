import { Controller, Get, Inject, Module } from '@nestjs/common';
import { WeatherService } from './weather.service.js';

@Controller('weather')
export class WeatherController {
  constructor(@Inject(WeatherService) private readonly weather: WeatherService) {}

  @Get()
  async current() {
    return { data: await this.weather.current() };
  }
}

@Module({ controllers: [WeatherController], providers: [WeatherService] })
export class WeatherModule {}
