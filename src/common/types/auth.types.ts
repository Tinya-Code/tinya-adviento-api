export type UserRole = 'usuario' | 'admin' | 'superadmin';

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  tenantId?: string;
  /** Business name of the admin's tenant (S8): scope switcher label source. */
  tenantName?: string;
  /**
   * Campaign slug of the admin's tenant (multi-tenant-links S8): lets the
   * client redirect without reading the environment.
   */
  campaignSlug?: string;
}

export interface FirebaseCaller {
  uid: string;
  email?: string;
}

export interface FirestoreTimestampLike {
  toMillis(): number;
}

export interface SessionRecord {
  uid: string;
  role: UserRole;
  tenantId?: string;
  /** Persisted as Date (Firestore Timestamp for TTL); legacy records may hold epoch ms. */
  expiresAt: Date | FirestoreTimestampLike | number;
}

export type AuthErrorCode = 'AUTH_EXPIRED' | 'AUTH_REQUIRED' | 'AUTH_INVALID';
