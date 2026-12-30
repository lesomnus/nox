import { defineConfig } from '@lesomnus/nox-studio'

export default defineConfig({
	screens: 'src/screens/*.tsx',
	screen: 'src/screens/projects.tsx',
	setup: 'src/studio.ts',
	// An experiment of Studio: values become classes instead of styles.
	tailwind: true,
})
