import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Component/DOM test configuration. Kept separate from vite.config.js so the
// production build stays untouched and Tailwind is not compiled for tests.
export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    globals: true,
    include: ['tests/client/**/*.test.jsx', 'tests/client/**/*.test.js'],
    setupFiles: ['tests/client/setup.js'],
    restoreMocks: true,
    pool: 'forks',
    // The first test in a file dynamically imports the whole App graph inside
    // the test body; on a slow CI/sandbox CPU that cold import alone can pass
    // the 5s default and fail an otherwise green suite. Assertions are
    // unchanged — only the ceiling is raised.
    testTimeout: 30000,
    hookTimeout: 30000,
  },
});
