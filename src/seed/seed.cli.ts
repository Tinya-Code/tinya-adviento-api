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

try {
  await bootstrapSeed();
} catch (error) {
  // A failure here has to be visible in the terminal and reflected in the
  // exit code: a swallowed rejection looks exactly like "the seed ran and
  // did nothing". Do not rely on the top-level await alone — anything that
  // installs an uncaughtException listener (a dev-time instrumentation, for
  // instance) can turn this into a silent success.
  const message = error instanceof Error ? error.message : String(error);
  console.error(`Seed FAILED: ${message}`);
  process.exitCode = 1;
}
