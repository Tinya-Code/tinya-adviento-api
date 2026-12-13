import {
  Injectable,
  Logger,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  App,
  applicationDefault,
  cert,
  getApps,
  initializeApp,
} from 'firebase-admin/app';
import { AppCheck, getAppCheck } from 'firebase-admin/app-check';
import { Auth, getAuth } from 'firebase-admin/auth';
import { Firestore, getFirestore } from 'firebase-admin/firestore';

@Injectable()
export class FirebaseService implements OnModuleInit {
  private readonly logger = new Logger(FirebaseService.name);
  private app: App | null = null;
  private initError: Error | null = null;

  constructor(private readonly configService: ConfigService) {}

  onModuleInit(): void {
    this.tryInitializeApp();
  }

  get auth(): Auth {
    return getAuth(this.requireApp());
  }

  get firestore(): Firestore {
    const dbId = this.configService.get<string>('FIRESTORE_DATABASE_ID');
    return dbId
      ? getFirestore(this.requireApp(), dbId)
      : getFirestore(this.requireApp());
  }

  get appCheck(): AppCheck {
    return getAppCheck(this.requireApp());
  }

  get isAppCheckEnabled(): boolean {
    return this.configService.get<string>('FIREBASE_APP_CHECK_ENABLED') === 'true';
  }

  getStatus(): { configured: boolean; error?: string } {
    if (this.app) {
      return { configured: true };
    }
    return {
      configured: false,
      error: this.initError?.message ?? 'Firebase Admin is not initialized',
    };
  }

  private requireApp(): App {
    if (!this.app && !this.initError) {
      this.tryInitializeApp();
    }
    if (!this.app) {
      throw new ServiceUnavailableException(
        this.initError?.message ?? 'Firebase service is not configured',
      );
    }
    return this.app;
  }

  private tryInitializeApp(): void {
    if (this.app) {
      return;
    }

    try {
      const existingApps = getApps();
      if (existingApps.length > 0) {
        this.app = existingApps[0];
        this.initError = null;
        return;
      }

      const projectId = this.configService.get<string>('FIREBASE_PROJECT_ID');
      const clientEmail = this.configService.get<string>('FIREBASE_CLIENT_EMAIL');
      const privateKey = this.configService
        .get<string>('FIREBASE_PRIVATE_KEY')
        ?.replace(/\\n/g, '\n');
      const googleAppCreds = this.configService.get<string>(
        'GOOGLE_APPLICATION_CREDENTIALS',
      );

      if (projectId && clientEmail && privateKey) {
        this.app = initializeApp({
          credential: cert({
            projectId,
            clientEmail,
            privateKey,
          }),
        });
        this.initError = null;
        this.logger.log('Firebase Admin initialized from environment credentials');
        return;
      }

      if (googleAppCreds) {
        this.app = initializeApp({
          credential: applicationDefault(),
          projectId: projectId || undefined,
        });
        this.initError = null;
        this.logger.log('Firebase Admin initialized with applicationDefault()');
        return;
      }

      this.initError = new Error(
        'Firebase credentials not configured. Set FIREBASE_PROJECT_ID/CLIENT_EMAIL/PRIVATE_KEY.',
      );
      this.logger.warn(this.initError.message);
    } catch (error) {
      this.initError =
        error instanceof Error
          ? error
          : new Error('Failed to initialize Firebase Admin');
      this.logger.error(
        `Firebase Admin initialization failed (app will stay up in degraded mode): ${this.initError.message}`,
      );
    }
  }
}
