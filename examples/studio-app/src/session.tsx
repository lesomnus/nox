import { createContext, useContext, type ReactNode } from 'react'

export type Session = {
	user: { name: string; role: 'owner' | 'member' }
	call(method: string, body: unknown): Promise<void>
}

const Current = createContext<Session | null>(null)

export function SessionProvider({ value, children }: { value: Session; children: ReactNode }) {
	return <Current.Provider value={value}>{children}</Current.Provider>
}

export function useSession(): Session {
	const session = useContext(Current)
	if (session === null) throw new Error('Sign in first')
	return session
}
