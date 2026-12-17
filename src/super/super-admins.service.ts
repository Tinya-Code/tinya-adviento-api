import { HttpStatus, Injectable } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { AdminProvisioningService } from '../auth/admin-provisioning.service.js';
import { UserDocument } from '../auth/identity-resolution.service.js';
import { hashPassword } from '../auth/password.util.js';
import { AdminHttpException } from '../common/exceptions/admin-http.exception.js';
import { UserRole } from '../common/types/auth.types.js';
import { FirebaseService } from '../firebase/firebase.service.js';
import {
  CreateSuperAdminDto,
  UpdateSuperAdminDto,
} from './dto/super-admin.dto.js';
import { paginate, type EnvelopeList } from '../common/envelope/envelope.js';

export interface AdminUserResponse {
  uid: string;
  email: string;
  name?: string;
  role: UserRole;
  tenantId?: string;
  status: 'active' | 'suspended';
  /**
   * Present only on create, and only when the password was auto-generated:
   * the single opportunity to hand the credential to the caller. Never stored
   * on the document and never returned by list/get/update.
   */
  temporaryPassword?: string;
}

@Injectable()
export class SuperAdminsService {
  constructor(
    private readonly firebaseService: FirebaseService,
    private readonly adminProvisioning: AdminProvisioningService,
  ) {}

  private get usersCollection() {
    return this.firebaseService.firestore.collection('users');
  }

  private get tenantsCollection() {
    return this.firebaseService.firestore.collection('tenants');
  }

  async listAdmins(
    params?: { limit?: number; cursor?: string },
  ): Promise<EnvelopeList<AdminUserResponse>> {
    const snap = await this.usersCollection
      .where('role', 'in', ['admin', 'superadmin'])
      .get();

    const records = snap.docs.map((doc) =>
      this.toAdminUserResponse(doc.id, doc.data() as UserDocument),
    );

    return paginate(records, params, (r) => r.uid);
  }

  async getAdmin(uid: string): Promise<AdminUserResponse> {
    const doc = await this.usersCollection.doc(uid).get();
    if (!doc.exists) {
      throw new AdminHttpException({
        status: HttpStatus.NOT_FOUND,
        message: 'Admin user not found',
      });
    }
    return this.toAdminUserResponse(doc.id, doc.data() as UserDocument);
  }

  async createAdmin(dto: CreateSuperAdminDto): Promise<AdminUserResponse> {
    const tenantSnap = await this.tenantsCollection.doc(dto.tenantId).get();
    if (!tenantSnap.exists) {
      throw new AdminHttpException({
        status: HttpStatus.BAD_REQUEST,
        message: `Tenant ${dto.tenantId} does not exist`,
      });
    }

    const role: UserRole = dto.role ?? 'admin';
    const displayName = dto.name?.trim() || dto.email.split('@')[0];
    const generatedPassword = dto.password === undefined;
    const rawPassword = dto.password ?? randomBytes(16).toString('hex');

    // Auth user + claims + document + default campaign + rollback all live in
    // the shared provisioning service, so the API path and the seed cannot drift.
    const { uid, userDoc } = await this.adminProvisioning.createAdmin({
      email: dto.email,
      name: displayName,
      role,
      tenantId: dto.tenantId,
      password: rawPassword,
    });

    return {
      ...this.toAdminUserResponse(uid, userDoc),
      ...(generatedPassword ? { temporaryPassword: rawPassword } : {}),
    };
  }

  async updateAdmin(
    uid: string,
    dto: UpdateSuperAdminDto,
  ): Promise<AdminUserResponse> {
    const docRef = this.usersCollection.doc(uid);
    const existing = await docRef.get();
    if (!existing.exists) {
      throw new AdminHttpException({
        status: HttpStatus.NOT_FOUND,
        message: 'Admin user not found',
      });
    }

    if (dto.tenantId) {
      const tenantSnap = await this.tenantsCollection.doc(dto.tenantId).get();
      if (!tenantSnap.exists) {
        throw new AdminHttpException({
          status: HttpStatus.BAD_REQUEST,
          message: `Tenant ${dto.tenantId} does not exist`,
        });
      }
    }

    const current = existing.data() as UserDocument;
    // Password rotation: hash is persisted first, Auth is updated after; if the
    // Auth call fails the document is rolled back so hash and Auth never diverge.
    const passwordHash = dto.password
      ? hashPassword(dto.password)
      : undefined;
    const updated: UserDocument = {
      ...current,
      ...(dto.email !== undefined ? { email: dto.email } : {}),
      ...(dto.name !== undefined ? { name: dto.name } : {}),
      ...(dto.role !== undefined ? { role: dto.role } : {}),
      ...(dto.tenantId !== undefined ? { tenantId: dto.tenantId } : {}),
      ...(dto.status !== undefined ? { status: dto.status } : {}),
      ...(passwordHash !== undefined ? { passwordHash } : {}),
    };

    if (dto.role !== undefined || dto.tenantId !== undefined) {
      await this.firebaseService.auth.setCustomUserClaims(uid, {
        role: updated.role,
        tenantId: updated.tenantId,
      });
    }

    await docRef.set(updated);

    if (dto.password) {
      try {
        await this.firebaseService.auth.updateUser(uid, {
          password: dto.password,
        });
      } catch (error) {
        // Compensating rollback: restore the previous document (old hash).
        await docRef.set(current).catch(() => undefined);
        throw error;
      }
    }

    return this.toAdminUserResponse(uid, updated);
  }

  async deactivateAdmin(uid: string): Promise<void> {
    const docRef = this.usersCollection.doc(uid);
    const existing = await docRef.get();
    if (!existing.exists) {
      throw new AdminHttpException({
        status: HttpStatus.NOT_FOUND,
        message: 'Admin user not found',
      });
    }

    await docRef.update({ status: 'suspended' });
    await this.firebaseService.auth.revokeRefreshTokens(uid);
  }

  /**
   * S8 permanent delete: removes the Firestore document and the Firebase Auth
   * user. Super-admin docs are written at `users/{uid}` by `AdminProvisioningService`
   * with the Auth uid as the document id, so the auth identity is resolvable
   * from the document itself.
   */
  async destroyAdmin(uid: string): Promise<void> {
    const docRef = this.usersCollection.doc(uid);
    const existing = await docRef.get();
    if (!existing.exists) {
      throw new AdminHttpException({
        status: HttpStatus.NOT_FOUND,
        message: 'Admin user not found',
      });
    }

    await docRef.delete();
    await this.firebaseService.auth.deleteUser(uid);
  }

  private toAdminUserResponse(
    uid: string,
    doc: UserDocument,
  ): AdminUserResponse {
    return {
      uid,
      email: doc.email,
      ...(doc.name ? { name: doc.name } : {}),
      role: doc.role,
      ...(doc.tenantId ? { tenantId: doc.tenantId } : {}),
      // Legacy docs without `status` read as active — no migration script.
      status: doc.status ?? 'active',
    };
  }
}
