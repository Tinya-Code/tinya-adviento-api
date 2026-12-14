import { HttpStatus, Injectable } from '@nestjs/common';
import { UserDocument } from '../auth/identity-resolution.service.js';
import { UserRole } from '../common/types/auth.types.js';
import { AdminHttpException } from '../common/exceptions/admin-http.exception.js';
import { FirebaseService } from '../firebase/firebase.service.js';
import { UpdateAdminUserDto } from './dto/update-admin-user.dto.js';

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

  async updateUser(
    key: string,
    dto: UpdateAdminUserDto,
  ): Promise<ClientUserResponse> {
    const docRef = this.usersCollection.doc(key);
    const existing = await docRef.get();
    if (!existing.exists) {
      throw new AdminHttpException({
        status: HttpStatus.NOT_FOUND,
        message: 'Client user not found',
      });
    }

    const current = this.toClientUser(key, existing.data() as UserDocument);
    const updateData: Partial<Pick<ClientUserResponse, 'name' | 'phone'>> = {};
    if (dto.name !== undefined) {
      updateData.name = dto.name;
    }
    if (dto.phone !== undefined) {
      // Same digits-only rule as AuthService.register() (S4): no `+` or
      // formatting. No importable helper exists, so the identical one-liner
      // is applied locally here.
      updateData.phone = dto.phone.replace(/\D/g, '');
    }
    await docRef.update(updateData);

    return {
      id: key,
      name: dto.name ?? current.name,
      phone: dto.phone !== undefined ? dto.phone.replace(/\D/g, '') : current.phone,
      role: current.role,
      active: current.active,
    };
  }

  async deleteUser(key: string): Promise<void> {
    const docRef = this.usersCollection.doc(key);
    const existing = await docRef.get();
    if (!existing.exists) {
      throw new AdminHttpException({
        status: HttpStatus.NOT_FOUND,
        message: 'Client user not found',
      });
    }

    await docRef.delete();
  }
}
