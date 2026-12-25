import * as Nox from '@lesomnus/nox'
import { useSession } from '#app/session.js'

const orders = [
	{ id: 1, name: 'Paper' },
	{ id: 2, name: 'Ink' },
]

export default function Orders() {
	const { call } = useSession()
	return (
		<Nox.Stack gap="md" padding={12}>
			<Nox.Text as="h1" variant="heading">
				Orders
			</Nox.Text>
			{orders.map((order) => (
				<Nox.Stack key={order.id} direction="row" gap={8}>
					<Nox.Text>{order.name}</Nox.Text>
					<Nox.Button type="button" onClick={() => void call('order.send', order)}>
						Send
					</Nox.Button>
				</Nox.Stack>
			))}
		</Nox.Stack>
	)
}
