import { Controller, Get, Inject, Param } from '@nestjs/common';
import { z } from 'zod';
import { ZodPipe } from '../common/zod.pipe.js';
import { ExperiencesService } from './experiences.service.js';
import { ProfileService } from './profile.service.js';
import { ProjectsService } from './projects.service.js';

@Controller()
export class PortfolioController {
  constructor(
    @Inject(ProfileService) private readonly profile: ProfileService,
    @Inject(ProjectsService) private readonly projects: ProjectsService,
    @Inject(ExperiencesService) private readonly experiences: ExperiencesService,
  ) {}

  @Get('profile')
  async getProfile() {
    return { data: await this.profile.getPublic() };
  }

  @Get('projects')
  async listProjects() {
    return { data: await this.projects.listPublic() };
  }

  @Get('projects/:slug')
  async getProject(@Param('slug', new ZodPipe(z.string())) slug: string) {
    return { data: await this.projects.getPublic(slug) };
  }

  @Get('experiences')
  async listExperiences() {
    return { data: await this.experiences.listPublic() };
  }
}
