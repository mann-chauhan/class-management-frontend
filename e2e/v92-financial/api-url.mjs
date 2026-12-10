export function resolveV92ApiUrl(apiBase, endpoint) {
  const base = new URL(apiBase);
  const prefix = base.pathname.replace(/\/+$/, '');
  if (base.origin !== 'http://127.0.0.1:8081'
      || prefix !== '/api/v1'
      || base.username || base.password || base.search || base.hash) {
    throw new Error('API_BASE_REJECTED');
  }
  if (typeof endpoint !== 'string' || !endpoint.startsWith('/') || endpoint.startsWith('//')) {
    throw new Error('API_ENDPOINT_REJECTED');
  }

  const resolved = new URL(endpoint.slice(1), `${base.origin}${prefix}/`);
  if (resolved.origin !== base.origin || !resolved.pathname.startsWith(`${prefix}/`)) {
    throw new Error('API_ENDPOINT_REJECTED');
  }
  return resolved.href;
}
