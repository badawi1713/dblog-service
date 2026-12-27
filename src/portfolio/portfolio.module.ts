import { Module } from '@nestjs/common';
import { AdminExperiencesController, AdminProfileController, AdminProjectsController } from './admin-portfolio.controller.js';
import { ExperiencesService } from './experiences.service.js';
import { PortfolioController } from './portfolio.controller.js';
import { ProfileService } from './profile.service.js';
import { ProjectsService } from './projects.service.js';

@Module({
  controllers: [PortfolioController, AdminProfileController, AdminProjectsController, AdminExperiencesController],
  providers: [ProfileService, ProjectsService, ExperiencesService],
})
export class PortfolioModule {}
