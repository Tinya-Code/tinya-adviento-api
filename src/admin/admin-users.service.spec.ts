import { describe, expect, it, vi } from 'vitest';
import { HttpStatus } from '@nestjs/common';
import type { FirebaseService } from '../firebase/firebase.service.js';
import { AdminUsersService } from './admin-users.service.js';

const ANA = {
  name: 'Ana Pérez',
  phone: '+5491111111111',
  role: 'usuario',
  active: true,
};

function createService(docs: Array<{ id: string; data: () => Record<string, unknown> }>) {
  const where = vi.fn(() => ({ get: async () => ({ docs }) }));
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

    await service.listUsers();

    expect(where).toHaveBeenCalledOnce();
    expect(where).toHaveBeenCalledWith('role', '==', 'usuario');
  });

  it('maps client rows to id, name, phone, role and active', async () => {
    const { service } = createService([{ id: 'u1', data: () => ANA }]);

    const result = await service.listUsers();

    expect(result).toEqual([
      { id: 'u1', name: 'Ana Pérez', phone: '+5491111111111', role: 'usuario', active: true },
    ]);
  });

  it('sorts rows by name so the list is deterministic', async () => {
    const { service } = createService([
      { id: 'u_zoe', data: () => ({ ...ANA, name: 'Zoe' }) },
      { id: 'u_ana', data: () => ANA },
      { id: 'u_beto', data: () => ({ ...ANA, name: 'Beto' }) },
    ]);

    const result = await service.listUsers();

    expect(result.map((row) => row.name)).toEqual(['Ana Pérez', 'Beto', 'Zoe']);
  });

  it('defaults missing name and phone to an empty string', async () => {
    const { service } = createService([
      { id: 'u_min', data: () => ({ role: 'usuario', active: true }) },
    ]);

    const result = await service.listUsers();

    expect(result).toEqual([{ id: 'u_min', name: '', phone: '', role: 'usuario', active: true }]);
  });
});

describe('AdminUsersService.updateUser', () => {
  it('updates name and stores the phone as digits only (+54 9 11 2345678 -> 549112345678)', async () => {
    const { service, doc, store } = createService([{ id: 'u1', data: () => ANA }]);
    const dto = { name: 'Ana Updated', phone: '+54 9 11 2345678' };

    const result = await service.updateUser('u1', dto);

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
      active: true,
    });
  });

  it('keeps the current phone when the update omits it', async () => {
    const { service, doc, store } = createService([{ id: 'u1', data: () => ANA }]);

    await service.updateUser('u1', { name: 'Ana Updated' });

    const docRef = doc.mock.results[0].value;
    expect(docRef.update).toHaveBeenCalledWith({ name: 'Ana Updated' });
    expect(store.get('u1')?.phone).toBe('+5491111111111');
  });

  it('throws 404 when the client user does not exist', async () => {
    const { service } = createService([]);

    await expect(service.updateUser('missing', { name: 'X' })).rejects.toMatchObject({
      status: HttpStatus.NOT_FOUND,
    });
  });
});

describe('AdminUsersService.deleteUser', () => {
  it('deletes the client user doc', async () => {
    const { service, doc, store } = createService([{ id: 'u1', data: () => ANA }]);

    await service.deleteUser('u1');

    expect(doc).toHaveBeenCalledWith('u1');
    const docRef = doc.mock.results[0].value;
    expect(docRef.delete).toHaveBeenCalledOnce();
    expect(store.has('u1')).toBe(false);
  });

  it('throws 404 when the client user does not exist', async () => {
    const { service } = createService([]);

    await expect(service.deleteUser('missing')).rejects.toMatchObject({
      status: HttpStatus.NOT_FOUND,
    });
  });
});
