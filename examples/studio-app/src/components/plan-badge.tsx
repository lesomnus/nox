export default function PlanBadge({
	plan,
	seats = 1,
	trial = false,
}: {
	plan: 'Free' | 'Team' | 'Business'
	seats?: number
	trial?: boolean
}) {
	return (
		<span className="badge">
			{plan} · {seats} {seats === 1 ? 'seat' : 'seats'}
			{trial && ' (trial)'}
		</span>
	)
}
