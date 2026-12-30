import type { ReactNode } from 'react'
import { Spacer, Stack, Text } from '@lesomnus/nox'

/** A component of the app, built from Nox. */
export function InfoRow({
	label,
	strong = false,
	children,
}: {
	label: string
	strong?: boolean
	children?: ReactNode
}) {
	return (
		<Stack direction="row" align="center" gap="sm" className="info-row">
			<Text color="muted">{label}</Text>
			<Spacer />
			<Text weight={strong ? 'semibold' : 'regular'}>{children}</Text>
		</Stack>
	)
}
