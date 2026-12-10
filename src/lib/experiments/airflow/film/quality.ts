import type { Quality } from '../scene/look/quality';
import type { Shot } from './shot';

/**
 * What a frame of a film is drawn with: the live page's high tier, with the shot's own numbers for the streaks, the smoke's march and
 * the shadow map, ambient occlusion at the shot's samples, the smoke marched at the size of the picture (the page marches at half),
 * and the shot's `scale` device pixels to each pixel of its frame, which a film is free to supersample.
 */
export function filmQuality(shot: Shot, base: Quality): Quality {
	const { look } = shot;
	return {
		...base,
		tier: 'high',
		pixelRatio: shot.scale,
		shadows: { size: look.shadowSize, radius: 3 },
		ao: { scale: 1, samples: look.aoSamples },
		anisotropy: 16,
		air: { streaks: { count: look.streaks, pixels: look.streakPixels, opacity: look.streakOpacity, width: (0.014 * look.streakPixels[0]) / 1.6 }, smokeSteps: look.smokeSteps, marchScale: 1 }
	};
}
