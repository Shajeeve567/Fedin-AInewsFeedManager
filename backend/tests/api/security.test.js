import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import app from '../../src/app.js';
import prisma from '../../src/database/prisma.js';
import { getPersonalizedFeed } from '../../src/services/feed-service.js';

vi.mock('../../src/database/prisma.js', () => ({
  default: {
    user: { findUnique: vi.fn(), create: vi.fn(), update: vi.fn() },
    article: { findUnique: vi.fn(), findMany: vi.fn(), count: vi.fn() },
    source: { findMany: vi.fn(), findUnique: vi.fn(), findFirst: vi.fn(), create: vi.fn(), delete: vi.fn() },
    userSource: { findMany: vi.fn(), findUnique: vi.fn(), upsert: vi.fn() },
    userInteraction: { upsert: vi.fn() },
  }
}));
vi.mock('../../src/queues/summaryQueue.js', () => ({ summaryQueue: { add: vi.fn() } }));
vi.mock('../../src/services/strategies/embeddingBased/config.js', () => ({ extractor: vi.fn() }));
vi.mock('../../src/services/feed-service.js', () => ({
  getPersonalizedFeed: vi.fn().mockResolvedValue({ data: [], meta: {} })
}));
vi.mock('../../src/services/preference-engine.js', () => ({ updateScores: vi.fn() }));
vi.mock('../../src/services/fetcher.js', () => ({ fetchSource: vi.fn().mockResolvedValue() }));

process.env.JWT_SECRET = 'test_secret';
const tokenFor = (userId, role = 'USER') =>
  `Bearer ${jwt.sign({ userId, email: `${userId}@example.com`, role }, 'test_secret')}`;

describe('Security: authentication and ownership', () => {
  beforeEach(() => vi.clearAllMocks());

  it('rejects anonymous requests to protected routes', async () => {
    for (const [method, path] of [
      ['get', '/api/sources'],
      ['delete', '/api/sources/1'],
      ['get', '/api/users/someone'],
      ['get', '/api/users/someone/sources'],
      ['get', '/api/articles'],
      ['post', '/api/articles/1/interact'],
      ['get', '/api/feed'],
    ]) {
      const res = await request(app)[method](path);
      expect(res.statusCode, `${method} ${path}`).toBe(401);
    }
  });

  it('rejects a token signed with the wrong secret', async () => {
    const forged = jwt.sign({ userId: 'u1', role: 'ADMIN' }, 'not-the-secret');
    const res = await request(app).get('/api/sources').set('Authorization', `Bearer ${forged}`);
    expect(res.statusCode).toBe(401);
  });

  it('keeps the shared source catalogue admin-only', async () => {
    const asUser = await request(app).delete('/api/sources/1').set('Authorization', tokenFor('u1'));
    expect(asUser.statusCode).toBe(403);
    expect(prisma.source.delete).not.toHaveBeenCalled();

    prisma.source.findMany.mockResolvedValue([]);
    const asAdmin = await request(app).get('/api/sources').set('Authorization', tokenFor('admin', 'ADMIN'));
    expect(asAdmin.statusCode).toBe(200);
  });

  it("blocks access to another user's account and subscriptions", async () => {
    for (const [method, path] of [
      ['get', '/api/users/victim'],
      ['put', '/api/users/victim/preferences'],
      ['get', '/api/users/victim/sources'],
      ['post', '/api/users/victim/sources'],
      ['delete', '/api/users/victim/sources/1'],
    ]) {
      const res = await request(app)[method](path).set('Authorization', tokenFor('attacker'));
      expect(res.statusCode, `${method} ${path}`).toBe(403);
    }
  });

  it('never selects the password hash when returning a user', async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 'u1', email: 'u1@example.com' });
    const res = await request(app).get('/api/users/u1').set('Authorization', tokenFor('u1'));

    expect(res.statusCode).toBe(200);
    const { select } = prisma.user.findUnique.mock.calls[0][0];
    expect(select).toBeDefined();
    expect(select.password).toBeUndefined();
    expect(select.googleId).toBeUndefined();
  });

  it("serves the logged-in user's feed, ignoring ?userId=", async () => {
    const res = await request(app).get('/api/feed?userId=victim').set('Authorization', tokenFor('me'));
    expect(res.statusCode).toBe(200);
    expect(getPersonalizedFeed).toHaveBeenCalledWith('me', expect.anything());
  });

  it('records interactions for the logged-in user, ignoring body.userId', async () => {
    prisma.article.findUnique.mockResolvedValue({ id: 1, title: 't' });
    const res = await request(app)
      .post('/api/articles/1/interact')
      .set('Authorization', tokenFor('me'))
      .send({ userId: 'victim', type: 'LIKE' });

    expect(res.statusCode).toBe(200);
    expect(prisma.userInteraction.upsert.mock.calls[0][0].create.userId).toBe('me');
  });
});

describe('Security: registration', () => {
  beforeEach(() => vi.clearAllMocks());

  it('ignores a requested ADMIN role', async () => {
    prisma.user.create.mockResolvedValue({});
    const res = await request(app)
      .post('/api/auth/register')
      .send({ email: 'new@example.com', password: 'long-enough-pw', role: 'ADMIN' });

    expect(res.statusCode).toBe(201);
    expect(prisma.user.create.mock.calls[0][0].data.role).toBe('USER');
  });

  it('validates email and password on the server', async () => {
    const badEmail = await request(app).post('/api/auth/register').send({ email: 'nope', password: 'long-enough-pw' });
    const shortPw = await request(app).post('/api/auth/register').send({ email: 'a@example.com', password: 'short' });
    expect(badEmail.statusCode).toBe(400);
    expect(shortPw.statusCode).toBe(400);
    expect(prisma.user.create).not.toHaveBeenCalled();
  });

  it('rate-limits repeated auth attempts', async () => {
    let last;
    for (let i = 0; i < 25; i++) {
      last = await request(app).post('/api/auth/register').send({});
    }
    expect(last.statusCode).toBe(429);
  });
});

describe('Security: custom feed URLs', () => {
  beforeEach(() => vi.clearAllMocks());

  it('rejects internal addresses before saving or fetching', async () => {
    for (const url of [
      'http://127.0.0.1/feed',
      'http://localhost:6379/',
      'http://169.254.169.254/latest/meta-data/',
      'http://[::1]/feed',
      'file:///etc/passwd',
    ]) {
      const res = await request(app)
        .post('/api/users/me/sources/custom')
        .set('Authorization', tokenFor('me'))
        .send({ name: 'x', url, type: 'RSS' });
      expect(res.statusCode, url).toBe(400);
    }
    expect(prisma.source.create).not.toHaveBeenCalled();
  });
});
