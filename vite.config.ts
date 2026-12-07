import { defineConfig, type UserConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  // For GitHub Pages: use '/train.eta/' for this project repo
  // or '/' if deploying to a user/org page
  base: process.env.VITE_BASE_URL || '/train.eta/',
  server: {
    proxy: {
      '/api/bus': {
        target: 'https://rt.data.gov.hk/v1/transport/mtr/bus/getSchedule',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/bus/, '')
      }
    }
  },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        name: 'Train.ETA — Hong Kong Transit Arrival Times',
        short_name: 'Train.ETA',
        description: 'Live arrival times for Hong Kong MTR, Light Rail, MTR Bus, KMB, Citybus, Green Minibus, and NLB.',
        theme_color: '#1a1a1a',
        background_color: '#1a1a1a',
        display: 'standalone',
        scope: '/train.eta/',
        start_url: '/train.eta/',
        icons: [
          {
            src: '/train.eta/pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png',
          },
          {
            src: '/train.eta/pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
          },
          {
            src: '/train.eta/pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable',
          },
        ],
      },
      workbox: {
        skipWaiting: true,
        clientsClaim: true,
        globPatterns: ['**/*.{js,css,html,ico,png,svg,json}'],
        globIgnores: ['data/**'],
        runtimeCaching: [
          {
            urlPattern: /\/data\/.*\.json$/i,
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'transit-catalog-cache',
              expiration: {
                maxEntries: 30,
                maxAgeSeconds: 60 * 60 * 24 * 7, // 7 days
              },
            }
          },
          {
            urlPattern: /^https:\/\/(rt\.data\.gov\.hk|data\.etabus\.gov\.hk|data\.etagmb\.gov\.hk)\/.*/i,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'api-eta-cache',
              expiration: {
                maxEntries: 120,
                maxAgeSeconds: 60 * 5, // 5 minutes max to prevent stale data
              },
              networkTimeoutSeconds: 5,
            }
          }
        ]
      }
    })
  ],
  test: {
    environment: 'jsdom',
    setupFiles: ['src/vitest.setup.ts'],
    globals: true,
  },
} as UserConfig)
