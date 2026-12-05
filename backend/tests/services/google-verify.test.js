import { describe, it, expect, vi, beforeEach } from 'vitest';
import prisma from '../../src/database/prisma.js';
import { googleVerify } from '../../src/config/passport.js';

vi.mock('../../src/database/prisma.js', () => ({
  default: { user: { findUnique: vi.fn(), update: vi.fn(), create: vi.fn() } }
}));

const profile = (overrides = {}) => ({
  id: 'google-123',
  displayName: 'Owner',
  emails: [{ value: 'owner@example.com', verified: true }],
  ...overrides,
});

const run = (p) => new Promise((resolve) =>
  googleVerify('at', 'rt', p, (err, user) => resolve({ err, user })));

describe('googleVerify (account linking)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('refuses an email Google has not verified', async () => {
    const { err, user } = await run(profile({ emails: [{ value: 'owner@example.com', verified: false }] }));
    expect(err).toBeNull();
    expect(user).toBe(false);
    expect(prisma.user.update).not.toHaveBeenCalled();
    expect(prisma.user.create).not.toHaveBeenCalled();
  });

  it('removes any existing password when linking to a password account', async () => {
    prisma.user.findUnique
      .mockResolvedValueOnce(null) // no account with this googleId
      .mockResolvedValueOnce({ id: 'u1', email: 'owner@example.com', password: 'attacker-hash', googleId: null });
    prisma.user.update.mockResolvedValue({ id: 'u1' });

    const { user } = await run(profile());

    expect(user).toEqual({ id: 'u1' });
    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: 'u1' },
      data: { googleId: 'google-123', provider: 'google', password: null },
    });
  });

  it('refuses to re-point an account linked to a different Google identity', async () => {
    prisma.user.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'u1', email: 'owner@example.com', googleId: 'google-other' });

    const { user } = await run(profile());

    expect(user).toBe(false);
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('signs in a returning Google user without changes', async () => {
    prisma.user.findUnique.mockResolvedValueOnce({ id: 'u1', googleId: 'google-123' });
    const { user } = await run(profile());
    expect(user).toEqual({ id: 'u1', googleId: 'google-123' });
    expect(prisma.user.update).not.toHaveBeenCalled();
  });
});
