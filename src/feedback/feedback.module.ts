import { Module } from '@nestjs/common';
import { AdminFeedbackController, FeedbackController } from './feedback.controller.js';
import { FeedbackService } from './feedback.service.js';

@Module({ controllers: [FeedbackController, AdminFeedbackController], providers: [FeedbackService] })
export class FeedbackModule {}
