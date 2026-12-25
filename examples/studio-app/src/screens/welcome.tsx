import { Card } from '#app/components/card.js'

/** Plain HTML, inline styles and the app's own components. */
export default function Welcome() {
	return (
		<main style={{ display: 'flex', flexDirection: 'column', gap: 16, padding: 24 }}>
			<h1 className="title">Welcome</h1>
			<p style={{ color: '#666666', fontSize: 14 }}>Everything at a glance.</p>
			<Card title="Next steps">
				<ul>
					<li>Invite your team</li>
					<li>Choose a plan</li>
				</ul>
			</Card>
		</main>
	)
}
