import { describe, expect, it, vi } from 'vitest';
import type { FirebaseService } from '../firebase/firebase.service.js';
import { verifyPassword } from '../auth/password.util.js';
import { AdminProvisioningService } from '../auth/admin-provisioning.service.js';
import { SuperAdminsService } from './super-admins.service.js';

const EMAIL = 'admin@cafe.test';
const TENANT_ID = 't_cafe';
const UID = 'uid-1';

function createService() {
  const set = vi.fn(async () => undefined);
  const updateDoc = vi.fn(async () => undefined);
  const deleteDoc = vi.fn(async () => undefined);
  const createUser = vi.fn(async () => ({ uid: UID }));
  const setCustomUserClaims = vi.fn(async () => undefined);
  const updateUser = vi.fn(async () => undefined);
  const revokeRefreshTokens = vi.fn(async () => undefined);
  const deleteAuthUser = vi.fn(async () => undefined);

  const collections: Record<string, unknown> = {
    tenants: {
      doc: () => ({
        get: async () => ({
          exists: true,
          data: () => ({ name: 'Café Test' }),
        }),
      }),
    },
    users: {
      doc: () => ({
        set,
        update: updateDoc,
        delete: deleteDoc,
        get: async () => ({
          exists: true,
          data: () => ({
            email: EMAIL,
            name: 'Admin',
            role: 'admin',
            tenantId: TENANT_ID,
            status: 'active',
          }),
        }),
      }),
      where: () => ({
        get: async () => ({
          docs: [
            {
              id: 'u1',
              data: () => ({
                email: EMAIL,
                name: 'Admin',
                role: 'admin',
                tenantId: TENANT_ID,
                status: 'active',
              }),
            },
          ],
        }),
      }),
    },
    campaigns: {
      where: () => ({
        limit: () => ({
          // Non-empty: the tenant already has a campaign, so the default
          // campaign branch is skipped and the mock stays minimal.
          get: async () => ({ empty: false }),
        }),
      }),
    },
  };

  const firebaseService = {
    firestore: {
      collection: vi.fn((name: string) => collections[name]),
    },
    auth: {
      createUser,
      setCustomUserClaims,
      updateUser,
      revokeRefreshTokens,
      deleteUser: deleteAuthUser,
    },
  } as unknown as FirebaseService;

  return {
    service: new SuperAdminsService(
      firebaseService,
      new AdminProvisioningService(firebaseService),
    ),
    set,
    updateDoc,
    deleteDoc,
    createUser,
    setCustomUserClaims,
    updateUser,
    revokeRefreshTokens,
    deleteAuthUser,
  };
}

describe('SuperAdminsService.createAdmin password handling', () => {
  it('returns the auto-generated password exactly once when none was provided', async () => {
    const { service, set } = createService();

    const res = await service.createAdmin({ email: EMAIL, tenantId: TENANT_ID });

    expect(res.temporaryPassword).toMatch(/^[0-9a-f]{32}$/);
    // The stored hash must verify against the returned password.
    const stored = (set.mock.calls[0][0] as { passwordHash: string })
      .passwordHash;
    expect(verifyPassword(res.temporaryPassword as string, stored)).toBe(true);
    // No plaintext `password` key ever leaves the API.
    expect(res).not.toHaveProperty('password');
  });

  it('does not expose a temporary password when the caller set one', async () => {
    const { service, createUser } = createService();

    const res = await service.createAdmin({
      email: EMAIL,
      tenantId: TENANT_ID,
      password: 'Clave1234!',
    });

    expect(res.temporaryPassword).toBeUndefined();
    expect(createUser).toHaveBeenCalledWith(
      expect.objectContaining({ password: 'Clave1234!' }),
    );
  });

  it('never exposes temporaryPassword on listing or retrieval', async () => {
    const { service } = createService();

    const list = await service.listAdmins();
    const single = await service.getAdmin(UID);

    expect(list.data[0]).not.toHaveProperty('temporaryPassword');
    expect(single).not.toHaveProperty('temporaryPassword');
  });

  it('updates the password in Auth and Firestore only when one is sent', async () => {
    const { service, set, updateUser } = createService();

    const res = await service.updateAdmin(UID, { password: 'NuevaClave123!' });

    expect(updateUser).toHaveBeenCalledWith(UID, {
      password: 'NuevaClave123!',
    });
    const written = set.mock.calls.at(-1)?.[0] as { passwordHash?: string };
    expect(written.passwordHash).toBeDefined();
    expect(verifyPassword('NuevaClave123!', written.passwordHash as string)).toBe(
      true,
    );
    // No password material leaves the API on update.
    expect(res).not.toHaveProperty('password');
    expect(res).not.toHaveProperty('temporaryPassword');
    expect(res).not.toHaveProperty('passwordHash');
  });

  it('keeps the current password untouched when update sends none', async () => {
    const { service, set, updateUser } = createService();

    await service.updateAdmin(UID, { name: 'Admin Renombrado' });

    expect(updateUser).not.toHaveBeenCalled();
    const written = set.mock.calls.at(-1)?.[0] as Record<string, unknown>;
    expect(written).not.toHaveProperty('passwordHash');
  });
});

describe('SuperAdminsService.deactivateAdmin (S8 soft delete)', () => {
  it('writes status=suspended and revokes refresh tokens', async () => {
    const { service, updateDoc, revokeRefreshTokens } = createService();

    await service.deactivateAdmin(UID);

    expect(updateDoc).toHaveBeenCalledOnce();
    expect(updateDoc).toHaveBeenCalledWith({ status: 'suspended' });
    expect(revokeRefreshTokens).toHaveBeenCalledOnce();
    expect(revokeRefreshTokens).toHaveBeenCalledWith(UID);
  });
});

describe('SuperAdminsService.destroyAdmin (S8 permanent delete)', () => {
  it('deletes the Firestore document and the Firebase Auth user, 204-shaped', async () => {
    const { service, deleteDoc, deleteAuthUser } = createService();

    await service.destroyAdmin(UID);

    expect(deleteDoc).toHaveBeenCalledOnce();
    expect(deleteAuthUser).toHaveBeenCalledOnce();
    expect(deleteAuthUser).toHaveBeenCalledWith(UID);
  });
});
