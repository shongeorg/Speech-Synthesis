export default defineNuxtConfig({
  compatibilityDate: '2026-12-07',
  devtools: { enabled: false },
  css: ['~/assets/css/main.css'],
  app: {
    head: {
      htmlAttrs: { lang: 'en' },
      title: 'Speech Library',
      meta: [
        { name: 'viewport', content: 'width=device-width, initial-scale=1.0' },
        { name: 'color-scheme', content: 'dark' },
        { name: 'theme-color', content: '#0f1115' },
        {
          name: 'description',
          content: 'Search, save and listen to books with a built-in reader.',
        },
      ],
      link: [{ rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' }],
    },
  },
  devServer: { port: 3000 },
  nitro: { preset: process.env.NITRO_PRESET || 'node-server' },
  typescript: { strict: false },
})
