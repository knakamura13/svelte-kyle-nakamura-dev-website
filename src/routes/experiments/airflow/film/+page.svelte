<script lang="ts">
	import { onMount } from 'svelte';
	import { DEVICE_MODELS } from '$lib/experiments/airflow/devices/catalog';
	import { engineLoader } from '$lib/experiments/airflow/engine';
	import { provideAirflow } from '$lib/experiments/airflow/experience.svelte';
	import { Director, type FilmFrame, type FilmInfo } from '$lib/experiments/airflow/film/director';
	import { filmQuality } from '$lib/experiments/airflow/film/quality';
	import { problemWith, shotFromSearch } from '$lib/experiments/airflow/film/shot';
	import { plans } from '$lib/experiments/airflow/homes/plans';
	import { SCENARIOS } from '$lib/experiments/airflow/scenarios';
	import { QUALITY } from '$lib/experiments/airflow/scene/look/quality';
	import type { AirflowStage } from '$lib/experiments/airflow/scene/look/stage';
	import { stage } from '$lib/experiments/ui/stage';

	/**
	 * The offline render mode's page. It is not linked from anywhere: `scripts/airflow-film.ts` opens it in a browser of the size of the
	 * shot's frame, and drives `window.__airflowFilm` frame by frame. The world is the live page's own (the same scene, solver and air),
	 * built on the shot's grid and drawn at the shot's quality, with nothing of the page's HUD, and no frame loop: it draws when told to.
	 */
	const shot = shotFromSearch(location.search);
	const problem = shot ? problemWith(shot) : 'There is no shot with that id.';
	if (!shot || problem) throw new Error(problem ?? 'No shot.');
	const scenario = SCENARIOS.find((s) => s.id === shot.scenario);
	if (!scenario) throw new Error(`There is no Scenario called ${shot.scenario}.`);

	let filmStage: AirflowStage | null = null;
	const hooks = { report() {}, revealed() {}, failed() { throw new Error('The film’s world could not load.'); }, opening: () => 'none' as const };
	const load = engineLoader(hooks, { cell: shot.cell, seed: shot.seed, quality: filmQuality(shot, QUALITY.high) });
	const experience = provideAirflow({
		load: async () => {
			const build = await load();
			return () => (filmStage = build() as AirflowStage);
		},
		plans,
		models: DEVICE_MODELS,
		scenarios: SCENARIOS,
		initial: null,
		defaultScenario: scenario.id,
		link: () => ''
	});
	// The clock never runs: the film steps the air itself.
	experience.clock.paused = true;

	const director = new Director(shot, () => filmStage);
	const readout = $derived(experience.readout);

	onMount(() => {
		const stop = experience.start('metric');
		// The scenario's own view (its overlay and walls) is the film's, as the live page opens it.
		Reflect.set(window, '__airflowFilm', {
			shot,
			start: (): Promise<FilmInfo> => director.start(),
			next: (draw = true): Promise<FilmFrame> => director.next(draw),
			summary: () => ({ fastest: director.fastest, outran: director.outran })
		});
		return () => {
			Reflect.deleteProperty(window, '__airflowFilm');
			stop();
		};
	});
</script>

<svelte:head>
	<title>Airflow film: {shot.name}</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<div class="film" style:width="{shot.width}px" style:height="{shot.height}px" data-sim={readout.status}>
	<div class="stage-view airflow-stage" role="img" aria-label={shot.name} data-state="pending" use:stage={{ experience, scene: 'airflow', params: experience, readout }}>
		<div class="stage-labels" aria-hidden="true"></div>
	</div>
</div>

<style>
	:global(html),
	:global(body) {
		margin: 0;
		background: #000;
	}
	.film {
		position: relative;
		overflow: hidden;
	}
	/* The site's `.stage-view` sizes itself to the window; here the frame is the shot's, to the pixel. */
	.film :global(.stage-view) {
		position: absolute;
		inset: 0;
		height: auto;
		aspect-ratio: auto;
	}
	.film :global(canvas) {
		display: block;
		width: 100%;
		height: 100%;
	}
	/* A film shows no names: the labels the live page lays over the world stay out of the frame. */
	.film :global(.stage-labels) {
		display: none;
	}
</style>
