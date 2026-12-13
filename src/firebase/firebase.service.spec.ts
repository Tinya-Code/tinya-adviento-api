import { ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { describe, expect, it } from 'vitest';
import { FirebaseService } from './firebase.service.js';

describe('FirebaseService (resilience)', () => {
  it('does not crash onModuleInit when credentials are missing and throws 503 on access', () => {
    const configService = {
      get: () => undefined,
    } as unknown as ConfigService;

    const service = new FirebaseService(configService);
    expect(() => service.onModuleInit()).not.toThrow();
    expect(service.getStatus().configured).toBe(false);
    expect(() => service.firestore).toThrow(ServiceUnavailableException);
    expect(() => service.auth).toThrow(ServiceUnavailableException);
  });
});
