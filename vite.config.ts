import adapter from '@sveltejs/adapter-node';
import { defineConfig } from 'vitest/config';
import { sveltekit } from '@sveltejs/kit/vite';
import { playwright } from '@vitest/browser-playwright';

export default defineConfig({
	plugins: [
		sveltekit({
			compilerOptions: { experimental: { async: true } },
			// adapter-auto only supports some environments, see https://svelte.dev/docs/kit/adapter-auto for a list.
			// If your environment is not supported, or you settled on a specific environment, switch out the adapter.
			// See https://svelte.dev/docs/kit/adapters for more information about adapters.
			adapter: adapter(),
			experimental: { remoteFunctions: true }
		})
	],
	test: {
		include: ['tests/**/*.test.ts'],
		browser: {
			enabled: false,
			provider: playwright(),
			// https://vitest.dev/guide/browser/playwright
			instances: [{ browser: 'chromium' }]
		}
	}
});
