import { Stack, Text } from '@lesomnus/nox'

type Line = { name: string; price: number }

/** Throws without its data, which only the app has. Studio takes it from "Preview states". */
export default function Invoice({
	invoice,
	note,
}: {
	invoice: { number: string; lines: Line[] }
	note?: string
}) {
	const total = invoice.lines.reduce((sum, line) => sum + line.price, 0)
	return (
		<Stack gap="sm" padding={16}>
			<Text variant="heading">Invoice {invoice.number}</Text>
			{invoice.lines.map((line) => (
				<Text key={line.name}>
					{line.name}: {line.price}
				</Text>
			))}
			<Text>Total: {total}</Text>
			{note && <Text color="muted">{note}</Text>}
		</Stack>
	)
}
