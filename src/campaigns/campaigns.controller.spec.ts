import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CampaignsController } from './campaigns.controller.js';
import { CampaignsService } from './campaigns.service.js';
import { SessionService } from '../auth/session.service.js';
import { IdentityResolutionService } from '../auth/identity-resolution.service.js';
import { FirebaseService } from '../firebase/firebase.service.js';

/**
 * Auth contract of the public campaign routes:
 * - `GET /public/campaigns/:slug` is PUBLIC: no Authorization required.
 * - `POST /campaigns/:id/days/:n/open` authenticates with the API session
 *   token issued by `POST /auth/login/phone` (SessionAuthGuard), not with a
 *   Firebase ID token (the front has no Firebase anonymous auth).
 */
describe('CampaignsController (auth contract)', () => {
  let app: INestApplication;
  let campaignsService: {
    listLiveCampaigns: ReturnType<typeof vi.fn>;
    getPublicCampaignBySlug: ReturnType<typeof vi.fn>;
    openDay: ReturnType<typeof vi.fn>;
  };
  let sessionService: { validateAndMaybeRenew: ReturnType<typeof vi.fn> };
  let identityService: { resolveByUid: ReturnType<typeof vi.fn> };

  beforeEach(async () => {
    campaignsService = {
      listLiveCampaigns: vi.fn().mockResolvedValue([
        { slug: 'aviento', nombre: 'Adviento', logo: '🎄' },
      ]),
      getPublicCampaignBySlug: vi.fn().mockResolvedValue({
        id: 'c1',
        slug: 'aviento',
        status: 'live',
        config: {},
        openedDays: [],
      }),
      openDay: vi.fn().mockResolvedValue({ openedDays: [3] }),
    };
    sessionService = { validateAndMaybeRenew: vi.fn() };
    identityService = { resolveByUid: vi.fn() };

    const moduleRef = await Test.createTestingModule({
      controllers: [CampaignsController],
      providers: [
        { provide: CampaignsService, useValue: campaignsService },
        { provide: SessionService, useValue: sessionService },
        { provide: IdentityResolutionService, useValue: identityService },
        // Required while the controller still references FirebaseAuthGuard.
        {
          provide: FirebaseService,
          useValue: { isAppCheckEnabled: false, auth: { verifyIdToken: vi.fn() } },
        },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('GET /public/campaigns responds 200 without auth and lists live campaigns (S3)', async () => {
    const res = await request(app.getHttpServer())
      .get('/public/campaigns')
      .expect(200);

    expect(campaignsService.listLiveCampaigns).toHaveBeenCalledOnce();
    expect(res.body).toEqual([{ slug: 'aviento', nombre: 'Adviento', logo: '🎄' }]);
  });

  it('GET /public/campaigns/:slug responds 200 without any Authorization header', async () => {
    await request(app.getHttpServer())
      .get('/public/campaigns/aviento')
      .expect(200);

    // S11b: anonymous passes no client id → `openedDays: []`.
    expect(campaignsService.getPublicCampaignBySlug).toHaveBeenCalledWith(
      'aviento',
      undefined,
    );
  });

  it('GET /public/campaigns/:slug passes the session client id when a valid token is sent', async () => {
    sessionService.validateAndMaybeRenew.mockResolvedValue({
      session: { uid: 'u-9' },
      renewedToken: null,
    });
    identityService.resolveByUid.mockResolvedValue({
      id: 'u-9',
      email: 'ana@example.com',
      name: 'Ana',
      role: 'usuario',
    });

    await request(app.getHttpServer())
      .get('/public/campaigns/aviento')
      .set('Authorization', 'Bearer session-1')
      .expect(200);

    expect(campaignsService.getPublicCampaignBySlug).toHaveBeenCalledWith(
      'aviento',
      'u-9',
    );
  });

  it('GET /public/campaigns/:slug stays anonymous (200, no 401) with an invalid token', async () => {
    sessionService.validateAndMaybeRenew.mockResolvedValue(null);

    await request(app.getHttpServer())
      .get('/public/campaigns/aviento')
      .set('Authorization', 'Bearer stale')
      .expect(200);

    expect(campaignsService.getPublicCampaignBySlug).toHaveBeenCalledWith(
      'aviento',
      undefined,
    );
  });

  it('POST /campaigns/:id/days/:n/open responds 401 without a token', async () => {
    await request(app.getHttpServer())
      .post('/campaigns/c1/days/3/open')
      .expect(401);

    expect(campaignsService.openDay).not.toHaveBeenCalled();
  });

  it('POST /campaigns/:id/days/:n/open accepts the API session token and passes its identity', async () => {
    sessionService.validateAndMaybeRenew.mockResolvedValue({
      session: { uid: 'u-9' },
      renewedToken: null,
    });
    identityService.resolveByUid.mockResolvedValue({
      id: 'u-9',
      email: 'ana@example.com',
      name: 'Ana',
      role: 'usuario',
    });

    await request(app.getHttpServer())
      .post('/campaigns/c1/days/3/open')
      .set('Authorization', 'Bearer session-1')
      .expect(201);

    expect(campaignsService.openDay).toHaveBeenCalledWith('c1', '3', {
      id: 'u-9',
      email: 'ana@example.com',
      name: 'Ana',
      role: 'usuario',
    });
  });
});
