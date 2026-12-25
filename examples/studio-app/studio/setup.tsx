import { defineSetup } from '@lesomnus/nox-studio'
import { SessionProvider } from '#app/session.js'
import '#app/app.css'

// Somebody to be signed in as, and a store that only this page has.
const session = {
	user: { name: 'Ada Example', role: 'owner' as const },
	call: async () => {},
}

export default defineSetup({
	wrapper: ({ children }) => <SessionProvider value={session}>{children}</SessionProvider>,
	screens: {
		'src/screens/account.tsx': {
			export: 'AccountScreen',
			props: { account: { id: 'a-1', name: 'Northwind', plan: 'Team' } },
		},
	},
})
