import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../../src/app.js';
import prisma from '../../src/database/prisma.js';
import bcrypt from 'bcryptjs';

// Mock Prisma
vi.mock('../../src/database/prisma.js', () => ({
  default: {
    user: {
      findUnique: vi.fn(),
      create: vi.fn()
    }
  }
}));

// Avoid downloading the embedding model when the app loads
vi.mock('../../src/services/strategies/embeddingBased/config.js', () => ({ extractor: vi.fn() }));

describe('Auth API Endpoints', () => {
  beforeEach(() => {
    process.env.JWT_SECRET = 'test_secret';
    vi.clearAllMocks();
  });

  it('should reject a missing password', async () => {
    const res = await request(app).post('/api/auth/login').send({ email: 'test@example.com' });
    expect(res.statusCode).toBe(400);
    expect(res.body.error).toBe('Invalid credentials');
  });

  it('should give the same answer for an unknown email as for a wrong password', async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    const unknown = await request(app).post('/api/auth/login').send({ email: 'nobody@example.com', password: 'whatever1' });

    prisma.user.findUnique.mockResolvedValue({ id: 'u', email: 'a@example.com', password: await bcrypt.hash('right-pass', 10) });
    const wrong = await request(app).post('/api/auth/login').send({ email: 'a@example.com', password: 'wrong-pass' });

    expect(unknown.statusCode).toBe(400);
    expect(wrong.statusCode).toBe(400);
    expect(unknown.body).toEqual(wrong.body);
  });

  it('should reject password login for a Google-only account', async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 'g', email: 'g@example.com', password: null, provider: 'google' });
    const res = await request(app).post('/api/auth/login').send({ email: 'g@example.com', password: 'anything1' });
    expect(res.statusCode).toBe(400);
  });

  it('should authenticate valid user', async () => {
    const hashedPassword = await bcrypt.hash('password123', 10);
    
    // Mock prisma response
    prisma.user.findUnique.mockResolvedValue({
      id: 'mock-uuid',
      email: 'test@example.com',
      password: hashedPassword
    });

    const res = await request(app).post('/api/auth/login').send({
      email: 'test@example.com',
      password: 'password123'
    });

    expect(res.statusCode).toBe(200);
    expect(res.body.token).toBeDefined();
    expect(res.body.message).toBe('Login successful!');
  });
});
