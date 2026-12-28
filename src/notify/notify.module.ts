import { Module } from '@nestjs/common';
import { Notifier } from './notifier.service.js';

@Module({ providers: [Notifier], exports: [Notifier] })
export class NotifyModule {}
