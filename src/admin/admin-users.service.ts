import { HttpStatus, Injectable } from '@nestjs/common';
import { UserDocument } from '../auth/identity-resolution.service.js';
import { UserRole } from '../common/types/auth.types.js';
import { AdminHttpException } from '../common/exceptions/admin-http.exception.js';
import { FirebaseService } from '../firebase/firebase.service.js';
import { paginate, type EnvelopeList } from '../common/envelope/envelope.js';
import { UpdateAdminUserDto } from './dto/update-admin-user.dto.js';

/** Client account row as the admin engine's list view consumes it. */
export interface ClientUserResponse {
  id: string;
  name: string;
  phone: string;
  role: UserRole;
  status: 'active' | 'suspended';
}

/** Caller scope constraining every client-user operation (S4). */
export interface ClientUserCaller {
  role: UserRole;
  tenantId?: string;
}

/**
 * Read side of the client accounts created by `POST /auth/register`.
 *
 * Only `role == 'usuario'` rows: admins and superadmins have their own
 * resource (`/super/admins`). Clients belong to the tenant their admin
 * registered them with (`register()` writes `tenantId`), so every operation
 * is constrained to the caller's tenant: a normal admin sees and manages
 * only their own, a superadmin may act cross-tenant explicitly.
 */
@Injectable()
export class AdminUsersService {
  constructor(private readonly firebaseService: FirebaseService) {}

  private get usersCollection() {
    return this.firebaseService.firestore.collection('users');
  }

  /**
   * Resolves the effective tenant filter for a caller: the session tenant
   * wins for a normal admin (a spoofed `?tenantId=` is ignored); a
   * superadmin may pass one explicitly or omit it to list everything.
   */
  private tenantScope(caller: ClientUserCaller, requestedTenantId?: string) {
    if (caller.role === 'superadmin') return requestedTenantId;
    if (!caller.tenantId) {
      throw new AdminHttpException({
        status: HttpStatus.FORBIDDEN,
        message: 'Admin session has no tenant scope',
      });
    }
    return caller.tenantId;
  }

  /** Tenant ownership check for get/update/delete (S4). */
  private assertCanManage(
    doc: UserDocument,
    caller: ClientUserCaller,
    requestedTenantId?: string,
  ): void {
    if (caller.role === 'superadmin') {
      if (requestedTenantId && doc.tenantId !== requestedTenantId) {
        throw new AdminHttpException({
          status: HttpStatus.NOT_FOUND,
          message: 'Client user not found',
        });
      }
      return;
    }
    if (!caller.tenantId || doc.tenantId !== caller.tenantId) {
      throw new AdminHttpException({
        status: HttpStatus.FORBIDDEN,
        message: 'Client user belongs to another tenant',
      });
    }
  }

  async listUsers(
    caller: ClientUserCaller,
    requestedTenantId?: string,
    params?: { limit?: number; cursor?: string },
  ): Promise<EnvelopeList<ClientUserResponse>> {
    const tenantScope = this.tenantScope(caller, requestedTenantId);
    const roleQuery = this.usersCollection.where('role', '==', 'usuario');
    const snap = await (tenantScope
      ? roleQuery.where('tenantId', '==', tenantScope)
      : roleQuery
    ).get();

    const records = snap.docs
      // S10: tenant-less legacy rows are not tenant data — they stay out of
      // the global list (the owner deletes the rows themselves, S2).
      .filter((doc) => tenantScope || Boolean((doc.data() as UserDocument).tenantId))
      .map((doc) => this.toClientUser(doc.id, doc.data() as UserDocument))
      .sort((a, b) => a.name.localeCompare(b.name));

    return paginate(records, params, (r) => r.id);
  }

  /** Single-row read for the edit form (S4): same tenant ownership as update. */
  async getUser(
    key: string,
    caller: ClientUserCaller,
    requestedTenantId?: string,
  ): Promise<ClientUserResponse> {
    const existing = await this.usersCollection.doc(key).get();
    if (!existing.exists) {
      throw new AdminHttpException({
        status: HttpStatus.NOT_FOUND,
        message: 'Client user not found',
      });
    }
    const data = existing.data() as UserDocument;
    this.assertCanManage(data, caller, requestedTenantId);
    return this.toClientUser(key, data);
  }

  private toClientUser(id: string, doc: UserDocument): ClientUserResponse {
    return {
      id,
      name: doc.name ?? '',
      phone: doc.phone ?? '',
      role: doc.role,
      // Legacy docs without `status` read as active — no migration script.
      status: doc.status ?? 'active',
    };
  }

  async updateUser(
    key: string,
    dto: UpdateAdminUserDto,
    caller: ClientUserCaller,
    requestedTenantId?: string,
  ): Promise<ClientUserResponse> {
    const docRef = this.usersCollection.doc(key);
    const existing = await docRef.get();
    if (!existing.exists) {
      throw new AdminHttpException({
        status: HttpStatus.NOT_FOUND,
        message: 'Client user not found',
      });
    }
    const existingData = existing.data() as UserDocument;
    this.assertCanManage(existingData, caller, requestedTenantId);

    const current = this.toClientUser(key, existingData);
    const updateData: Partial<Pick<ClientUserResponse, 'name' | 'phone'>> = {};
    if (dto.name !== undefined) {
      updateData.name = dto.name;
    }
    if (dto.phone !== undefined) {
      // Same digits-only rule as AuthService.register() (S4): no `+` or
      // formatting. No importable helper exists, so the identical one-liner
      // is applied locally here.
      const nextPhone = dto.phone.replace(/\D/g, '');
      const currentDigits = current.phone.replace(/\D/g, '');
      if (existingData.tenantId && nextPhone !== currentDigits) {
        const dupSnap = await this.usersCollection
          .where('tenantId', '==', existingData.tenantId)
          .where('phone', 'in', [nextPhone, `+${nextPhone}`])
          .get();
        if (dupSnap.docs.some((d) => d.id !== key)) {
          throw new AdminHttpException({
            status: HttpStatus.CONFLICT,
            message: 'Ya existe un usuario con ese teléfono en este negocio',
          });
        }
      }
      updateData.phone = nextPhone;
    }
    await docRef.update(updateData);

    return {
      id: key,
      name: dto.name ?? current.name,
      phone: dto.phone !== undefined ? dto.phone.replace(/\D/g, '') : current.phone,
      role: current.role,
      status: current.status,
    };
  }

  async deleteUser(
    key: string,
    caller: ClientUserCaller,
    requestedTenantId?: string,
  ): Promise<void> {
    const docRef = this.usersCollection.doc(key);
    const existing = await docRef.get();
    if (!existing.exists) {
      throw new AdminHttpException({
        status: HttpStatus.NOT_FOUND,
        message: 'Client user not found',
      });
    }
    this.assertCanManage(existing.data() as UserDocument, caller, requestedTenantId);

    // S8: DELETE is a logical delete. Client users have no Firebase Auth
    // identity (register creates only this Firestore doc, keyed by a random
    // id), so there is nothing to revoke; the doc survives as `suspended`.
    await docRef.update({ status: 'suspended' });
  }

  /**
   * S8 permanent delete: removes the Firestore document. Client users carry
   * no resolvable Firebase Auth identity (their doc id is a random hex, not
   * an auth uid and no Auth user was ever created for them), so document-only
   * delete is all that is possible — reported in the S8 delivery notes.
   */
  async destroyUser(
    key: string,
    caller: ClientUserCaller,
    requestedTenantId?: string,
  ): Promise<void> {
    const docRef = this.usersCollection.doc(key);
    const existing = await docRef.get();
    if (!existing.exists) {
      throw new AdminHttpException({
        status: HttpStatus.NOT_FOUND,
        message: 'Client user not found',
      });
    }
    this.assertCanManage(existing.data() as UserDocument, caller, requestedTenantId);

    await docRef.delete();
  }
}
