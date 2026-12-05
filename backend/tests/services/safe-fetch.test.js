import { describe, it, expect, afterAll, beforeAll } from 'vitest';
import http from 'node:http';
import { isBlockedAddress, parsePublicUrl, safeFetchText, UnsafeUrlError } from '../../src/utils/safe-fetch.js';

describe('isBlockedAddress', () => {
  it.each([
    '127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.169.254',
    '100.64.0.1', '0.0.0.0', '255.255.255.255',
    '::1', '::', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '::ffff:7f00:1',
  ])('blocks %s', (ip) => expect(isBlockedAddress(ip)).toBe(true));

  it.each(['8.8.8.8', '1.1.1.1', '2606:4700:4700::1111'])('allows %s', (ip) =>
    expect(isBlockedAddress(ip)).toBe(false));

  it('treats non-IPs as blocked', () => expect(isBlockedAddress('example.com')).toBe(true));
});

describe('parsePublicUrl', () => {
  it.each([
    'file:///etc/passwd',
    'ftp://example.com/feed',
    'gopher://example.com',
    'http://localhost/feed',
    'http://api.localhost/feed',
    'http://127.0.0.1/feed',
    'http://2130706433/feed',      // 127.0.0.1 as a decimal number
    'http://0x7f.1/feed',          // 127.0.0.1 in hex shorthand
    'http://[::1]/feed',
    'http://[::ffff:127.0.0.1]/',
    'http://user:pass@example.com/feed',
    'not a url',
  ])('rejects %s', (url) => expect(() => parsePublicUrl(url)).toThrow(UnsafeUrlError));

  it('accepts a normal public URL', () => {
    expect(parsePublicUrl('https://example.com/rss.xml').hostname).toBe('example.com');
  });
});

describe('safeFetchText', () => {
  let server;
  let port;

  beforeAll(async () => {
    server = http.createServer((req, res) => res.end('<rss></rss>'));
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    port = server.address().port;
  });
  afterAll(() => new Promise((r) => server.close(r)));

  it('refuses to fetch from a server on this machine', async () => {
    await expect(safeFetchText(`http://127.0.0.1:${port}/`)).rejects.toThrow(UnsafeUrlError);
  });
});
