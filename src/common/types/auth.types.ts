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

export interface SessionRecord {
  uid: string;
  role: UserRole;
  tenantId?: string;
  expiresAt: number; // epoch ms
}

export type AuthErrorCode = 'AUTH_EXPIRED' | 'AUTH_REQUIRED' | 'AUTH_INVALID';
