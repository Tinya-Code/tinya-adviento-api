import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomBytes } from 'node:crypto';
import { SessionRecord, SessionUser } from '../common/types/auth.types.js';
import { FirebaseService } from '../firebase/firebase.service.js';

const DEFAULT_SESSION_TTL_SECONDS = 3600; // 1 hour
const RENEWAL_THRESHOLD_MS = 15 * 60 * 1000; // 15 minutes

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
  private readonly ttlMs: number;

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
  }

  private get collection() {
    return this.firebaseService.firestore.collection('sessions');
  }

  async createSession(user: SessionUser): Promise<string> {
    const token = randomBytes(32).toString('hex');
    const record: SessionRecord = {
      uid: user.id,
      role: user.role,
      ...(user.tenantId ? { tenantId: user.tenantId } : {}),
      expiresAt: new Date(Date.now() + this.ttlMs),
    };

    await this.collection.doc(token).set(record);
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
}
