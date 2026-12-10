interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
  /** Exact backend origin for this Worker environment, for example https://api.example.com. */
  BACKEND_URL: string;
}

const API_CACHE_HEADERS = {
  'Cache-Control': 'private, no-store',
  'CDN-Cache-Control': 'no-store',
  'Cloudflare-CDN-Cache-Control': 'no-store',
  'Pragma': 'no-cache',
};

function backendOrigin(value: string | undefined): string | null {
  if (!value) return null;

  try {
    const url = new URL(value);
    const localHttp = url.protocol === 'http:' &&
      ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);

    if ((!localHttp && url.protocol !== 'https:') ||
        url.username || url.password || url.search || url.hash ||
        (url.pathname !== '' && url.pathname !== '/')) {
      return null;
    }

    return url.origin;
  } catch {
    return null;
  }
}

function unavailable(status: 502 | 503, message: string): Response {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...API_CACHE_HEADERS,
    },
  });
}

function trustedProxyHeaders(request: Request): Headers {
  const headers = new Headers(request.headers);
  headers.delete('Origin');
  headers.delete('Host');
  headers.delete('Content-Length');

  // Never forward client-supplied proxy metadata. Cloudflare supplies
  // CF-Connecting-IP at its edge; the backend accepts X-Forwarded-For only
  // when the connecting proxy is explicitly included in its trusted CIDRs.
  for (const name of Array.from(headers.keys())) {
    const lower = name.toLowerCase();
    if (lower === 'forwarded' ||
        lower === 'x-real-ip' ||
        lower.startsWith('x-forwarded-') ||
        lower === 'cf-connecting-ip') {
      headers.delete(name);
    }
  }

  const edgeClientIp = request.headers.get('CF-Connecting-IP')?.trim();
  if (edgeClientIp && /^[0-9a-fA-F:.]+$/.test(edgeClientIp)) {
    headers.set('X-Forwarded-For', edgeClientIp);
  }
  headers.set('Cache-Control', 'no-store');
  return headers;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname.startsWith('/api/')) {
      const origin = backendOrigin(env.BACKEND_URL);
      if (!origin) {
        return unavailable(503, 'Backend is not configured');
      }

      try {
        const backendUrl = new URL(url.pathname + url.search, origin);
        const backendRequest = new Request(backendUrl.toString(), {
          method: request.method,
          headers: trustedProxyHeaders(request),
          body: request.method === 'GET' || request.method === 'HEAD'
            ? undefined
            : request.body,
          redirect: 'manual',
        });
        const upstream = await fetch(backendRequest, { cache: 'no-store' });
        const responseHeaders = new Headers(upstream.headers);
        for (const [name, value] of Object.entries(API_CACHE_HEADERS)) {
          responseHeaders.set(name, value);
        }

        return new Response(upstream.body, {
          status: upstream.status,
          statusText: upstream.statusText,
          headers: responseHeaders,
        });
      } catch {
        // Keep network and configuration details out of public responses.
        return unavailable(502, 'Backend temporarily unavailable');
      }
    }

    return env.ASSETS.fetch(request);
  },
};
