import { PURIFIER_MARKS } from './model';
import { CFM, type DeviceModel, type FanModel, type PurifierModel } from './types';

/**
 * Real fans with the airflow their makers publish, so a device in the sandbox delivers the flow on its spec sheet.
 * Every rating below was read from the cited manufacturer sheet on the date in its `source`, in the units the sheet
 * uses (CFM and inches), and converted here. Nothing is interpolated for a fan: a fan whose maker publishes only a
 * top-speed figure is left out. The readings, and what could not be confirmed, are in
 * docs/research/airflow/devices-and-particulates.md under "Device ratings".
 *
 * Twelve air purifiers are listed, at least one of each size. Makers and certification listings publish a purifier's clean air delivery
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
	look: 'air-king-9723',
	source: 'Air King 9723 20" Commercial Grade Box Fan, spec sheet "Updated 3-23", https://www.airkinglimited.com/wp-content/uploads/2020/09/9723spec1.pdf (read 2026-10-09)'
};

/**
 * Air King 9119, 18" Oscillating Pedestal Fan. The sheet gives the fan's overall height, "Telescoping from 37" to
 * 53.75"", and its base's diameter, 20.25". The head's centre is taken as half of 20.25" below the top, about the grille's
 * radius (the 3D model's grille is 19.4" across): derived, not published. No source gives how far the head tilts or where it
 * pivots. The blades are taken as 13 cm in front of the pivot, and the aim stops where the 3D model's head would meet its pole
 * or its neck, rounded in to 5 degrees: `tests/solver/deviceLooks.spec.ts` finds -19 and 41.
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
	rotorAhead: 0.13,
	tiltRange: [-15, 35],
	look: 'air-king-9119',
	source: 'Air King 9119 18" Oscillating Pedestal Fan, spec sheet "Updated 3-23", https://www.airkinglimited.com/wp-content/uploads/2020/09/9119Spec1.pdf (read 2026-10-09)'
};

/**
 * Air King 9126, 16" Oscillating Pedestal Fan: overall height "Telescoping from 36" to 52"", base 18" across, head centre derived as
 * for the 9119. The blades are taken as 12 cm in front of the pivot, and the aim stops as for the 9119: the test finds -19 and 49.
 */
const airKing9126: FanModel = {
	id: 'air-king-9126',
	name: 'Air King 9126 16″ pedestal fan',
	kind: 'pedestal-fan',
	body: { width: 18 * IN, depth: 18 * IN, height: 52 * IN },
	diameter: 16 * IN,
	flow: { low: 1220 * CFM, medium: 1420 * CFM, high: 1580 * CFM },
	heightRange: [(36 - 18 / 2) * IN, (52 - 18 / 2) * IN],
	maxSweep: 90,
	rotorAhead: 0.12,
	tiltRange: [-15, 45],
	look: 'air-king-9126',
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
	look: 'air-king-9155',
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
	outlets: [{ shape: 'ring', x: 0, z: 0, inner: 0.055, outer: 0.1, open: 0.84 }],
	look: 'levoit-core-300p',
	source:
		"Levoit Core 300-P owner's manual, https://levoit.com/cdn/shop/files/HEAPAPLVNUS0161Y_Core_300-p_Air_Purifier_manual_US_A2-241204_1.pdf (read 2026-10-14): smoke CADR 143 cfm at the highest speed (p. 2, Specifications), size 8.7 x 8.7 x 14.2 in (p. 2), inlet and outlet positions (p. 5); https://levoit.com/products/core300-p-air-purifier (read 2026-12-15): the top view of the outlet. Derived, not published: CADR at Sleep, Low and Medium is the top figure times 0.25, 0.5 and 0.75. Estimated from the cover drawing and the top view: the inlet band's height, the outlet ring's diameters. Measured off the model (tests/solver/deviceLooks.spec.ts): the share of the outlet its vanes leave open."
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
	outlets: [{ shape: 'slot', x: 0, z: 0.0325, width: 0.36, depth: 0.119, open: 0.79 }],
	look: 'levoit-vital-200s',
	source:
		"Levoit Vital 200S-P owner's manual, https://levoit.com/cdn/shop/files/HEAPAPLVSUS0166Y_0124A_LAP-V201S-WUS_LAP-V201S-KUS_Vital_200S-P_Smart_Air_Purifier_manual_US_A0-240924.pdf (read 2026-12-15): size 39.6 x 21.7 x 50.2 cm (p. 2), the front cover, filters and top grille (pp. 1 and 5); https://levoit.com/products/vital-200s-p-smart-air-purifier (read 2026-12-15): CADR 250 cfm at the highest speed, particle unstated, taken as smoke (unconfirmed), and the top and front photos. Derived, not published: CADR at Sleep, Low and Medium is the top figure times 0.25, 0.5 and 0.75. Estimated from the photos and the cover drawing: the hole field's size and place, the grille's size and place. Measured off the model (tests/solver/deviceLooks.spec.ts): the share of the outlet its slats leave open."
};

/**
 * Levoit Core Mini (LAP-C161), the smallest. Smoke CADR 34 cfm in ENERGY STAR. "16.4 x 16.4 x 26.4 cm" (the maker's page). A Core 300 in small: a dotted lower shell all round (the inlet, from 2 cm to 10.5 cm up) and a ring of dark vanes on the top round a 6.5 cm control disc (the outlet, 14.5 cm across), read off the manual's drawings (p. 4) and the maker's photos.
 */
const levoitCoreMini: PurifierModel = {
	id: 'levoit-core-mini',
	name: 'Levoit Core Mini air purifier',
	kind: 'air-purifier',
	size: 'small',
	body: { width: 0.164, depth: 0.164, height: 0.264 },
	cadr: fromTopSpeed(34 * CFM),
	outline: { shape: 'cylinder' },
	inlets: [{ shape: 'band', from: 0.02, to: 0.105 }],
	outlets: [{ shape: 'ring', x: 0, z: 0, inner: 0.0325, outer: 0.0725, open: 0.83 }],
	look: 'levoit-core-mini',
	source:
		"Levoit Core Mini owner's manual, https://levoit.com/cdn/shop/files/HEAPAPLVNUS0098A_0106A_LAP-C161-WUS_LAP-C161-KUS_Core_Mini_Air_Purifier_manual_US_A2-241212.pdf (read 2026-12-15): the inlet and outlet (p. 4); https://levoit.com/products/core-mini-p-air-purifier (read 2026-12-15): size 16.4 x 16.4 x 26.4 cm; the ENERGY STAR room air cleaner dataset, https://data.energystar.gov/resource/gaa3-swy6.json (read 2026-12-15): smoke CADR 34 cfm (LAP-C161-WUS). Derived, not published: CADR at Sleep, Low and Medium is the top figure times 0.25, 0.5 and 0.75. Estimated from the manual's drawing and the maker's photos: the inlet band's height, the outlet ring's diameters. Measured off the model (tests/solver/deviceLooks.spec.ts): the share of the outlet its vanes leave open."
};

/**
 * Levoit Core 300S, the Core 300's smart sibling in the same body ("22 x 22 x 36 cm", manual p. 2): the same perforated lower shell ("O Air Inlets") and vane ring ("M Air Outlets", manual p. 5). The maker prints "CADR: 141 CFM" without naming the particle and ENERGY STAR has no record of it, so the figure is used as the smoke CADR but is unconfirmed.
 */
const levoitCore300S: PurifierModel = {
	id: 'levoit-core-300s',
	name: 'Levoit Core 300S air purifier',
	kind: 'air-purifier',
	size: 'small',
	body: { width: 0.22, depth: 0.22, height: 0.36 },
	cadr: fromTopSpeed(141 * CFM),
	outline: { shape: 'cylinder' },
	inlets: [{ shape: 'band', from: 0.02, to: 0.145 }],
	outlets: [{ shape: 'ring', x: 0, z: 0, inner: 0.055, outer: 0.1, open: 0.84 }],
	look: 'levoit-core-300s',
	source:
		"Levoit Core 300S-P owner's manual, https://levoit.com/cdn/shop/files/HEAPAPLVSUS0073A_Core_300S-P_Smart_Air_Purifier_manual_US_A2-240918_4855d907-1d27-4231-ad1c-82899f56e370.pdf (read 2026-12-15): size 22 x 22 x 36 cm (p. 2), inlets and outlets (p. 5); https://levoit.com/products/core-300s-p-smart-air-purifier (read 2026-12-15): CADR 141 cfm at the highest speed, particle unstated, taken as smoke (unconfirmed). Derived, not published: CADR at Sleep, Low and Medium is the top figure times 0.25, 0.5 and 0.75. Estimated from the drawing and the maker's photos, as for the Core 300: the inlet band's height, the outlet ring's diameters. Measured off the model (tests/solver/deviceLooks.spec.ts): the share of the outlet its vanes leave open."
};

/**
 * Levoit Core 400S, a taller Core 300 on a dark base ring. Smoke CADR 231 cfm in ENERGY STAR. "27.4 x 27.4 x 52 cm" (the maker's page). The perforated lower shell ("Q Air Inlets", from 5 cm to 20.5 cm up) and a ring of black vanes 25 cm across round a 12 cm display ("O Air Outlets"), manual p. 4.
 */
const levoitCore400S: PurifierModel = {
	id: 'levoit-core-400s',
	name: 'Levoit Core 400S air purifier',
	kind: 'air-purifier',
	size: 'medium',
	body: { width: 0.274, depth: 0.274, height: 0.52 },
	cadr: fromTopSpeed(231 * CFM),
	outline: { shape: 'cylinder' },
	inlets: [{ shape: 'band', from: 0.05, to: 0.205 }],
	outlets: [{ shape: 'ring', x: 0, z: 0, inner: 0.06, outer: 0.125, open: 0.85 }],
	look: 'levoit-core-400s',
	source:
		"Levoit Core 400S-P owner's manual, https://levoit.com/cdn/shop/files/HEAPAPLVSUS0162Y_0072B_0102B_0102C_Core_400S-P_Smart_Air_Purifier_manual_US_A1-241202.pdf (read 2026-12-15): inlets and outlets (p. 4); https://levoit.com/products/core-400s-p-smart-air-purifier (read 2026-12-15): size 27.4 x 27.4 x 52 cm; the ENERGY STAR room air cleaner dataset, https://data.energystar.gov/resource/gaa3-swy6.json (read 2026-12-15): smoke CADR 231 cfm. Derived, not published: CADR at Sleep, Low and Medium is the top figure times 0.25, 0.5 and 0.75. Estimated from the manual's drawing and the maker's photos: the inlet band's height, the outlet ring's diameters. Measured off the model (tests/solver/deviceLooks.spec.ts): the share of the outlet its vanes leave open."
};

/**
 * Levoit Core 600S, the largest round-shouldered one: a rounded-square column "31.3 x 31.3 x 60 cm" (the maker's page). Smoke CADR 391 cfm in ENERGY STAR. A perforated field on each of its four sides, low down (manual p. 4), and a ring of fine radial slats 26 cm across round the display on the top.
 */
const levoitCore600S: PurifierModel = {
	id: 'levoit-core-600s',
	name: 'Levoit Core 600S air purifier',
	kind: 'air-purifier',
	size: 'large',
	body: { width: 0.313, depth: 0.313, height: 0.6 },
	cadr: fromTopSpeed(391 * CFM),
	outline: { shape: 'box', corner: 0.045 },
	inlets: [
		{ shape: 'panel', face: 'front', across: 0, width: 0.22, from: 0.05, to: 0.27 },
		{ shape: 'panel', face: 'right', across: 0, width: 0.22, from: 0.05, to: 0.27 },
		{ shape: 'panel', face: 'back', across: 0, width: 0.22, from: 0.05, to: 0.27 },
		{ shape: 'panel', face: 'left', across: 0, width: 0.22, from: 0.05, to: 0.27 }
	],
	outlets: [{ shape: 'ring', x: 0, z: 0, inner: 0.06, outer: 0.13, open: 0.76 }],
	look: 'levoit-core-600s',
	source:
		"Levoit Core 600S-P owner's manual, https://levoit.com/cdn/shop/files/HEAPAPLVSUS0091A_LAP-C601S-WUS_Core_600S-P_Smart_Air_Purifier_manual_US_A2-241014.pdf (read 2026-12-15): inlets and outlet (p. 4); https://levoit.com/products/core-600s-p-smart-air-purifier (read 2026-12-15): size 31.3 x 31.3 x 60 cm; the ENERGY STAR room air cleaner dataset, https://data.energystar.gov/resource/gaa3-swy6.json (read 2026-12-15): smoke CADR 391 cfm (LAP-C601S-WUS). Derived, not published: CADR at Sleep, Low and Medium is the top figure times 0.25, 0.5 and 0.75. Estimated from the manual's drawings and the maker's photos: the plan's corner radius, the fields' size and height, the outlet ring's diameters. Measured off the model (tests/solver/deviceLooks.spec.ts): the share of the outlet its slats leave open."
};

/**
 * Levoit Eleva 300X (LAP-C341S): a white drum over a narrower perforated cylinder. Smoke CADR 161 cfm in ENERGY STAR. "23.8 x 23.8 x 38.3 cm" (the maker's page). Air goes in all round the lower cylinder ("F Air Inlet", from 1.5 cm to the collar at 27 cm) and out through a honeycomb ring 20 cm across round a 13 cm display ("A Air Outlet"), manual p. 5. The cylinder sits 6.5 mm inside the drum's line.
 */
const levoitEleva300X: PurifierModel = {
	id: 'levoit-eleva-300x',
	name: 'Levoit Eleva 300X air purifier',
	kind: 'air-purifier',
	size: 'small',
	body: { width: 0.238, depth: 0.238, height: 0.383 },
	cadr: fromTopSpeed(161 * CFM),
	outline: { shape: 'cylinder' },
	inlets: [{ shape: 'band', from: 0.015, to: 0.27 }],
	outlets: [{ shape: 'ring', x: 0, z: 0, inner: 0.065, outer: 0.101, open: 0.85 }],
	look: 'levoit-eleva-300x',
	source:
		"Levoit Eleva 300X owner's manual, https://levoit.com/cdn/shop/files/6100000131_LAP-C341S-WUSZ_Air_Purifier_manual_US_A4-260630_1.pdf (read 2026-12-15): inlet and outlet (p. 5), controls (p. 6); https://levoit.com/products/levoit-eleva-300-smart-air-purifier (read 2026-12-15): size 23.8 x 23.8 x 38.3 cm; the ENERGY STAR room air cleaner dataset, https://data.energystar.gov/resource/gaa3-swy6.json (read 2026-12-15): smoke CADR 161 cfm (LAP-C341S-WUSZ). Derived, not published: CADR at Sleep, Low and Medium is the top figure times 0.25, 0.5 and 0.75. Estimated from the drawings and the maker's photos: the inlet's height, the outlet ring's diameters. Measured off the model (tests/solver/deviceLooks.spec.ts): the share of the outlet its mesh leaves open."
};

/**
 * Levoit Eleva 500X (LAP-C511S), a larger Eleva 300X. Smoke CADR 301 cfm, on the maker's page and in ENERGY STAR. "28.9 x 28.9 x 55 cm" (the maker's page). Air goes in all round the lower cylinder ("G Air Inlet", up to the collar at 37.5 cm) and out through the honeycomb ring 24.5 cm across round the display ("A Air Outlet"), manual p. 5.
 */
const levoitEleva500X: PurifierModel = {
	id: 'levoit-eleva-500x',
	name: 'Levoit Eleva 500X air purifier',
	kind: 'air-purifier',
	size: 'medium',
	body: { width: 0.289, depth: 0.289, height: 0.55 },
	cadr: fromTopSpeed(301 * CFM),
	outline: { shape: 'cylinder' },
	inlets: [{ shape: 'band', from: 0.015, to: 0.375 }],
	outlets: [{ shape: 'ring', x: 0, z: 0, inner: 0.079, outer: 0.1225, open: 0.85 }],
	look: 'levoit-eleva-500x',
	source:
		"Levoit Eleva 500X owner's manual, https://levoit.com/cdn/shop/files/6100000184_LAP-C511S-WUS_Air_Purifier_manual_US_A1-260717.pdf (read 2026-12-15): inlet and outlet (p. 5); https://levoit.com/products/eleva-500x-smart-air-purifier (read 2026-12-15): size 28.9 x 28.9 x 55 cm, smoke CADR 301 cfm; the ENERGY STAR room air cleaner dataset, https://data.energystar.gov/resource/gaa3-swy6.json (read 2026-12-15): smoke CADR 301 cfm (LAP-C511S-WUS). Derived, not published: CADR at Sleep, Low and Medium is the top figure times 0.25, 0.5 and 0.75. Estimated from the drawings and the maker's photos: the inlet's height, the outlet ring's diameters. Measured off the model (tests/solver/deviceLooks.spec.ts): the share of the outlet its mesh leaves open."
};

/**
 * Levoit Vital 100S, a smaller Vital 200S with slots instead of holes in its front cover. "32.1 x 16.0 x 40.6 cm" (manual p. 2). As for the Vital 200S the manual labels no inlet or outlet: the slotted cover and the top louvres are the only openings. The maker prints "CADR: 143 CFM" without naming the particle and ENERGY STAR has no record of it, so the figure is used as the smoke CADR but is unconfirmed.
 */
const levoitVital100S: PurifierModel = {
	id: 'levoit-vital-100s',
	name: 'Levoit Vital 100S air purifier',
	kind: 'air-purifier',
	size: 'small',
	body: { width: 0.321, depth: 0.16, height: 0.406 },
	cadr: fromTopSpeed(143 * CFM),
	outline: { shape: 'box', corner: 0.03 },
	inlets: [{ shape: 'panel', face: 'front', across: 0, width: 0.204, from: 0.04, to: 0.31 }],
	outlets: [{ shape: 'slot', x: 0, z: 0.0205, width: 0.29, depth: 0.091, open: 0.78 }],
	look: 'levoit-vital-100s',
	source:
		"Levoit Vital 100S-P owner's manual, https://levoit.com/cdn/shop/files/LAP-V102S-AUSR_Vital_100S-P_Smart_Air_Purifier_User_Manual.pdf (read 2026-12-15): size 32.1 x 16.0 x 40.6 cm (p. 2), the cover and the top grille (pp. 1 and 5); https://levoit.com/products/vital-100s-p-smart-air-purifier (read 2026-12-15): CADR 143 cfm at the highest speed, particle unstated, taken as smoke (unconfirmed), and the top view. Derived, not published: CADR at Sleep, Low and Medium is the top figure times 0.25, 0.5 and 0.75. Estimated from the photos and the drawings: the slot field's size and place, the grille's size and place. Measured off the model (tests/solver/deviceLooks.spec.ts): the share of the outlet its slats leave open."
};

/**
 * Levoit EverestAir, the widest: "48 x 21.6 x 58.9 cm" (manual p. 2), silver sides, a perforated white front and five turning vent blades on the top ("Vents", manual p. 5). The vents are taken as tilted 15 degrees toward the front; the manual says they turn but not where they rest (unverified). Its CADR, "354 CFM" (manual p. 2), names no particle and ENERGY STAR has no record of it, so it is used as the smoke CADR but is unconfirmed.
 */
const levoitEverestAir: PurifierModel = {
	id: 'levoit-everestair',
	name: 'Levoit EverestAir air purifier',
	kind: 'air-purifier',
	size: 'large',
	body: { width: 0.48, depth: 0.216, height: 0.589 },
	cadr: fromTopSpeed(354 * CFM),
	outline: { shape: 'box', corner: 0.04 },
	inlets: [{ shape: 'panel', face: 'front', across: 0, width: 0.39, from: 0.05, to: 0.531 }],
	outlets: [
		{
			shape: 'slot',
			x: 0,
			z: 0.0275,
			width: 0.4,
			depth: 0.115,
			open: 0.9,
			direction: [0, 0.966, -0.259]
		}
	],
	look: 'levoit-everestair',
	source:
		"Levoit EverestAir-P owner's manual, https://levoit.com/cdn/shop/files/EverestAir_-P_Smart_Air_Purifier_User_Manual.pdf (read 2026-12-15): size 48 x 21.6 x 58.9 cm and CADR 354 cfm at the highest speed, particle unstated, taken as smoke (unconfirmed) (p. 2), the vents and the front cover (p. 5). Derived, not published: CADR at Sleep, Low and Medium is the top figure times 0.25, 0.5 and 0.75. Estimated from the drawings and the maker's photos: the hole field's size and place, the vents' size, place and tilt. Measured off the model (tests/solver/deviceLooks.spec.ts): the share of the outlet its vents leave open."
};

/**
 * Coway Airmega Mighty AP-1512HH, the medium one. Smoke CADR 233 cfm at the highest speed, as the maker's page and the AHAM
 * directory (2016 and 2018 editions) print it. "16.8 x 18.3 x 9.6 in (W x H x D)", manual p. 1. The louvred outlet is in the top
 * behind the control strip (manual pp. 7 and 8). No manual says where the air goes in: the filters stand behind the front cover,
 * and the manual's drawing (p. 8) shows a dark slot down the front end of the side, beside the cover, and a gap under it, so the
 * inlets are a slot on each side and that gap. Their sizes and the outlet's are estimates off that drawing (`scripts/airflow-devices/coway.py`); the outlet's open
 * share is measured off the 3D model.
 */
const cowayMighty: PurifierModel = {
	id: 'coway-ap-1512hh',
	name: 'Coway Airmega Mighty AP-1512HH air purifier',
	kind: 'air-purifier',
	size: 'medium',
	body: { width: 16.8 * IN, depth: 9.6 * IN, height: 18.3 * IN },
	cadr: fromTopSpeed(233 * CFM),
	outline: { shape: 'box', corner: 0.03 },
	inlets: [
		{ shape: 'panel', face: 'right', across: 0.0795, width: 0.025, from: 0.05, to: 0.38 },
		{ shape: 'panel', face: 'left', across: -0.0795, width: 0.025, from: 0.05, to: 0.38 },
		{ shape: 'panel', face: 'front', across: 0, width: 0.3467, from: 0.024, to: 0.034 }
	],
	outlets: [{ shape: 'slot', x: 0, z: 0.03, width: 0.33, depth: 0.09, open: 0.82 }],
	look: 'coway-ap-1512hh',
	source:
		'Coway Airmega Mighty AP-1512HH, https://cowaymega.com/products/mighty-air-purifier-ap-1512hh and owner\'s manual https://cdn.shopify.com/s/files/1/0351/1864/5383/files/9240281_AP-1512HH__Manual_US__25.11.13.pdf (read 2026-10-14): smoke CADR 233 cfm at the highest speed (the AHAM directory prints the same, no unit on the maker\'s page), size 16.8 x 18.3 x 9.6 in W x H x D (manual p. 1), the louvred outlet in the top behind the control strip (pp. 7 and 8). Derived, not published: CADR at the lower speeds is the top figure times the speed\'s power mark. Not published and estimated: where the air goes in (taken as a slot down the front end of each side, beside the front cover, and the gap under the cover, which the drawing on p. 8 shows), and the sizes of the inlets and the outlet. Measured off the model (tests/solver/deviceLooks.spec.ts): the share of the outlet its louvres leave open.'
};

/**
 * Coway Airmega 400, the large one. Smoke CADR 376 cfm at the highest speed, from the ENERGY STAR certified-product data
 * (AP-2015F, certified through an EPA-recognized body); Coway's own page prints 328 with no unit and no certified record
 * carries it, and the difference is not explained anywhere. "22.8 x 14.8 x 14.8 in" (manual p. 26). The round louvred outlet
 * grille fills most of the top (manual p. 9). Air enters through the two perforated covers over the filter sets (pp. 9 and 14,
 * which call them the left and right covers). The maker's photo shows that the face with the logo and the air-quality ring is
 * one of them, so here they are the front and the back, and the faces between them, with the handles, are solid. Opening sizes
 * are not published: the hole fields are measured off the photo, the outlet is taken as a round grille 12 in across, and its
 * open share is measured off the 3D model.
 */
const cowayAirmega400: PurifierModel = {
	id: 'coway-airmega-400',
	name: 'Coway Airmega 400 air purifier',
	kind: 'air-purifier',
	size: 'large',
	body: { width: 14.8 * IN, depth: 14.8 * IN, height: 22.8 * IN },
	cadr: fromTopSpeed(376 * CFM),
	outline: { shape: 'box', corner: 0.015 },
	inlets: [
		{ shape: 'panel', face: 'front', across: 0, width: 0.34, from: 0.125, to: 0.455 },
		{ shape: 'panel', face: 'back', across: 0, width: 0.34, from: 0.125, to: 0.455 }
	],
	outlets: [{ shape: 'ring', x: 0, z: 0, inner: 0, outer: 6 * IN, open: 0.85 }],
	look: 'coway-airmega-400',
	source:
		"Coway Airmega 400 (AP-2015F): smoke CADR 376 cfm at the highest speed, ENERGY STAR certified-product data, https://data.energystar.gov/resource/gaa3-swy6.json?pd_id=4512742 (read 2026-10-14; Coway's page https://cowaymega.com/products/airmega-400 prints 328, no unit, with no certified record behind it); size 22.8 x 14.8 x 14.8 in H x W x D (owner's manual https://original.accentuate.io/4791712645255/1590201445072/Coway-Airmega-300-400-Series-Manual.pdf p. 26); outlet grille on top and two perforated covers, one over each filter set, which the manual calls left and right (pp. 9 and 14); the maker's product photos (https://cowaymega.com/products/airmega-400 and its fact sheet 'Airmega 400 & 400S') show the face with the logo and the air-quality ring perforated, so the covers are taken as the front and the back. Derived, not published: CADR at Sleep, Low and Medium is the top figure times 0.25, 0.5 and 0.75. Estimated: the hole fields' size and place, measured off that photo at the printed height, and the outlet's size. Measured off the model (tests/solver/deviceLooks.spec.ts): the share of the outlet its louvres leave open."
};

export const PURIFIER_MODELS: readonly PurifierModel[] = [
	levoitCore300P,
	levoitVital200S,
	levoitCoreMini,
	levoitCore300S,
	levoitCore400S,
	levoitCore600S,
	levoitEleva300X,
	levoitEleva500X,
	levoitVital100S,
	levoitEverestAir,
	cowayMighty,
	cowayAirmega400
];

/** Every model the sandbox offers, in picker order. */
export const DEVICE_MODELS: readonly DeviceModel[] = [...FAN_MODELS, ...PURIFIER_MODELS];
