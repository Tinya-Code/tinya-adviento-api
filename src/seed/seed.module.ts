import { Module } from '@nestjs/common';
import { SuperModule } from '../super/super.module.js';
import { SeedService } from './seed.service.js';

@Module({
  imports: [SuperModule],
  providers: [SeedService],
})
export class SeedModule {}
