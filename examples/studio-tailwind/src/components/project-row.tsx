export function ProjectRow({ name, open = 0 }: { name: string; open?: number }) {
	return (
		<tr className="border-t">
			<td className="py-2 pr-4">{name}</td>
			<td className="py-2">{open}</td>
		</tr>
	)
}
