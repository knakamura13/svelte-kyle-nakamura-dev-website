import { PURIFIER_MARKS } from './model';
import { CFM, type DeviceModel, type FanModel, type PurifierModel } from './types';

/**
 * Real fans with the airflow their makers publish, so a device in the sandbox delivers the flow on its spec sheet.
 * Every rating below was read from the cited manufacturer sheet on the date in its `source`, in the units the sheet
 * uses (CFM and inches), and converted here. Nothing is interpolated for a fan: a fan whose maker publishes only a
 * top-speed figure is left out. The readings, and what could not be confirmed, are in
 * docs/research/airflow/devices-and-particulates.md under "Device ratings".
 *
 * Three air purifiers are listed, one of each size. Makers and certification listings publish a purifier's clean air delivery
 * rate (CADR) for the highest speed only, so each model's CADR at Sleep, Low and Medium is DERIVED, not published: the top
 * speed's figure times the power mark of that speed (0.25, 0.5 and 0.75: `PURIFIER_MARKS`), which takes CADR as proportional to
 * fan speed. Real units will differ, and each purifier's `source` says what was read, what was derived and what was estimated.
 */

/** Inches in metres. */
const IN = 0.0254;

/** Air King 9723, 20" Commercial Grade Box Fan. */
const airKing9723: FanModel = {
	id: 'air-king-9723',
	name: 'Air King 9723 20″ box fan',
	kind: 'box-fan',
	// "21.38"L x 6.38"W x 22.5"H": 21.38 is across the face and 6.38 is the depth along the airflow (the sheet's drawing).
	body: { width: 21.38 * IN, depth: 6.38 * IN, height: 22.5 * IN },
	diameter: 20 * IN,
	flow: { low: 1463 * CFM, medium: 1900 * CFM, high: 2163 * CFM },
	source: 'Air King 9723 20" Commercial Grade Box Fan, spec sheet "Updated 3-23", https://www.airkinglimited.com/wp-content/uploads/2020/09/9723spec1.pdf (read 2026-10-09)'
};

/**
 * Air King 9119, 18" Oscillating Pedestal Fan. The sheet gives the fan's overall height, "Telescoping from 37" to
 * 53.75"". The head's centre is taken as half the head's 20.25" width below that (derived, not published).
 */
const airKing9119: FanModel = {
	id: 'air-king-9119',
	name: 'Air King 9119 18″ pedestal fan',
	kind: 'pedestal-fan',
	body: { width: 20.25 * IN, depth: 20.25 * IN, height: 53.75 * IN },
	diameter: 18 * IN,
	flow: { low: 1380 * CFM, medium: 1680 * CFM, high: 1950 * CFM },
	heightRange: [(37 - 20.25 / 2) * IN, (53.75 - 20.25 / 2) * IN],
	maxSweep: 90,
	source: 'Air King 9119 18" Oscillating Pedestal Fan, spec sheet "Updated 3-23", https://www.airkinglimited.com/wp-content/uploads/2020/09/9119Spec1.pdf (read 2026-10-09)'
};

/** Air King 9126, 16" Oscillating Pedestal Fan: overall height "Telescoping from 36" to 52"", head centre derived as for the 9119. */
const airKing9126: FanModel = {
	id: 'air-king-9126',
	name: 'Air King 9126 16″ pedestal fan',
	kind: 'pedestal-fan',
	body: { width: 18 * IN, depth: 18 * IN, height: 52 * IN },
	diameter: 16 * IN,
	flow: { low: 1220 * CFM, medium: 1420 * CFM, high: 1580 * CFM },
	heightRange: [(36 - 18 / 2) * IN, (52 - 18 / 2) * IN],
	maxSweep: 90,
	source: 'Air King 9126 16" Oscillating Pedestal Fan, spec sheet "Updated 3-23", https://www.airkinglimited.com/wp-content/uploads/2020/09/9126Spec1.pdf (read 2026-10-09)'
};

/**
 * Air King 9155, 16" Window Fan, single blade. Air King states it can be set for intake or exhaust and publishes one
 * CFM per speed for both. "26.5"L x 8.25"W x 22"H": 8.25 is the depth through the window; side panels extend the
 * width to 34.5". No shut-off pressure is published, so `shutoff` is left to the solver's default.
 */
const airKing9155: FanModel = {
	id: 'air-king-9155',
	name: 'Air King 9155 16″ window fan',
	kind: 'window-fan',
	body: { width: 26.5 * IN, depth: 8.25 * IN, height: 22 * IN },
	diameter: 16 * IN,
	flow: { low: 1360 * CFM, medium: 1700 * CFM, high: 2470 * CFM },
	source: 'Air King 9155 16" Window Fan, spec sheet "Updated 3-23", https://www.airkinglimited.com/wp-content/uploads/2020/09/9155Spec1.pdf (read 2026-10-09)'
};

export const FAN_MODELS: readonly FanModel[] = [airKing9723, airKing9119, airKing9126, airKing9155];

/**
 * A purifier's CADR at every speed from the one figure its maker or a certification listing publishes, for the highest speed:
 * Sleep, Low and Medium are that figure times the power mark of the speed. This is an assumption (see the note at the top).
 */
const fromTopSpeed = (high: number): PurifierModel['cadr'] => ({
	sleep: high * PURIFIER_MARKS.sleep,
	low: high * PURIFIER_MARKS.low,
	medium: high * PURIFIER_MARKS.medium,
	high
});

/**
 * Levoit Core 300-P (sold as the Core 300), the small one. Smoke CADR 143 cfm at the highest speed: the owner's manual, p. 2,
 * lists 143 / 153 / 167 cfm for smoke / dust / pollen, and the AHAM record for the Core 300 agrees. "8.7 x 8.7 x 14.2 in" is
 * read as an upright cylinder 22 cm across and 36 cm tall (manual p. 2, and the drawings on pp. 1 and 5). Air goes in through the
 * perforated lower shell all the way round and out through the ring of swirl vanes on the top face round the control panel (manual
 * p. 5, "L. Air Inlet" and "J. Air Outlet"). The sizes of those openings are not published. The holes run from 2 cm to 14.5 cm above
 * the base, measured off the vector drawing on the manual's cover against the body's printed size. The vane ring is 20 cm across,
 * 0.92 of the body's diameter in that drawing and in the maker's top view, round a control disc 11 cm across, and its vanes leave
 * about half of it open, judged from the same photo.
 */
const levoitCore300P: PurifierModel = {
	id: 'levoit-core-300p',
	name: 'Levoit Core 300-P air purifier',
	kind: 'air-purifier',
	size: 'small',
	body: { width: 8.7 * IN, depth: 8.7 * IN, height: 14.2 * IN },
	cadr: fromTopSpeed(143 * CFM),
	outline: { shape: 'cylinder' },
	inlets: [{ shape: 'band', from: 0.02, to: 0.145 }],
	outlets: [{ shape: 'ring', x: 0, z: 0, inner: 0.055, outer: 0.1, open: 0.5 }],
	look: 'levoit-core-300p',
	source:
		'Levoit Core 300-P owner\'s manual, https://levoit.com/cdn/shop/files/HEAPAPLVNUS0161Y_Core_300-p_Air_Purifier_manual_US_A2-241204_1.pdf (read 2026-10-14): smoke CADR 143 cfm at the highest speed (p. 2, Specifications), size 8.7 x 8.7 x 14.2 in (p. 2), inlet and outlet positions (p. 5); https://levoit.com/products/core300-p-air-purifier (read 2026-12-15): the top view of the outlet. Derived, not published: CADR at Sleep, Low and Medium is the top figure times 0.25, 0.5 and 0.75. Estimated from the cover drawing and the top view: the inlet band\'s height, the outlet ring\'s diameters and the share of it the vanes leave open.'
};

/**
 * Levoit Vital 200S (LAP-V201S), a medium one. The maker's page prints "CADR : 250 CFM" without saying for which particle, and its
 * room size (1862 ft² at 1 air change an hour with 8 ft ceilings) works back to the same 250 cfm; ENERGY STAR lists no record for
 * it, so the figure is used as the smoke CADR but is unconfirmed. "39.6 x 21.7 x 50.2 cm", manual p. 2. The manual labels no inlet
 * or outlet: the perforated front cover over the filters (p. 5) is the only perforated face, and the louvred grille on the top the
 * only grille. Their sizes are measured off the maker's top view (27 px per cm) and front photo, and the manual's cover drawing.
 */
const levoitVital200S: PurifierModel = {
	id: 'levoit-vital-200s',
	name: 'Levoit Vital 200S air purifier',
	kind: 'air-purifier',
	size: 'medium',
	body: { width: 0.396, depth: 0.217, height: 0.502 },
	cadr: fromTopSpeed(250 * CFM),
	outline: { shape: 'box', corner: 0.035 },
	inlets: [{ shape: 'panel', face: 'front', across: 0, width: 0.264, from: 0.05, to: 0.395 }],
	// The grille over the back of the top, 9.2 cm behind the middle to 2.7 cm in front of it.
	outlets: [{ shape: 'slot', x: 0, z: 0.0325, width: 0.36, depth: 0.119, open: 0.5 }],
	look: 'levoit-vital-200s',
	source:
		"Levoit Vital 200S-P owner's manual, https://levoit.com/cdn/shop/files/HEAPAPLVSUS0166Y_0124A_LAP-V201S-WUS_LAP-V201S-KUS_Vital_200S-P_Smart_Air_Purifier_manual_US_A0-240924.pdf (read 2026-12-15): size 39.6 x 21.7 x 50.2 cm (p. 2), the front cover, filters and top grille (pp. 1 and 5); https://levoit.com/products/vital-200s-p-smart-air-purifier (read 2026-12-15): CADR 250 cfm at the highest speed, particle unstated, taken as smoke (unconfirmed), and the top and front photos. Derived, not published: CADR at Sleep, Low and Medium is the top figure times 0.25, 0.5 and 0.75. Estimated from the photos and the cover drawing: the hole field's size and place, the grille's size and place, and the share of it the slats leave open."
};

/**
 * Coway Airmega Mighty AP-1512HH, the medium one. Smoke CADR 233 cfm at the highest speed, as the maker's page and the AHAM
 * directory (2016 and 2018 editions) print it. "16.8 x 18.3 x 9.6 in (W x H x D)", manual p. 1. The slotted outlet grille is
 * along the top at the back (manual p. 7); no manual says where the main inlet is, and the filters sit as flat panels behind the
 * front cover, so air is taken to enter at the front. Opening sizes are not published: the inlet is taken as the lower three
 * quarters of the body's height, and the outlet as a slot about 11.5 in by 2 in (an equivalent round outlet 0.14 m across).
 */
const cowayMighty: PurifierModel = {
	id: 'coway-ap-1512hh',
	name: 'Coway Airmega Mighty AP-1512HH air purifier',
	kind: 'air-purifier',
	size: 'medium',
	body: { width: 16.8 * IN, depth: 9.6 * IN, height: 18.3 * IN },
	cadr: fromTopSpeed(233 * CFM),
	outline: { shape: 'box', corner: 0.05 },
	inlets: [{ shape: 'band', from: 0.03, to: 0.34 }],
	outlets: [{ shape: 'ring', x: 0, z: 0, inner: 0, outer: 0.07 }],
	source:
		'Coway Airmega Mighty AP-1512HH, https://cowaymega.com/products/mighty-air-purifier-ap-1512hh and owner\'s manual https://cdn.shopify.com/s/files/1/0351/1864/5383/files/9240281_AP-1512HH__Manual_US__25.11.13.pdf (read 2026-10-14): smoke CADR 233 cfm at the highest speed (the AHAM directory prints the same, no unit on the maker\'s page), size 16.8 x 18.3 x 9.6 in W x H x D (manual p. 1), outlet grille on the top at the back (p. 7). Derived, not published: CADR at the lower speeds is the top figure times the speed\'s power mark. Not published and estimated: where the inlet is (taken as the front, over the lower three quarters of the body) and the size of both openings.'
};

/**
 * Coway Airmega 400, the large one. Smoke CADR 376 cfm at the highest speed, from the ENERGY STAR certified-product data
 * (AP-2015F, certified through an EPA-recognized body); Coway's own page prints 328 with no unit and no certified record
 * carries it, and the difference is not explained anywhere. "22.8 x 14.8 x 14.8 in" (manual p. 26). The round louvred outlet
 * grille fills most of the top (manual p. 9); air enters through the perforated side covers over each filter set (pp. 9 and 14).
 * Opening sizes are not published: the outlet is taken as a round grille 12 in across, the inlet as the side faces above the legs.
 */
const cowayAirmega400: PurifierModel = {
	id: 'coway-airmega-400',
	name: 'Coway Airmega 400 air purifier',
	kind: 'air-purifier',
	size: 'large',
	body: { width: 14.8 * IN, depth: 14.8 * IN, height: 22.8 * IN },
	cadr: fromTopSpeed(376 * CFM),
	outline: { shape: 'box', corner: 0.05 },
	inlets: [{ shape: 'band', from: 0.08, to: 0.52 }],
	outlets: [{ shape: 'ring', x: 0, z: 0, inner: 0, outer: 6 * IN }],
	source:
		'Coway Airmega 400 (AP-2015F): smoke CADR 376 cfm at the highest speed, ENERGY STAR certified-product data, https://data.energystar.gov/resource/gaa3-swy6.json?pd_id=4512742 (read 2026-10-14; Coway\'s page https://cowaymega.com/products/airmega-400 prints 328, no unit, with no certified record behind it); size 22.8 x 14.8 x 14.8 in H x W x D (owner\'s manual https://original.accentuate.io/4791712645255/1590201445072/Coway-Airmega-300-400-Series-Manual.pdf p. 26); outlet grille on top and perforated side covers (pp. 9 and 14). Derived, not published: CADR at Sleep, Low and Medium is the top figure times 0.25, 0.5 and 0.75. Not published and estimated: the sizes of the inlet and outlet.'
};

export const PURIFIER_MODELS: readonly PurifierModel[] = [levoitCore300P, levoitVital200S, cowayMighty, cowayAirmega400];

/** Every model the sandbox offers, in picker order. */
export const DEVICE_MODELS: readonly DeviceModel[] = [...FAN_MODELS, ...PURIFIER_MODELS];
