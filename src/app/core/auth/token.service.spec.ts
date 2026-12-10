import { TokenService } from './token.service';

describe('TokenService', () => {
  let service: TokenService;

  const encodeBase64Url = (value: unknown): string =>
    btoa(JSON.stringify(value))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');

  const tokenWithPayload = (payload: unknown): string =>
    `${encodeBase64Url({ alg: 'HS256', typ: 'JWT' })}.${encodeBase64Url(payload)}.signature`;

  beforeEach(() => {
    sessionStorage.clear();
    service = new TokenService();
  });

  afterEach(() => {
    sessionStorage.clear();
  });

  it('stores and replaces access and refresh tokens in sessionStorage', () => {
    service.setToken('access-token-one');
    service.setRefreshToken('refresh-token-one');
    service.setToken('access-token-two');
    service.setRefreshToken('refresh-token-two');

    expect(service.getToken()).toBe('access-token-two');
    expect(service.getRefreshToken()).toBe('refresh-token-two');
    expect(localStorage.getItem('access_token')).toBeNull();
  });

  it('decodes JWT base64url payloads and resolves the role and identity', () => {
    const token = tokenWithPayload({
      sub: '42',
      role: 'STUDENT',
      iat: Math.floor(Date.now() / 1000) - 10,
      exp: Math.floor(Date.now() / 1000) + 3600
    });

    service.setToken(token);

    expect(service.getPayload()?.sub).toBe('42');
    expect(service.getRole()).toBe('STUDENT');
    expect(service.getIdentitySubject()).toBe('42');
    expect(service.hasToken()).toBe(true);
  });

  it('rejects malformed, incomplete and expired JWTs', () => {
    service.setToken('not-a-jwt');
    expect(service.hasToken()).toBe(false);

    service.setToken(tokenWithPayload({
      sub: '42',
      role: 'STUDENT',
      iat: Math.floor(Date.now() / 1000) - 10
    }));
    expect(service.hasToken()).toBe(false);

    service.setToken(tokenWithPayload({
      sub: '42',
      role: 'STUDENT',
      iat: Math.floor(Date.now() / 1000) - 3600,
      exp: Math.floor(Date.now() / 1000) - 1
    }));
    expect(service.isTokenExpired()).toBe(true);
    expect(service.hasToken()).toBe(false);
  });

  it('clears both tokens together', () => {
    service.setToken('access-token');
    service.setRefreshToken('refresh-token');

    service.removeAllTokens();

    expect(service.getToken()).toBeNull();
    expect(service.getRefreshToken()).toBeNull();
  });
});
