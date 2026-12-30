import { defineConfig } from '@lesomnus/nox-studio'

export default defineConfig({
	screens: 'src/screens/*.tsx',
	screen: 'src/screens/account.tsx',
	setup: 'studio/setup.tsx',
	// Studio finds what the screens import. This is for what it cannot know, and for components
	// that no screen uses yet.
	components: {
		'src/components/card.tsx#Card': {
			group: 'Cards',
			props: { title: 'New card' },
			presets: [{ label: 'Loud card', props: { title: 'Look here', tone: 'loud' } }],
		},
		'src/components/plan-badge.tsx': { props: { plan: 'Team' }, hidden: ['trial'] },
	},
})
