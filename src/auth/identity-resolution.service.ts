import { HttpStatus, Injectable } from '@nestjs/common';
import { AdminHttpException } from '../common/exceptions/admin-http.exception.js';
import { SessionUser, UserRole } from '../common/types/auth.types.js';
import { FirebaseService } from '../firebase/firebase.service.js';

export interface UserDocument {
  email: string;
  name?: string;
  phone?: string;
  role: UserRole;
  tenantId?: string;
  status: 'active' | 'suspended';
  passwordHash?: string;
}

@Injectable()
export class IdentityResolutionService {
  constructor(private readonly firebaseService: FirebaseService) {}

  /**
   * Resolves an authenticated Firebase `uid` against Firestore `users/{uid}`.
   * Never matches by email; email from the token is only synced for freshness.
   */
  async resolveByUid(uid: string, tokenEmail?: string): Promise<SessionUser> {
    const docRef = this.firebaseService.firestore.collection('users').doc(uid);
    const snapshot = await docRef.get();

    if (!snapshot.exists) {
      throw new AdminHttpException({
        status: HttpStatus.FORBIDDEN,
        message: 'User account is not provisioned',
        code: 'AUTH_INVALID',
      });
    }

    const data = snapshot.data() as UserDocument;
    if (data.status === 'suspended') {
      throw new AdminHttpException({
        status: HttpStatus.FORBIDDEN,
        message: 'User account is deactivated',
        code: 'AUTH_INVALID',
      });
    }

    let email = data.email;
    if (tokenEmail && tokenEmail !== data.email) {
      email = tokenEmail;
      await docRef.update({ email: tokenEmail });
    }

    return {
      id: uid,
      email,
      name: data.name ?? email,
      role: data.role,
      ...(data.tenantId ? { tenantId: data.tenantId } : {}),
    };
  }
}
