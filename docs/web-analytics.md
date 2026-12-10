# Native Vercel Web Analytics

The production hostname openkrillion-brown.vercel.app loads the Vercel native page-view script from /_vercel/insights/script.js. Homepage, multiplayer, Puffer Party, about and privacy pages use the shared loader. Local development, preview hosts, automated browser tests, Global Privacy Control and Do Not Track are excluded. No custom gameplay events are sent; the pageview filter strips query strings and fragments.

Enable Web Analytics in the project's Analytics tab on Vercel and redeploy. The legacy /_vercel/insights/* endpoints remain supported by the platform alongside the newer unique path. Verify the script returns HTTP 200, visit the production site in a normal browser, and inspect the Analytics dashboard. If the endpoint is still unavailable, check that Analytics is enabled and redeploy. No paid add-on was requested.
