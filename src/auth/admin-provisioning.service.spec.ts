import { describe, expect, it, vi } from 'vitest';
import type { FirebaseService } from '../firebase/firebase.service.js';
import { AdminProvisioningService } from './admin-provisioning.service.js';

const EMAIL = 'nuevo@cafe.test';
const TENANT_ID = 't_cafe';
const UID = 'uid-nuevo';

const INPUT = {
  email: EMAIL,
  name: 'Nuevo Admin',
  role: 'admin' as const,
  tenantId: TENANT_ID,
  password: 'Clave1234!',
};

interface MockOptions {
  userDocExists?: boolean;
  campaignExists?: boolean;
}

function createService(options: MockOptions = {}) {
  const set = vi.fn(async () => undefined);
  const campaignSet = vi.fn(async () => undefined);
  const createUser = vi.fn(async () => ({ uid: UID }));
  const getUserByEmail = vi.fn(async (): Promise<{ uid: string }> => {
    throw new Error('auth/user-not-found');
  });
  const setCustomUserClaims = vi.fn(async () => undefined);
  const deleteUser = vi.fn(async () => undefined);

  const collections = {
    users: {
      doc: () => ({
        set,
        get: async () => ({
          exists: options.userDocExists ?? false,
          data: () => ({
            email: EMAIL,
            name: 'Existing Admin',
            role: 'admin',
            tenantId: TENANT_ID,
            status: 'active',
          }),
        }),
      }),
    },
    campaigns: {
      where: () => ({
        limit: () => ({
          // `empty` means "the tenant has no campaign yet".
          get: async () => ({ empty: !(options.campaignExists ?? true) }),
        }),
      }),
      doc: () => ({ set: campaignSet }),
    },
    tenants: {
      doc: () => ({
        get: async () => ({
          exists: true,
          data: () => ({ name: 'Café Test' }),
        }),
      }),
    },
  };

  const firebaseService = {
    firestore: {
      collection: vi.fn(
        (name: string) => collections[name as keyof typeof collections],
      ),
    },
    auth: { createUser, getUserByEmail, setCustomUserClaims, deleteUser },
  } as unknown as FirebaseService;

  return {
    service: new AdminProvisioningService(firebaseService),
    set,
    campaignSet,
    createUser,
    getUserByEmail,
    setCustomUserClaims,
    deleteUser,
  };
}

describe('AdminProvisioningService.createAdmin', () => {
  it('fails when the email already exists and writes nothing', async () => {
    const { service, createUser, set, setCustomUserClaims, deleteUser } =
      createService();
    createUser.mockRejectedValue(new Error('auth/email-already-exists'));

    await expect(service.createAdmin(INPUT)).rejects.toThrow(
      'auth/email-already-exists',
    );

    expect(setCustomUserClaims).not.toHaveBeenCalled();
    expect(set).not.toHaveBeenCalled();
    expect(deleteUser).not.toHaveBeenCalled();
  });

  it('creates the Auth user, its claims and document, and ensures a default campaign', async () => {
    const { service, set, campaignSet, setCustomUserClaims } = createService({
      campaignExists: false,
    });

    const result = await service.createAdmin(INPUT);

    expect(result.uid).toBe(UID);
    expect(result.createdAuthUser).toBe(true);
    expect(result.documentWritten).toBe(true);
    expect(setCustomUserClaims).toHaveBeenCalledWith(UID, {
      role: 'admin',
      tenantId: TENANT_ID,
    });
    expect(set).toHaveBeenCalledWith(
      expect.objectContaining({ email: EMAIL, role: 'admin' }),
    );
    expect(campaignSet).toHaveBeenCalled();
  });
});

describe('AdminProvisioningService.ensureAdmin', () => {
  it('reuses an existing Auth user and never overwrites its document', async () => {
    const {
      service,
      createUser,
      getUserByEmail,
      set,
      setCustomUserClaims,
      deleteUser,
    } = createService({ userDocExists: true });
    getUserByEmail.mockResolvedValue({ uid: UID });

    const result = await service.ensureAdmin(INPUT);

    expect(createUser).not.toHaveBeenCalled();
    expect(set).not.toHaveBeenCalled();
    // Claims are always refreshed so role/tenant drift heals on every seed.
    expect(setCustomUserClaims).toHaveBeenCalledWith(UID, {
      role: 'admin',
      tenantId: TENANT_ID,
    });
    expect(deleteUser).not.toHaveBeenCalled();
    expect(result.uid).toBe(UID);
    expect(result.createdAuthUser).toBe(false);
    expect(result.documentWritten).toBe(false);
    expect(result.userDoc.name).toBe('Existing Admin');
  });

  it('creates the Auth user when the email is unknown', async () => {
    const { service, createUser, set } = createService();

    const result = await service.ensureAdmin(INPUT);

    expect(createUser).toHaveBeenCalledWith(
      expect.objectContaining({ email: EMAIL, password: INPUT.password }),
    );
    expect(set).toHaveBeenCalled();
    expect(result.createdAuthUser).toBe(true);
    expect(result.documentWritten).toBe(true);
  });

  it('writes the document when the Auth user exists but the document does not', async () => {
    const { service, getUserByEmail, set } = createService({
      userDocExists: false,
    });
    getUserByEmail.mockResolvedValue({ uid: UID });

    const result = await service.ensureAdmin(INPUT);

    expect(set).toHaveBeenCalledWith(
      expect.objectContaining({ email: EMAIL, status: 'active' }),
    );
    expect(result.createdAuthUser).toBe(false);
    expect(result.documentWritten).toBe(true);
  });

  it('rolls back an Auth user it created when a later step fails', async () => {
    const { service, set, deleteUser } = createService();
    set.mockRejectedValue(new Error('firestore-unavailable'));

    await expect(service.ensureAdmin(INPUT)).rejects.toThrow(
      'firestore-unavailable',
    );

    expect(deleteUser).toHaveBeenCalledWith(UID);
  });

  it('never deletes a pre-existing Auth user when a later step fails', async () => {
    const { service, getUserByEmail, set, deleteUser } = createService({
      userDocExists: false,
    });
    getUserByEmail.mockResolvedValue({ uid: UID });
    set.mockRejectedValue(new Error('firestore-unavailable'));

    await expect(service.ensureAdmin(INPUT)).rejects.toThrow(
      'firestore-unavailable',
    );

    expect(deleteUser).not.toHaveBeenCalled();
  });
});
