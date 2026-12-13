import { Injectable } from '@nestjs/common';
import { UserDocument } from '../auth/identity-resolution.service.js';
import { UserRole } from '../common/types/auth.types.js';
import { FirebaseService } from '../firebase/firebase.service.js';

/** Client account row as the admin engine's list view consumes it. */
export interface ClientUserResponse {
  id: string;
  name: string;
  phone: string;
  role: UserRole;
  active: boolean;
}

/**
 * Read side of the client accounts created by `POST /auth/register`.
 *
 * Only `role == 'usuario'` rows: admins and superadmins have their own
 * resource (`/super/admins`). Clients are global — `AuthService.register()`
 * writes no `tenantId` — so there is nothing to scope by tenant.
 */
@Injectable()
export class AdminUsersService {
  constructor(private readonly firebaseService: FirebaseService) {}

  private get usersCollection() {
    return this.firebaseService.firestore.collection('users');
  }

  async listUsers(): Promise<ClientUserResponse[]> {
    const snap = await this.usersCollection.where('role', '==', 'usuario').get();

    return snap.docs
      .map((doc) => this.toClientUser(doc.id, doc.data() as UserDocument))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  private toClientUser(id: string, doc: UserDocument): ClientUserResponse {
    return {
      id,
      name: doc.name ?? '',
      phone: doc.phone ?? '',
      role: doc.role,
      active: doc.active,
    };
  }
}
