import { useState } from 'react'
import { Button, Dialog, Section, Stack, Text } from '@lesomnus/nox'
import { InfoRow } from '#app/components/info-row'
import { useSession } from '#app/session'

type Account = { id: string; name: string; plan: string }

/** Shown for longer than anyone needs. */
export const REFRESH_MS = 30_000

export function AccountScreen({ account }: { account: Account }) {
	const { user, call } = useSession()
	const [saving, setSaving] = useState(false)
	const [asking, setAsking] = useState(false)
	const gap = user.role === 'owner' ? 12 : 8

	// Only an owner may do this. The server checks it again.
	const save = async () => {
		if (user.role !== 'owner' || saving) return
		setSaving(true)
		try {
			await call('account.save', { id: account.id })
		} finally {
			setSaving(false)
		}
	}

	return (
		<>
			<Section aria-label="Account" className="screen">
				<Stack gap={16} padding={8} width={360}>
					<Text as="h1" variant="heading">
						Account
					</Text>
					<InfoRow label="Region">{__REGION__}</InfoRow>
					<InfoRow label="Plan" strong>
						{account.plan}
					</InfoRow>
					<Stack direction="row" gap={gap}>
						<Text>{account.name}</Text>
						<Text color="muted">Signed in as {user.name}</Text>
					</Stack>
					<Stack direction="row" gap="sm">
						<Button type="button" loading={saving} onClick={() => void save()}>
							Save
						</Button>
						{user.role === 'owner' && (
							<Button type="button" onClick={() => setAsking(true)}>
								Close account
							</Button>
						)}
					</Stack>
				</Stack>
			</Section>
			<Dialog open={asking} onClose={() => setAsking(false)} aria-label="Close account">
				<Button type="button" onClick={() => setAsking(false)}>
					Keep it
				</Button>
			</Dialog>
		</>
	)
}
