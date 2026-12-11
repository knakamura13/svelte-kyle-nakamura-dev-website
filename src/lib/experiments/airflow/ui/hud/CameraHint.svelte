<script lang="ts">
	import { onMount } from 'svelte';
	import { useAirflow } from '../../experience.svelte';
	import { cameraHintMemory } from '../../load';
	import { useAirflowLoading } from '../../loading.svelte';
	import { MOUSE_HINT, TOUCH_HINT, TOUCH_QUERY } from './cameraControls';
	import Icon from './Icon.svelte';
	import { tooltip } from './tips.svelte';
	import { useHudUi } from './ui.svelte';

	/**
	 * How to move the camera, said once: a small bubble under the top bar, "Drag pan, Right-drag turn, Scroll zoom" (a touch screen's
	 * gestures on one), with a way to the full list. It comes up a moment after the opening's drift ends, or once the visitor's first press
	 * on the world stops it, and waits while a menu, a panel, the Inspector or a carried device is in the way. Only its buttons take the
	 * pointer: a click or a tap on the rest of it reaches the world under it. It goes for good, on this browser, once it is dismissed or the
	 * visitor turns the camera.
	 */
	const experience = useAirflow();
	const ui = useHudUi();
	const loading = useAirflowLoading();
	const memory = cameraHintMemory();

	/** How long after the drift ends the bubble comes up, ms: the world first, then the hint. */
	const DELAY = 1200;

	let gone = $state(true);
	let due = $state(false);
	let touch = $state(false);
	/** How many presses are down on the page: the bubble does not come up under one, whose lift would then land on it rather than on the world. */
	let pressing = $state(0);
	const rows = $derived(touch ? TOUCH_HINT : MOUSE_HINT);
	const revealed = $derived(!loading || loading.phase !== 'loading');
	// The full list it opens is a modal dialog over everything, not in its way: the bubble stays, so the focus goes back to its button.
	const blocked = $derived(!!experience.menu || !!ui.popover || (!!ui.panel && ui.panel !== 'controls') || ui.inspector || !!experience.carry);
	let shown = $state(false);
	// Hidden at once when something is in the way, it comes back only between presses.
	$effect(() => {
		const show = due && !gone && !blocked;
		if (!show) shown = false;
		else if (!pressing) shown = true;
	});

	function dismiss() {
		gone = true;
		memory.remember();
	}

	onMount(() => {
		const down = new Set<number>();
		const press = (event: PointerEvent) => (pressing = down.add(event.pointerId).size);
		// After the press's click, which would otherwise land on the bubble.
		const lift = (event: PointerEvent) => setTimeout(() => (down.delete(event.pointerId), (pressing = down.size)));
		// Before the listeners that close a menu on a press (a popover's adds its own once open), so the press counts before the bubble may show.
		addEventListener('pointerdown', press, true);
		addEventListener('pointerup', lift, true);
		addEventListener('pointercancel', lift, true);
		return () => {
			removeEventListener('pointerdown', press, true);
			removeEventListener('pointerup', lift, true);
			removeEventListener('pointercancel', lift, true);
		};
	});

	onMount(() => {
		gone = memory.gone();
		touch = matchMedia(TOUCH_QUERY).matches;
		const view = document.querySelector<HTMLElement>('.stage-view');
		if (!view || gone) return;
		/** The camera's heading once the drift has let go of it: a turn from there is the visitor's own. */
		let heading: string | null = null;
		let timer: ReturnType<typeof setTimeout> | undefined;
		const read = () => {
			if (view.dataset.opening === 'playing' || view.dataset.state !== 'live') return;
			if (heading === null) {
				heading = view.dataset.yaw ?? null;
				timer = setTimeout(() => (due = true), DELAY);
			} else if (view.dataset.yaw !== heading && !gone) dismiss();
		};
		read();
		const observer = new MutationObserver(read);
		observer.observe(view, { attributes: true, attributeFilter: ['data-opening', 'data-yaw', 'data-state'] });
		return () => {
			observer.disconnect();
			clearTimeout(timer);
		};
	});
</script>

{#if shown && revealed}
	<div class="camera-hint glass" role="note" aria-label="Camera controls" style:top="{ui.insets.top}px">
		<ul>
			{#each rows as row (row.input)}
				<li><kbd>{row.input}</kbd><span>{row.action}</span></li>
			{/each}
		</ul>
		<button type="button" class="more" aria-haspopup="dialog" use:tooltip={{ label: 'All camera controls', hint: 'Every way to move the camera, the keys too.', side: 'bottom' }} onclick={() => ui.open('controls')}>All controls</button>
		<button type="button" class="ibtn close" aria-label="Dismiss the camera hint" use:tooltip={{ label: 'Dismiss', hint: 'It will not come back.', side: 'bottom' }} onclick={dismiss}><Icon name="close" size={14} /></button>
	</div>
{/if}

<style>
	.camera-hint {
		position: fixed;
		left: 50%;
		z-index: 4;
		display: flex;
		align-items: center;
		gap: 6px;
		width: max-content;
		max-width: calc(100vw - 24px);
		padding: 4px 4px 4px 14px;
		border-radius: 16px;
		translate: -50% 0;
		animation: camera-hint-in 520ms var(--hud-ease) backwards;
	}
	ul {
		display: flex;
		flex-wrap: wrap;
		gap: 4px 14px;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	li {
		display: flex;
		align-items: center;
		gap: 6px;
		font-size: 13px;
		color: var(--hud-muted);
		white-space: nowrap;
	}
	kbd {
		padding: 2px 7px;
		border-radius: 7px;
		background: rgb(255 255 255 / 0.1);
		box-shadow: inset 0 -1px 0 rgb(255 255 255 / 0.12);
		color: var(--hud-text);
		font: inherit;
		font-size: 12.5px;
		font-weight: 650;
	}
	/* Only its buttons take the pointer: a tap on its words reaches the world under it. Above the HUD's `.hud .glass`, which turns the
	   pointer back on for every panel. */
	:global(.hud) .camera-hint.glass {
		pointer-events: none;
	}
	button {
		pointer-events: auto;
	}
	.more {
		min-height: 44px;
		margin-left: 8px;
		padding: 0 12px;
		border: 0;
		border-radius: var(--hud-radius-sm);
		background: transparent;
		color: var(--hud-accent);
		font: inherit;
		font-size: 13px;
		font-weight: 700;
		white-space: nowrap;
		cursor: pointer;
		transition:
			background-color 140ms ease,
			transform 140ms ease;
	}
	.more:hover {
		background: var(--hud-hover);
		color: var(--hud-accent-hover);
	}
	.more:active {
		background: var(--hud-press);
		transform: scale(0.96);
	}
	.close {
		color: var(--hud-muted);
	}
	:global(.hud.phone) .camera-hint {
		gap: 2px;
		padding-left: 12px;
	}
	:global(.hud.phone) .more {
		margin-left: 2px;
		padding: 0 8px;
	}
	@keyframes camera-hint-in {
		from {
			opacity: 0;
			translate: -50% -8px;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.camera-hint {
			animation: none;
		}
	}
</style>
