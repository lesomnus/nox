import { defineConfig } from '@lesomnus/nox-studio'

export default defineConfig({
	screens: 'src/screens/*.tsx',
	screen: 'src/screens/projects.tsx',
	setup: 'src/studio.ts',
})
