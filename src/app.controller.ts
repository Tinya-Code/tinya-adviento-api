import { Controller, Get } from '@nestjs/common';
import { AppService } from './app.service.js';
import { FirebaseService } from './firebase/firebase.service.js';

@Controller()
export class AppController {
  constructor(
    private readonly appService: AppService,
    private readonly firebaseService: FirebaseService,
  ) {}

  @Get()
  getHello(): string {
    return this.appService.getHello();
  }

  @Get('health')
  getHealth() {
    return {
      status: 'ok',
      firebase: this.firebaseService.getStatus(),
    };
  }
}
