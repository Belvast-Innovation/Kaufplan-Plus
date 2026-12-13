import { defineConfig } from "cf/config";

// The site is a Worker that only serves static files: `cf deploy ../web/dist`.
//
// Only the custom domain serves it. Access to that domain is restricted in Cloudflare Access
// (not configured here), so the addresses Cloudflare would add on its own stay switched off:
// they would bypass the sign-in.
export default defineConfig({
  worker: {
    name: "kaufplan-plus",
    compatibilityDate: "2026-12-08",
    domains: ["kpp.belvast.de"],
    workersDev: false,
    previewUrls: false,
  },
});
