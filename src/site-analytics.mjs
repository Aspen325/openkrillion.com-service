import { inject } from '@vercel/analytics';

// Production builds also run the browser audit on a local loopback server.
// Never inject tracking into automated browsers or local development.
if (process.env.VERCEL_ENV === 'production' && !navigator.webdriver && !['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)) {
  inject({
    ...VERCEL_ANALYTICS_OPTIONS,
    beforeSend(event) {
      // Private room invitations include a ?room= code.
      const url = new URL(event.url, location.origin);
      return { ...event, url: url.origin + url.pathname };
    },
  });
}
