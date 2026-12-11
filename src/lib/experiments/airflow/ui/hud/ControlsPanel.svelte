<script lang="ts">
	import { onMount } from 'svelte';
	import { KEY_CONTROLS, MOUSE_CONTROLS, TOUCH_CONTROLS, TOUCH_QUERY, type ControlGroup } from './cameraControls';
	import Icon from './Icon.svelte';
	import { useHudUi } from './ui.svelte';
	import { returnFocus } from './world';

	/**
	 * The camera's controls, all of them: the mouse's and the keys', or a touch screen's gestures. A modal dialog, as About is, so the
	 * keyboard stays in it until it closes (the close button, or Escape), and the focus goes back to the button that opened it.
	 */
	const ui = useHudUi();
	let dialog: HTMLDialogElement | undefined = $state();
	let touch = $state(false);
	const groups: readonly ControlGroup[] = $derived(touch ? [TOUCH_CONTROLS] : [MOUSE_CONTROLS, KEY_CONTROLS]);

	onMount(() => {
		touch = matchMedia(TOUCH_QUERY).matches;
		const opener = document.activeElement as HTMLElement | null;
		dialog?.showModal();
		return () => returnFocus(opener);
	});
</script>

<dialog class="controls glass deep" bind:this={dialog} aria-labelledby="hud-controls-title" onclose={() => (ui.panel = null)}>
	<header class="head">
		<h2 id="hud-controls-title" class="title">Camera controls</h2>
		<button type="button" class="ibtn" aria-label="Close" onclick={() => dialog?.close()}><Icon name="close" size={20} /></button>
	</header>
	<div class="body scroll">
		{#each groups as group (group.title)}
			<section aria-labelledby="hud-controls-{group.title.split(' ')[0].toLowerCase()}">
				<h3 id="hud-controls-{group.title.split(' ')[0].toLowerCase()}" class="eyebrow">{group.title}</h3>
				<dl>
					{#each group.rows as row (row.input + row.action)}
						<dt><kbd>{row.input}</kbd></dt>
						<dd>{row.action}</dd>
					{/each}
				</dl>
			</section>
		{/each}
	</div>
</dialog>

<style>
	.controls {
		width: min(460px, calc(100vw - 32px));
		max-height: min(86vh, 720px);
		margin: auto;
		padding: 0;
		border: 0;
		color: var(--hud-text);
		overflow: hidden;
		animation: hud-in 240ms var(--hud-ease);
	}
	.controls[open] {
		display: grid;
		grid-template-rows: auto minmax(0, 1fr);
	}
	.controls::backdrop {
		background: rgb(6 10 8 / 0.42);
		-webkit-backdrop-filter: blur(4px);
		backdrop-filter: blur(4px);
	}
	.head {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 16px;
		padding: 14px 14px 12px 24px;
		border-bottom: 1px solid var(--hud-rule);
	}
	.title {
		margin: 0;
		font-family: inherit;
		font-size: 17px;
		font-weight: 700;
		color: var(--hud-text);
	}
	.body {
		display: grid;
		gap: 18px;
		padding: 16px 24px 22px;
	}
	.eyebrow {
		margin: 0 0 8px;
	}
	dl {
		display: grid;
		/* One column width for every group, so the actions line up from the mouse's list to the keys'. */
		grid-template-columns: 9.5em 1fr;
		align-items: baseline;
		gap: 9px 16px;
		margin: 0;
	}
	dt,
	dd {
		margin: 0;
		font-size: 14px;
		line-height: 1.4;
	}
	dd {
		color: var(--hud-text);
	}
	kbd {
		display: inline-block;
		padding: 2px 8px;
		border-radius: 7px;
		background: rgb(255 255 255 / 0.1);
		box-shadow: inset 0 -1px 0 rgb(255 255 255 / 0.12);
		color: var(--hud-text);
		font: inherit;
		font-size: 13px;
		font-weight: 650;
		white-space: nowrap;
	}
	:global(.hud.phone) .controls {
		width: calc(100vw - 16px);
	}
</style>
