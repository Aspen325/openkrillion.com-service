import { inject } from '@vercel/analytics';

if (process.env.VERCEL_ENV === 'production') {
  inject({
    ...VERCEL_ANALYTICS_OPTIONS,
    beforeSend(event) {
      // Private room invitations include a ?room= code.
      const url = new URL(event.url, location.origin);
      return { ...event, url: url.origin + url.pathname };
    },
  });
}
