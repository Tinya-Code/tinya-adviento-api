export type UserRole = 'usuario' | 'admin' | 'superadmin';

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  tenantId?: string;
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
