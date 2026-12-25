import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { ThemeProvider } from '@lesomnus/nox'
import '@lesomnus/nox/styles.css'
import { SessionProvider } from './session'
import { AccountScreen } from './screens/account'
import Orders from './screens/orders'
import './app.css'

const session = {
	user: { name: 'Ada Example', role: 'owner' as const },
	call: async (method: string, body: unknown) => {
		await fetch(`/api/${method}`, { method: 'POST', body: JSON.stringify(body) })
	},
}

createRoot(document.getElementById('root')!).render(
	<StrictMode>
		<ThemeProvider>
			<SessionProvider value={session}>
				{location.pathname === '/orders' ? (
					<Orders />
				) : (
					<AccountScreen account={{ id: 'a-1', name: 'Northwind', plan: 'Team' }} />
				)}
			</SessionProvider>
		</ThemeProvider>
	</StrictMode>,
)
