import { defineConfig } from '@lesomnus/nox-studio'

export default defineConfig({
	screens: 'src/screens/*.tsx',
	screen: 'src/screens/account.tsx',
	setup: 'studio/setup.tsx',
})
