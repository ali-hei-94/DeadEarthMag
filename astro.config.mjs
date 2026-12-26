// @ts-check
import { defineConfig } from 'astro/config';

// https://astro.build/config
export default defineConfig({
  site: 'https://deadearthmag.com',
  trailingSlash: 'always',
  build: {
    format: 'directory',
  },
  vite: {
    // the donate box draws its QR code with this; known up front, so the dev server never has to stop and re-prepare it in the middle of a visit
    optimizeDeps: { include: ['qrcode-generator'] },
  },
  i18n: {
    defaultLocale: 'en',
    locales: ['en', 'fa', 'ar'],
    routing: {
      prefixDefaultLocale: true,
      // Root `/` → `/en/` is handled by src/pages/index.astro
      redirectToDefaultLocale: false,
    },
  },
});
