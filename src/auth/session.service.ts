import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomBytes } from 'node:crypto';
import { SessionRecord, SessionUser } from '../common/types/auth.types.js';
import { FirebaseService } from '../firebase/firebase.service.js';

const DEFAULT_SESSION_TTL_SECONDS = 3600; // 1 hour
const RENEWAL_THRESHOLD_MS = 15 * 60 * 1000; // 15 minutes
const DEFAULT_CLEANUP_INTERVAL_SECONDS = 900; // 15 minutes
const DEFAULT_CLEANUP_BATCH_LIMIT = 100;

export interface ValidatedSession {
  session: SessionRecord;
  renewedToken?: string;
}

function toEpochMs(value: SessionRecord['expiresAt']): number {
  if (value instanceof Date) {
    return value.getTime();
  }
  if (typeof value === 'number') {
    return value;
  }
  if (value && typeof value.toMillis === 'function') {
    return value.toMillis();
  }
  return 0;
}

@Injectable()
export class SessionService {
  private readonly logger = new Logger(SessionService.name);
  private readonly ttlMs: number;
  private readonly cleanupIntervalMs: number;
  private lastCleanupAt = 0;
  private cleanupInFlight: Promise<number> | null = null;

  constructor(
    private readonly firebaseService: FirebaseService,
    private readonly configService: ConfigService,
  ) {
    const ttlSeconds = Number(
      this.configService.get<string>('SESSION_TTL_SECONDS') ??
        DEFAULT_SESSION_TTL_SECONDS,
    );
    this.ttlMs =
      (Number.isFinite(ttlSeconds) && ttlSeconds > 0
        ? ttlSeconds
        : DEFAULT_SESSION_TTL_SECONDS) * 1000;

    const rawCleanupInterval = this.configService.get<string>(
      'SESSION_CLEANUP_INTERVAL_SECONDS',
    );
    if (rawCleanupInterval === '0') {
      this.cleanupIntervalMs = 0;
    } else {
      const cleanupSeconds = Number(
        rawCleanupInterval ?? DEFAULT_CLEANUP_INTERVAL_SECONDS,
      );
      this.cleanupIntervalMs =
        (Number.isFinite(cleanupSeconds) && cleanupSeconds > 0
          ? cleanupSeconds
          : DEFAULT_CLEANUP_INTERVAL_SECONDS) * 1000;
    }
  }

  private get collection() {
    return this.firebaseService.firestore.collection('sessions');
  }

  async createSession(user: SessionUser): Promise<string> {
    const token = randomBytes(32).toString('hex');
    const now = Date.now();
    const record: SessionRecord = {
      uid: user.id,
      role: user.role,
      ...(user.tenantId ? { tenantId: user.tenantId } : {}),
      expiresAt: new Date(now + this.ttlMs),
    };

    await this.collection.doc(token).set(record);
    await this.maybeCleanupExpiredSessions(now);
    return token;
  }

  async validateAndMaybeRenew(token: string): Promise<ValidatedSession | null> {
    const docRef = this.collection.doc(token);
    const snapshot = await docRef.get();

    if (!snapshot.exists) {
      return null;
    }

    const session = snapshot.data() as SessionRecord;
    const expiresAtMs = toEpochMs(session.expiresAt);
    const now = Date.now();

    if (expiresAtMs <= now) {
      await docRef.delete();
      return null;
    }

    const remainingMs = expiresAtMs - now;
    if (remainingMs <= RENEWAL_THRESHOLD_MS) {
      const renewedToken = randomBytes(32).toString('hex');
      const renewedRecord: SessionRecord = {
        uid: session.uid,
        role: session.role,
        ...(session.tenantId ? { tenantId: session.tenantId } : {}),
        expiresAt: new Date(now + this.ttlMs),
      };
      await this.collection.doc(renewedToken).set(renewedRecord);
      await docRef.delete();
      return { session: renewedRecord, renewedToken };
    }

    return { session };
  }

  async revokeSession(token: string): Promise<void> {
    await this.collection.doc(token).delete();
  }

  /**
   * Deletes expired `sessions` documents in batches so projects on Firebase
   * Spark (where server-side Firestore TTL is unavailable) never accumulate
   * dead sessions indefinitely. Handles both `Date`/Timestamp and legacy
   * numeric `expiresAt` values.
   */
  async cleanupExpiredSessions(
    limit = DEFAULT_CLEANUP_BATCH_LIMIT,
    now = Date.now(),
  ): Promise<number> {
    const col = this.collection as unknown as {
      where?: (
        field: string,
        op: string,
        val: unknown,
      ) => {
        limit: (n: number) => {
          get: () => Promise<{
            docs: Array<{
              id: string;
              ref: { delete: () => Promise<unknown> };
            }>;
          }>;
        };
      };
    };
    if (typeof col?.where !== 'function') {
      return 0;
    }

    const matched = new Map<string, { delete: () => Promise<unknown> }>();

    const dateSnap = await col
      .where('expiresAt', '<=', new Date(now))
      .limit(limit)
      .get();
    for (const doc of dateSnap.docs) {
      matched.set(doc.id, doc.ref);
    }

    if (matched.size < limit) {
      const legacySnap = await col
        .where('expiresAt', '<=', now)
        .limit(limit - matched.size)
        .get();
      for (const doc of legacySnap.docs) {
        matched.set(doc.id, doc.ref);
      }
    }

    if (matched.size === 0) {
      return 0;
    }

    const db = this.firebaseService.firestore as unknown as {
      batch?: () => {
        delete: (ref: unknown) => void;
        commit: () => Promise<unknown>;
      };
    };
    if (typeof db.batch === 'function') {
      const batch = db.batch();
      for (const ref of matched.values()) {
        batch.delete(ref);
      }
      await batch.commit();
    } else {
      await Promise.all([...matched.values()].map((ref) => ref.delete()));
    }

    return matched.size;
  }

  private async maybeCleanupExpiredSessions(now: number): Promise<void> {
    if (
      this.cleanupIntervalMs <= 0 ||
      this.cleanupInFlight !== null ||
      now - this.lastCleanupAt < this.cleanupIntervalMs
    ) {
      return;
    }

    this.lastCleanupAt = now;
    const task = this.cleanupExpiredSessions(DEFAULT_CLEANUP_BATCH_LIMIT, now);
    this.cleanupInFlight = task;
    try {
      await task;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Expired session cleanup failed (non-fatal): ${message}`);
    } finally {
      this.cleanupInFlight = null;
    }
  }
}
