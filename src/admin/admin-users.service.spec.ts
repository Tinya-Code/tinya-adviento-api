import { describe, expect, it, vi } from 'vitest';
import { HttpStatus } from '@nestjs/common';
import type { FirebaseService } from '../firebase/firebase.service.js';
import { AdminUsersService } from './admin-users.service.js';

const ANA = {
  name: 'Ana Pérez',
  phone: '+5491111111111',
  role: 'usuario',
  status: 'active',
};

const SUPERADMIN = { id: 's1', email: '', name: 'Super', role: 'superadmin' as const };

function adminWith(tenantId?: string) {
  return {
    id: 'a1',
    email: '',
    name: 'Admin',
    role: 'admin' as const,
    ...(tenantId ? { tenantId } : {}),
  };
}

function createService(docs: Array<{ id: string; data: () => Record<string, unknown> }>) {
  const constraints: Array<{ field: string; op: string; value: unknown }> = [];
  const query = {
    where: vi.fn((field: string, op: string, value: unknown) => {
      constraints.push({ field, op, value });
      return query;
    }),
    get: async () => {
      const matched = docs.filter((d) => {
        const row = d.data();
        return constraints.every((c) => {
          if (c.op === '==') return row[c.field] === c.value;
          if (c.op === 'in') return Array.isArray(c.value) && c.value.includes(row[c.field]);
          return true;
        });
      });
      constraints.length = 0;
      return { docs: matched };
    },
  };
  const where = query.where;
  const store = new Map(docs.map((d) => [d.id, { ...d.data() }]));
  const doc = vi.fn((key: string) => {
    const get = async () => {
      const data = store.get(key);
      return { exists: data !== undefined, data: () => (data ?? {}) };
    };
    return {
      get,
      update: vi.fn(async (patch: Record<string, unknown>) => {
        const data = store.get(key);
        if (data) Object.assign(data, patch);
      }),
      delete: vi.fn(async () => {
        store.delete(key);
      }),
    };
  });
  const collection = vi.fn((name: string) => (name === 'users' ? { where, doc } : undefined));
  const firebaseService = {
    firestore: { collection },
  } as unknown as FirebaseService;

  return { service: new AdminUsersService(firebaseService), where, collection, doc, store };
}

describe('AdminUsersService.listUsers', () => {
  it('queries the users collection filtered by role usuario', async () => {
    const { service, where } = createService([]);

    await service.listUsers(SUPERADMIN);

    expect(where).toHaveBeenCalledOnce();
    expect(where).toHaveBeenCalledWith('role', '==', 'usuario');
  });

  it('maps client rows to id, name, phone, role and status', async () => {
    const { service } = createService([
      { id: 'u1', data: () => ({ ...ANA, tenantId: 'tenant-1' }) },
    ]);

    const result = await service.listUsers(SUPERADMIN);

    expect(result.data).toEqual([
      { id: 'u1', name: 'Ana Pérez', phone: '+5491111111111', role: 'usuario', status: 'active' },
    ]);
  });

  it('reads a legacy row without `status` as active (no migration)', async () => {
    const { service } = createService([
      { id: 'u_legacy', data: () => ({ name: 'Legacy', phone: '', role: 'usuario', tenantId: 'tenant-1' }) },
    ]);

    const result = await service.listUsers(SUPERADMIN);

    expect(result.data).toEqual([
      { id: 'u_legacy', name: 'Legacy', phone: '', role: 'usuario', status: 'active' },
    ]);
  });

  it('sorts rows by name so the list is deterministic', async () => {
    const { service } = createService([
      { id: 'u_zoe', data: () => ({ ...ANA, name: 'Zoe', tenantId: 'tenant-1' }) },
      { id: 'u_ana', data: () => ({ ...ANA, tenantId: 'tenant-1' }) },
      { id: 'u_beto', data: () => ({ ...ANA, name: 'Beto', tenantId: 'tenant-1' }) },
    ]);

    const result = await service.listUsers(SUPERADMIN);

    expect(result.data.map((row) => row.name)).toEqual(['Ana Pérez', 'Beto', 'Zoe']);
  });

  it('defaults missing name and phone to an empty string', async () => {
    const { service } = createService([
      { id: 'u_min', data: () => ({ role: 'usuario', status: 'active', tenantId: 'tenant-1' }) },
    ]);

    const result = await service.listUsers(SUPERADMIN);

    expect(result.data).toEqual([{ id: 'u_min', name: '', phone: '', role: 'usuario', status: 'active' }]);
  });

  it('excludes tenant-less legacy rows from the global list (S10)', async () => {
    const { service } = createService([
      { id: 'u_a', data: () => ({ ...ANA, tenantId: 'tenant-1' }) },
      { id: 'u_old', data: () => ({ ...ANA, name: 'Legacy' }) },
    ]);

    const result = await service.listUsers(SUPERADMIN);

    expect(result.data.map((row) => row.id)).toEqual(['u_a']);
  });

  it('scopes a normal admin to their own session tenant (S4)', async () => {
    const { service } = createService([
      { id: 'u_ana', data: () => ({ ...ANA, tenantId: 'tenant-1' }) },
      { id: 'u_leo', data: () => ({ ...ANA, name: 'Leo', tenantId: 'tenant-2' }) },
      { id: 'u_orphan', data: () => ({ ...ANA, name: 'Orphan' }) },
    ]);

    const result = await service.listUsers(adminWith('tenant-1'));

    expect(result.data.map((row) => row.id)).toEqual(['u_ana']);
  });

  it('ignores a spoofed ?tenantId from a normal admin (session tenant wins)', async () => {
    const { service, where } = createService([
      { id: 'u_ana', data: () => ({ ...ANA, tenantId: 'tenant-1' }) },
    ]);

    await service.listUsers(adminWith('tenant-1'), 'tenant-evil');

    expect(where).toHaveBeenCalledWith('tenantId', '==', 'tenant-1');
  });

  it('throws 403 when a normal admin has no tenant scope', async () => {
    const { service } = createService([{ id: 'u1', data: () => ANA }]);

    await expect(service.listUsers(adminWith())).rejects.toMatchObject({
      status: HttpStatus.FORBIDDEN,
    });
  });

  it('lets a superadmin scope explicitly with ?tenantId= (S4)', async () => {
    const { service } = createService([
      { id: 'u_ana', data: () => ({ ...ANA, tenantId: 'tenant-2' }) },
      { id: 'u_leo', data: () => ({ ...ANA, name: 'Leo', tenantId: 'tenant-1' }) },
    ]);

    const result = await service.listUsers(SUPERADMIN, 'tenant-2');

    expect(result.data.map((row) => row.id)).toEqual(['u_ana']);
  });
});

describe('AdminUsersService.updateUser', () => {
  it('updates name and stores the phone as digits only (+54 9 11 2345678 -> 549112345678)', async () => {
    const { service, doc, store } = createService([{ id: 'u1', data: () => ANA }]);
    const dto = { name: 'Ana Updated', phone: '+54 9 11 2345678' };

    const result = await service.updateUser('u1', dto, SUPERADMIN);

    expect(doc).toHaveBeenCalledWith('u1');
    const docRef = doc.mock.results[0].value;
    expect(docRef.update).toHaveBeenCalledWith({
      name: 'Ana Updated',
      phone: '549112345678',
    });
    expect(store.get('u1')).toMatchObject({ name: 'Ana Updated', phone: '549112345678' });
    expect(result).toMatchObject({
      id: 'u1',
      name: 'Ana Updated',
      phone: '549112345678',
      role: 'usuario',
      status: 'active',
    });
  });

  it('keeps the current phone when the update omits it', async () => {
    const { service, doc, store } = createService([{ id: 'u1', data: () => ANA }]);

    await service.updateUser('u1', { name: 'Ana Updated' }, SUPERADMIN);

    const docRef = doc.mock.results[0].value;
    expect(docRef.update).toHaveBeenCalledWith({ name: 'Ana Updated' });
    expect(store.get('u1')?.phone).toBe('+5491111111111');
  });

  it('throws 404 when the client user does not exist', async () => {
    const { service } = createService([]);

    await expect(
      service.updateUser('missing', { name: 'X' }, SUPERADMIN),
    ).rejects.toMatchObject({
      status: HttpStatus.NOT_FOUND,
    });
  });

  it('lets an admin update a user of their own tenant (S4)', async () => {
    const { service, store } = createService([
      { id: 'u1', data: () => ({ ...ANA, tenantId: 'tenant-1' }) },
    ]);

    await service.updateUser('u1', { name: 'Renamed' }, adminWith('tenant-1'));

    expect(store.get('u1')?.name).toBe('Renamed');
  });

  it('throws 403 when the admin belongs to another tenant', async () => {
    const { service, store } = createService([
      { id: 'u1', data: () => ({ ...ANA, tenantId: 'tenant-2' }) },
    ]);

    await expect(
      service.updateUser('u1', { name: 'Hacked' }, adminWith('tenant-1')),
    ).rejects.toMatchObject({ status: HttpStatus.FORBIDDEN });
    expect(store.get('u1')?.name).toBe('Ana Pérez');
  });

  it('throws 403 for a tenant-less legacy user (only superadmin manages them)', async () => {
    const { service } = createService([{ id: 'u1', data: () => ANA }]);

    await expect(
      service.updateUser('u1', { name: 'X' }, adminWith('tenant-1')),
    ).rejects.toMatchObject({ status: HttpStatus.FORBIDDEN });
  });

  it('rejects duplicate phone within the same tenant on update (409)', async () => {
    const { service } = createService([
      { id: 'u1', data: () => ({ ...ANA, phone: '911111111', tenantId: 'tenant-1' }) },
      { id: 'u2', data: () => ({ ...ANA, phone: '922222222', tenantId: 'tenant-1' }) },
    ]);

    await expect(
      service.updateUser('u1', { phone: '922222222' }, adminWith('tenant-1')),
    ).rejects.toMatchObject({ status: HttpStatus.CONFLICT });
  });
});

describe('AdminUsersService.getUser', () => {
  it('returns the client user row by key (S4 edit load)', async () => {
    const { service } = createService([{ id: 'u1', data: () => ANA }]);

    const result = await service.getUser('u1', SUPERADMIN);

    expect(result).toEqual({
      id: 'u1',
      name: 'Ana Pérez',
      phone: '+5491111111111',
      role: 'usuario',
      status: 'active',
    });
  });

  it('throws 404 when the client user does not exist', async () => {
    const { service } = createService([]);

    await expect(service.getUser('missing', SUPERADMIN)).rejects.toMatchObject({
      status: HttpStatus.NOT_FOUND,
    });
  });

  it('throws 403 when the admin belongs to another tenant (S4)', async () => {
    const { service } = createService([
      { id: 'u1', data: () => ({ ...ANA, tenantId: 'tenant-2' }) },
    ]);

    await expect(service.getUser('u1', adminWith('tenant-1'))).rejects.toMatchObject({
      status: HttpStatus.FORBIDDEN,
    });
  });

  it('lets an admin read a user of their own tenant', async () => {
    const { service } = createService([
      { id: 'u1', data: () => ({ ...ANA, tenantId: 'tenant-1' }) },
    ]);

    const result = await service.getUser('u1', adminWith('tenant-1'));

    expect(result.id).toBe('u1');
  });

  it('hides user of another tenant when superadmin supplies ?tenantId=', async () => {
    const { service } = createService([
      { id: 'u1', data: () => ({ ...ANA, tenantId: 'tenant-2' }) },
    ]);

    await expect(
      service.getUser('u1', SUPERADMIN, 'tenant-1'),
    ).rejects.toMatchObject({ status: HttpStatus.NOT_FOUND });
  });
});

describe('AdminUsersService.deleteUser', () => {
  it('soft-deletes the client user: writes status=suspended and keeps the doc', async () => {
    const { service, doc, store } = createService([{ id: 'u1', data: () => ANA }]);

    await service.deleteUser('u1', SUPERADMIN);

    expect(doc).toHaveBeenCalledWith('u1');
    const docRef = doc.mock.results[0].value;
    expect(docRef.update).toHaveBeenCalledWith({ status: 'suspended' });
    expect(docRef.delete).not.toHaveBeenCalled();
    expect(store.get('u1')?.status).toBe('suspended');
  });

  it('throws 404 when the client user does not exist', async () => {
    const { service } = createService([]);

    await expect(service.deleteUser('missing', SUPERADMIN)).rejects.toMatchObject({
      status: HttpStatus.NOT_FOUND,
    });
  });

  it('throws 403 when the admin belongs to another tenant and keeps the doc (S4)', async () => {
    const { service, store } = createService([
      { id: 'u1', data: () => ({ ...ANA, tenantId: 'tenant-2' }) },
    ]);

    await expect(service.deleteUser('u1', adminWith('tenant-1'))).rejects.toMatchObject({
      status: HttpStatus.FORBIDDEN,
    });
    expect(store.get('u1')?.status).toBe('active');
  });
});
