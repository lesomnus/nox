import type { ReactNode } from 'react'

/** A component of the app that knows nothing of Nox. */
export function Card({
	title,
	tone = 'calm',
	badge,
	children,
}: {
	title: string
	tone?: 'calm' | 'loud'
	/** Shown next to the title. */
	badge?: ReactNode
	children?: ReactNode
}) {
	return (
		<section className={`card card-${tone}`}>
			<h2>
				{title} {badge}
			</h2>
			{children}
		</section>
	)
}
