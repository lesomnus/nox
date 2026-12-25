import type { ReactNode } from 'react'

/** A component of the app that knows nothing of Nox. */
export function Card({
	title,
	tone = 'calm',
	children,
}: {
	title: string
	tone?: 'calm' | 'loud'
	children?: ReactNode
}) {
	return (
		<section className={`card card-${tone}`}>
			<h2>{title}</h2>
			{children}
		</section>
	)
}
