/** The browser only talks to this origin; /api is forwarded to the API, so cookies stay first-party. */
const apiUrl = process.env.API_URL ?? 'http://127.0.0.1:4100';

export default {
  experimental: {
    // The default of 10 MB silently truncates larger uploads. Slightly above the API's 100 MB limit.
    proxyClientMaxBodySize: '101mb',
  },
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${apiUrl}/api/:path*` }];
  },
};
