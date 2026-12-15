import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module.js';
import { SeedService } from './seed.service.js';

async function bootstrapSeed() {
  const logger = new Logger('SeedCLI');
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['log', 'warn', 'error'],
  });

  try {
    const seedService = app.get(SeedService);
    const result = await seedService.runSeed();
    logger.log(
      `Seed OK -> tenantId=${result.tenantId}, campaignSlug=${result.campaignSlug}, superadmin=${result.superadminEmail} (uid=${result.superadminUid}), admin=${result.adminEmail} (uid=${result.adminUid})`,
    );
  } catch (error) {
    const code = (error as { code?: unknown })?.code;
    if (code === 7) {
      logger.error(
        'Firestore PERMISSION_DENIED (code 7): the service account in FIREBASE_CLIENT_EMAIL lacks IAM permissions (needs roles/datastore.user or Firebase Admin SDK role) or FIREBASE_PROJECT_ID does not match.',
      );
    }
    throw error;
  } finally {
    await app.close();
  }
}

await bootstrapSeed();
