import { Test, TestingModule } from '@nestjs/testing';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { FirebaseService } from './firebase/firebase.service.js';

describe('AppController', () => {
  let appController: AppController;

  beforeEach(async () => {
    const app: TestingModule = await Test.createTestingModule({
      controllers: [AppController],
      providers: [
        AppService,
        {
          provide: FirebaseService,
          useValue: {
            getStatus: () => ({ configured: false, error: 'not configured' }),
          },
        },
      ],
    }).compile();

    appController = app.get<AppController>(AppController);
  });

  describe('root', () => {
    it('should return "Hello World!"', () => {
      expect(appController.getHello()).toBe('Hello World!');
    });
  });

  describe('health', () => {
    it('should report ok status and firebase state', () => {
      expect(appController.getHealth()).toEqual({
        status: 'ok',
        firebase: { configured: false, error: 'not configured' },
      });
    });
  });
});
