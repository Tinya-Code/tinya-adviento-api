import { describe, expect, it, vi } from 'vitest';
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
  const collection = vi.fn((name: string) => (name === 'users' ? { where } : undefined));
  const firebaseService = {
    firestore: { collection },
  } as unknown as FirebaseService;

  return { service: new AdminUsersService(firebaseService), where, collection };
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
