import { ProjectRow } from '../components/project-row'

export default function Projects() {
	return (
		<main className="flex flex-col gap-4 p-4 text-ink">
			<h1 className="text-lg font-bold">Projects</h1>
			<div className="card flex flex-wrap gap-x-2 gap-y-6 rounded-md p-gutter md:p-8">
				<a href="#all" className="w-3/5 text-brand">
					All projects
				</a>
				<span className="w-1/5">12 open</span>
				<span className="w-3/5">3 waiting</span>
			</div>
			<table className="w-full text-sm">
				<tbody>
					<ProjectRow name="Harbour" open={4} />
				</tbody>
			</table>
		</main>
	)
}
