# Product-spec research: fans and purifiers (started 2026-12-15)

Method: maker store pages read through a browser fetch (levoit.com product pages hold the spec lists in HTML that plain curl did not receive), maker manual PDFs read with PyMuPDF. "Maker" = the brand's own site or manual. Nothing here is from retailers unless marked UNCONFIRMED.

## 3D / AR check (Shopify .js `media` array of every product below, read 2026-12-15)
- levoit.com: every fan and purifier product: no `model` and no `external_video` media (only images). No .glb/.usdz/model-viewer string in the page HTML. 3D model: none.
- dreo.com: every fan and purifier product: no non-image media. 3D model: none.
- blueair.com: Blue Pure 211i/311i+/411i+/511i, Mini Max, CoolDrift, Pedestal fan: no non-image media. Blue Signature Medium and Mini Restful carry `video` media (hosted video, not 3D). 3D model: none.
- dyson.com, laskoproducts.com: not Shopify (products.json returned no JSON). See sections below.

## LEVOIT (levoit.com, US store)
Spec list source for each row: the "Product Specifications" block on the product page, https://levoit.com/products/<handle> (handle in column 1). Manual = PDF linked from that page.

| Model (handle) | Model no. | W x D x H, weight (as printed) | Airflow published | Kind | Manual PDF |
|---|---|---|---|---|---|
| Core Mini-P (core-mini-p-air-purifier) | LAP-C161-WUS | 6.5 x 6.5 x 10.4 in / 16.4 x 16.4 x 26.4 cm; 2.2 lb / 1.0 kg | "CADR: 34 CFM" (page does not say smoke or dust) | purifier, cylinder | https://levoit.com/cdn/shop/files/HEAPAPLVNUS0098A_0106A_LAP-C161-WUS_LAP-C161-KUS_Core_Mini_Air_Purifier_manual_US_A2-241212.pdf (12 pp, no extractable text; spec page not read) |
| Core 300-P (core300-p-air-purifier) | Core 300 | 8.7 x 8.7 x 14.2 in / 22 x 22 x 36 cm; 7.9 lb / 3.6 kg | "CADR: 143 CFM" | purifier, cylinder | https://levoit.com/cdn/shop/files/HEAPAPLVNUS0161Y_Core_300-p_Air_Purifier_manual_US_A2-241204_1.pdf (20 pp, no extractable text) |
| Core 300S-P (core-300s-p-smart-air-purifier) | Core 300S | 8.7 x 8.7 x 14.2 in / 22 x 22 x 36 cm; page 5.95 lb / 2.7 kg, manual p.2 "7.48lb / 3.393kg" (the two disagree) | "CADR: 141 CFM / 240 m3/h" (smoke/dust not stated) | purifier, cylinder | https://levoit.com/cdn/shop/files/HEAPAPLVSUS0073A_Core_300S-P_Smart_Air_Purifier_manual_US_A2-240918_4855d907-1d27-4231-ad1c-82899f56e370.pdf p.5 labelled drawing: A-L controls on top, M Air Outlets, O Air Inlets, N Housing, P laser dust sensor, R filter cover |
| Core 400S-P (core-400s-p-smart-air-purifier) | Core 400S | 10.8 x 10.8 x 20.5 in / 27.4 x 27.4 x 52 cm; 11 lb (manual 11 lb / 5 kg) | "CADR: 231 CFM" | purifier, cylinder | https://levoit.com/cdn/shop/files/HEAPAPLVSUS0162Y_0072B_0102B_0102C_Core_400S-P_Smart_Air_Purifier_manual_US_A1-241202.pdf p.4 drawing: O Air Outlets, Q Air Inlets, K PM2.5 display |
| Core 600S-P (core-600s-p-smart-air-purifier) | LAP-C601S-WUS | 12.3 x 12.3 x 23.6 in / 31.3 x 31.3 x 60 cm; 13.7 lb / 6.2 kg | "CADR: 391 CFM" | purifier, cylinder | https://levoit.com/cdn/shop/files/HEAPAPLVSUS0091A_LAP-C601S-WUS_Core_600S-P_Smart_Air_Purifier_manual_US_A2-241014.pdf (28 pp, no extractable text) |
| Vital 100S-P (vital-100s-p-smart-air-purifier) | LAP-V102S-WUS | 12.6 x 6.3 x 16.0 in / 32.1 x 16.0 x 40.6 cm; 8.6 lb / 3.9 kg | "CADR: 143 CFM" | purifier, rounded slab (wider than deep) | https://levoit.com/cdn/shop/files/LAP-V102S-AUSR_Vital_100S-P_Smart_Air_Purifier_User_Manual.pdf p.2 specs |
| Vital 200S-P (vital-200s-p-smart-air-purifier) | LAP-V201S-WUS / -KUS | 15.6 x 8.5 x 19.8 in / 39.6 x 21.7 x 50.2 cm; 13.2 lb / 6 kg (manual p.2; page prints no weight) | "CADR: 250 CFM" | purifier, slab | https://levoit.com/cdn/shop/files/HEAPAPLVSUS0166Y_0124A_LAP-V201S-WUS_LAP-V201S-KUS_Vital_200S-P_Smart_Air_Purifier_manual_US_A0-240924.pdf |
| EverestAir-P (everestair-p-smart-air-purifier) | LAP-EL551S-AUS / -AUSR / -WUSB | 18.9 x 8.5 x 23.2 in / 48 x 21.6 x 58.9 cm; weight not on page | "CADR (CFM): 354 CFM / 602 m3/h" (manual p.2) | purifier, slab/tower | https://levoit.com/cdn/shop/files/EverestAir_-P_Smart_Air_Purifier_User_Manual.pdf |
| Vital Pet Pro (levoit-vital-pet-pro) | Vital Pet Pro | 15.59 x 10.67 x 21.61 in / 39.6 x 27.1 x 54.9 cm; 15.65 lb / 7.1 kg | no CADR on page read | purifier | none linked on page |
| Eleva 300X (levoit-eleva-300-smart-air-purifier) | LAP-C341S-WUSZ | 9.4 x 9.4 x 15.1 in / 23.8 x 23.8 x 38.3 cm; 9.9 lb on page, manual 7.7 lb / 3.5 kg (disagree) | "CADR: 161 CFM"; page says Energy Star 3.0 Certified | purifier, cylinder, 24V adapter | https://levoit.com/cdn/shop/files/6100000131_LAP-C341S-WUSZ_Air_Purifier_manual_US_A4-260630_1.pdf p.5 drawing: A Air Outlet (top), F Air Inlet, B control panel, G air quality ring |
| Eleva 500X (eleva-500x-smart-air-purifier) | LAP-C511S-WUS | 11.4 x 11.4 x 21.7 in / 28.9 x 28.9 x 55.0 cm; page 12.9 lb, manual 11.9 lb / 5.4 kg | "Smoke CADR: 301 CFM; Dust CADR: 298 CFM; PM2.5 CADR: 299 CFM; Pollen CADR: 319 CFM" (page; certification body not named on page) | purifier, cylinder | https://levoit.com/cdn/shop/files/6100000184_LAP-C511S-WUS_Air_Purifier_manual_US_A1-260717.pdf p.5 drawing: A Air Outlet, G Air Inlet |

Levoit fans (levoit.com):

| Model | Model no. | Size, weight | Airflow published | Kind | Manual |
|---|---|---|---|---|---|
| VORTEXAIR Classic 36-Inch Smart Tower Fan (36-tower-fan) | LTF-F362S-WUSR | 6.5 x 6.5 x 36.2 in / 16.5 x 16.5 x 92 cm; 8.8 lb / 4.0 kg | Manual p.2: "Max Speed 26 ft/s". NO CFM. | tower (vertical slot) | https://levoit.com/cdn/shop/files/LPDV_2311_LTF-F362S-WUSR_PBB_print_en_v5.pdf (11 pp) |
| Classic 42-Inch Smart Tower Fan (42-tower-fan) | not read | not read | none read (product page text has no ft/s or CFM) | tower | no PDF on page |
| Windi Lift Smart Tower Fan (levoit-windi-lift-smart-tower-fan) | not read | height 36 to 47 in, or 24 in detached (page text) | page text: "up to 23 ft/s airflow". NO CFM | tower, height-adjustable | no PDF on page |
| Pedestal Air Circulator Fan (levoit-standing-fan) | not read | not read | page text names 9 speeds, 5 blades; no CFM read | pedestal air circulator | no PDF on page |
| Windi Mini Pro desk tower (levoit-windi-mini-pro-portable-desk-tower-fan) | not read | page text "5 x 5 x 13-inch" footprint | none read | desk tower | no PDF |

Levoit gaps: colours and materials not read (store variant lists: Core Mini white/green/maroon/mint; Core 300 white/black); fan CFM not found on any Levoit page or the one fan manual read.

## DREO (www.dreo.com, read 2026-12-15)
Source for every row: spec block on https://www.dreo.com/products/<handle> (the block is Amazon-style text under "Specifications"). Dreo publishes ONE airflow number per fan (max CFM) or only max air speed in ft/s. No per-speed CFM table was found on any product page, and the manuals read (below) have no spec table (see "manuals"). Colours from the store variant options.

| Model (handle) | Model no. (support page) | Size, weight (as printed) | Airflow published | Kind | Colours |
|---|---|---|---|---|---|
| Pilot Max S 714S (smart-tower-fan-pilot-max-s) | DR-HTF004S / DBTF04S | 12.76"D x 12.76"W x 42.52"H; 10.12 Pounds; 12 speeds; 36 W | "Air Flow Capacity: 1475 Cubic Feet Per Minute" (max only) | tower, round base, front slot outlet | Silver, StarLight |
| Nomad One / Nomad One S (dreo-nomad-one-tower-fan, nomad-one-s-smart-tower-fan) | DR-HTF007 / DOTF07 | 11.81 x 11.81 x 36.22 in / 30 x 30 x 92 cm; 9 lb / 4 kg; 42 W | no CFM or ft/s in the spec block | tower | Black, White, Grey (S: Black, White) |
| Pilot Pro S (pilot-pro-tower-fan) | not read | 12.2 x 12.2 x 42 in / 31 x 31 x 107 cm; 12.42 lb / 5.63 kg; 42 W | none in block | tower | Silver, Gold |
| 519S Smart Tower Fan (smart-tower-fan-519s) | support page "Cruiser Pro T2S (2nd Gen)/519S" | 13"D x 13"W x 42"H; 9 speeds; 35 W | none in block | tower | not read |
| Cruiser Pro T3S (cruiser-pro-t3s-tower-fan) | not read | no spec block on page | none | tower | Silver, Gold, White |
| 554S (tower-fan-554s) | not read | "8"D x 9"W x 42"H" (as printed) | "Air Volume: 1473 CFM", "Max Air Speed: 28 ft/s", 9 speeds | tower, height adjustable 40-45 in | Black |
| 117S (tower-fan-117s) | not read | 36-inch tall (title) | "Air Volume (CFM): 892 CFM", 4 speeds, 26 ft/s | small tower | Black, White |
| TurboPoly 502S (turbopoly-fan-502s) | not read | "11.02'D x 13.07'W x 40'H"; height 35-40 | "Max Distance: 90ft"; no CFM | pedestal air circulator | Silver, Black, White |
| TurboPoly 704S (turbopoly-fan-704s) | not read | "13.7'D x 8.7'W x 43'H"; 37.5-43 in | "Max Distance: 110ft"; no CFM | pedestal air circulator | Silver, Gold |
| TurboPoly 707S (turbopolyfan-707s) | not read | height 39-44 in | "Airflow: 1450 CFM", "Wind Speed: 28 ft/s", 9 speeds | pedestal air circulator | Silver |
| TurboPoly 715S (turbopoly-fan-715s) | DR-HPF005S | "41.18'D x 11.02'W x 11.02'H" (as printed; depth and height look swapped); height 40-44 | "Max Distance: 100ft"; no CFM | pedestal air circulator | one |
| TurboPoly 765S (turbopoly-fan-765s) | not read | height 39-44 in pedestal, 19.3 in desktop | "Max Air Volume: 1500 CFM" | pedestal / desk convertible | not read |
| TurboPoly 508S (turbopoly-fan-508s) | not read | "7 inches" | "Max Air Volume: 1000 CFM", 27 ft/s | air circulator | not read |
| TurboPoly Table Fan 714S (turbopoly-table-fan-714s) | not read | 11.42D x 13.7W x 16.22H / 290 x 348 x 250 mm (sic); 7.27 lb / 3.3 kg | "Max Distance: 110ft"; no CFM | desk fan | not read |
| Air Purifier Tower Fan 710S / MC710S (purifier-tower-fan-mc710s) | not read | 11.02'D x 11.02'W x 46.46'H; 17.82 lb / 8.1 kg | "Max Wind Speed: 27ft/s", no CFM | purifier + tower fan | Blue, Orange |

Dreo purifiers (all from the store product page; none has a W x D x H on the page):

| Model (handle) | Published CADR | Notes | Colours |
|---|---|---|---|
| 530S (air-purifier-530s) | "AHAM-verified 130 CFM CADR" (page text: coverage 967 sq ft at 1 ACH); pre-order page | AHAM named by the maker on its own page; the AHAM Verifide listing itself NOT checked | one |
| 539AS pet (air-purifier-539as) | "145 CADR" in page header, "CADR 145 CFM" in menu | certification not named | one |
| 539S (air-purifier-539s) | "158 CFM CADR" | certification not named | Black, White |
| Macro Max AS (air-purifier-macro-max-as) | "294 CADR" / "294 CFM, 2187 ft²" in menu | certification not named | White, Black |
| 338S (air-purifier-338s) | "Max Air Volume: 115 CFM"; menu: "CADR 115 CFM", covers 856 ft² | 6 fan speeds; certification not named | Black, White |

Dreo manuals (maker support site https://support.dreo.com/en/support/product/<slug>; PDFs on resources.dreo-tech.com). The PDFs are outlined vector artwork, so text search finds nothing; pages were read as rendered images:
- Pilot Max S, DR-HTF004S US manual: https://resources.dreo-tech.com/app/presigned/202402/5a6303fc9ceac4bd382ba677de8eafbcf.pdf (12 pp). PDF p.7 = control panel (power, mode, oscillation, minus, plus, timer, on the tower's top face); p.8 = LED display and an illustration of a tower with air blowing from the front; p.9-10 = modes and remote. No dimension or CFM table in the manual.
- Nomad One, DR-HTF007 US: https://resources.dreo-tech.com/app/presigned/202402/5599a14cb3bcb45a09f1186b5cca3c14a.pdf (11 pp, not read in detail)
- TurboPoly 715S, DR-HPF005S: https://resources.dreo-tech.com/app/presigned/202404/1f3d10c2da9cc47e2b07e04058ee3397d.pdf (12 pp, not read)
- TurboPoly 512, DR-HPF012: https://resources.dreo-tech.com/app/preSigned202505/132d664752463449debaf2037ee4b6576c.pdf
- Air Purifier 539, DR-HAP009 US: https://resources.dreo-tech.com/app/preSigned202603/31bbb7344d321649d89ecec4a2a7860231.pdf p.4 "Knowing your appliance" labelled drawing: Air Outlet, Control Panel, LED Display, Air Inlet, Filter, Bottom Cover. No dimensions.
- Macro Max S, DR-HAP003S US: https://resources.dreo-tech.com/app/preSigned202603/100382599653974e1b936d9f09d2b9b53e.pdf (17 pp, not read)
Dreo gaps: dimensions of every Dreo purifier; any per-speed CFM; AHAM/ENERGY STAR listing of any Dreo model; Dreo 3D/AR model (none on store).

## BLUEAIR (www.blueair.com, read 2026-12-15)
Source for every row: "Technical Specifications" block on https://www.blueair.com/products/<handle>. Blueair prints "Dimensions(HxWxD)" in inches (units as printed), CADR as Pollen / Dust / Smoke in cfm, and "Air outlet" (Top or Side). Manuals: Blueair says manuals are on its support FAQ (https://support.blueair.com/faq/s/topic-bluepuremax?language=en_US, "Specifications & Instructions" section) and in the Blueair app; that URL redirected to blueair.com's blog in the browser, so NO manual PDF URL was obtained and no manual drawing was read.

| Model (handle) | H x W x D (in), weight | Published CADR (cfm) | Air outlet / kind | Colours seen |
|---|---|---|---|---|
| Blue Pure 211i Max (blue-pure-211i-max) | 22.7 x 14.4 x 14.4; 16.2 lb; 46 W; 23-53 dB; 674 sq ft | Pollen 450, Dust 452, Smoke 435 (ENERGY STAR record 3613111100 reads smoke 443, which differs from the site; the mapping of Blueair part numbers to names is not confirmed) | Top outlet, 360 degree intake; large cylinder | Coastal Beige, Midnight (store handles) |
| Blue Pure 311i+ Max (blue-pure-311i-plus-max) | 21 x 12.5 x 12.5; 7.9 lb; 38 W; 23-50 dB; 525 sq ft | Pollen 446, Dust 370, Smoke 339 | Top; cylinder | fabric pre-filter colours (Nordic Fog etc.) |
| Blue Pure 411i+ Max (blue-pure-411i-max-1) | 18.9 x 10.6 x 10.6; 8.38 lbs; 20 W; 19-46 dB; 259 sq ft | Pollen 189, Dust 174, Smoke 167 | Top; cylinder | not read |
| Blue Pure 511i Max (blue-pure-511i-max) | 14.5 x 9.3 x 9.3; 4.2 lb; 17 W; 19-48 dB; 237 sq ft | Pollen 174, Dust 159, Smoke 153 | Top; small cylinder | not read |
| Blue Pure Mini Max Auto (blue-pure-mini-max-auto-30-yr) | 12 x 6.7 x 6.7; 2.8 lbs; 10 W; 19-44 dB; 105 sq ft | none printed | Top | not read |
| Blue Signature Medium (blue-signature-sp3i-midnight / -nordic-fog) | 19.3 x 11.7 x 11.7; 9.5 lbs; 36 W; 19-54 dB; 498 sq ft | Pollen 330, Dust 309, Smoke 321 | Side outlet; cylinder on optional wood leg or chrome ring base | Midnight, Nordic Fog |

Blueair fans (same page block):

| Model (handle) | H x W x D (in), weight | Airflow published | Kind |
|---|---|---|---|
| CoolDrift Air Circulator Fan (cooldrift-air-circulator-fan, -night-charcoal, -aurora) | 11.7" x 8.6" x 8.5"; 4.85 lbs; 20 W | "Airflow CFM 850 CFM" (max only); fan speeds 1-6, Auto, Night; oscillation 90 deg H, 120 deg V | desk/table air circulator; colours Cloud Linen, Night Charcoal, Arctic Sage |
| Pedestal Air Circulator Fan (pedestal-air-circulator-fan-cloud-linen, -night-charcoal, -coastal-beige) | "39.9-21" x 12.4" x 13.5"" as printed (pedestal height range, so the first figure is the extended height); 11.5 Ibs; 32 W high | "Airflow CFM 1900", "Airflow speed 19mph", "110 ft max reach" (max only); speeds 1-9, Turbo, Auto, Night | pedestal air circulator, dual-axis oscillation 150 deg H, 120 deg V; colours Cloud Linen, Night Charcoal, Coastal Beige |

## DYSON (www.dyson.com, read 2026-12-15)
Dyson publishes a Technical Specification PDF per model with a dimensioned three-view drawing (front, side, plan) and an airflow figure in litres per second at the top setting only. No per-speed table, no CFM, no CADR; no Dyson model appears in the ENERGY STAR room-air-cleaner dataset (see below). Materials from the PDFs: polypropylene, polycarbonate, ABS.

| Model | Dimensions (as printed) and weight | Airflow published | Kind | Source |
|---|---|---|---|---|
| Purifier Cool Gen1 TP10 | Height 41.34 in (1050 mm), amp width 8.03 in (204 mm), amp depth 4.72 in (120 mm), base diameter 8.67 in (220 mm); net 10.43 lbs (4.73 kg); cord 5.9 ft | "Airflow at max setting: 76 g/s (288 l/s)", 10 speeds, 350 deg oscillation, "Primary Airflow: Min 36.5 std l/s; Max 40.4 std l/s" | bladeless ring (loop amplifier) on a cylinder base with a mesh filter | https://www.dyson.com/content/dam/dyson/maintenance/user-guides/en_US/airtreatment/purifiers/tp10/US%20Dyson%20Purifier%20Cool%20gen%201_TP10_tech%20spec.pdf (p.1 drawing, p.2 spec) |
| Purifier Cool Formaldehyde TP09 | same envelope as TP10; net 10.7 lb (4.8 kg) | "Airflow at max setting (Fan mode): 390 l/s"; purifier mode primary airflow max 45.6 std l/s; tilt +/-10 deg | same | https://www.dyson.com/content/dam/dyson/maintenance/user-guides/en_US/airtreatment/purifiers/tp09-pro/US%20Dyson%20Purifier%20Cool%20Formaldehyde_TP09_Tech%20Spec.pdf |
| Purifier Cool TP07 | product page: Height 41 in, Length 4.72 in, Width 8 in; 11 lb; US spec PDF p.2 lists unboxed filter 2.29 lbs | "Airflow at max setting (Fan mode): 290 l/s" (PDF text layer OCR'd as "290 1/s"); primary airflow max 45.6 std l/s | same | https://www.dyson.com/air-treatment/air-purifiers/purifier-cool-tp07/black-nickel and https://www.dyson.com/content/dam/dyson/for-business/business-refresh/docs/us/air-treatment/nov-2023/Dyson-Purifier-Cool-TP07-Tech%20Spec_2024.pdf. Manual https://www.dyson.com/content/dam/dyson/maintenance/user-guides/en_US/airtreatment/purifiers/TP07/369806-01.pdf p.1 "Front view ... showing the amplifier loop and mesh filter cover" (drawing, not dimensioned) |
| Purifier Big+Quiet Formaldehyde BP03 / BP04 | Height 32.7 in (830 mm), width 16.3 in (415 mm), depth 17.1 in (434 mm), base diameter 14.6 in (371 mm); net 26.24 lbs (11.90 kg) | "Airflow at airflow setting 10 at 50 deg: 87 l/s"; 10 settings; projection 0, 25 or 50 deg | floor purifier with a forward-facing slot outlet and a 360 degree HEPA cylinder | https://www.dyson.com/content/dam/dyson/for-business/business-refresh/docs/us/air-treatment/Dyson%20Purifier%20Big+Quiet%20Formaldehyde_BP03_Tech%20Spec%20.pdf |
| Cool tower fan AM07 (legacy; one colour page sits under "fans-heaters-old") | Total height 39.6 in, base diameter with plate 7.5 in; 6.3 lb; 10 speeds; 70 deg oscillation | none on the US page read; a search snippet quotes "500 l/s at max setting" for other pages: UNCONFIRMED | bladeless tower (slim slot amplifier) | https://www.dyson.com/air-treatment/fans-heaters/cool-tower-am07-satin-black-nickel |

Colours (Dyson page titles): TP07 black/nickel, white/silver; TP10 white/white, white/silver; TP09 white/gold, nickel/gold; BP03 bright nickel/Prussian blue; BP04 Prussian blue/gold. Controls: remote (CR2032) and an app; LCD screen on the TP09/TP07 is "hidden" behind the shell; TP10 has an LCD screen.
Dyson 3D/AR: dyson.com is not Shopify. The TP07 and AM07 pages contain no .glb/.usdz/.gltf URL and no model-viewer element (HTML read in a browser fetch). 3D model: none found.

## LASKO (lasko.com, Shopify, read 2026-12-15)
Source for every row: "Specifications" block on https://lasko.com/products/<handle>. The block carries Current, Energy Output (W), Voltage and Measurements (Product Height, Product Length/Depth, Product Width, Product Weight). The meaning of "Length/Depth" and "Width" varies by product (the existing note already read them for the B20548). No CFM per speed appears on any page; the overview prose gives a max CFM for some. Manuals are Salesforce-hosted PDFs on images.salsify.com (text layer, 1 to 4 pages): safety, assembly and use text only. They contain no CFM and no dimension drawing (4 manuals read: B20801, T36205, 3520, W07350).

| Model (handle) | Model no. | Height x Length/Depth x Width (in), weight | Airflow published | Kind | Manual PDF |
|---|---|---|---|---|---|
| Power Plus 20" Box Fan (lasko-power-plus-20-box-fan-3-speed-weather-resistant-motor) | B20801 | 21.25 x 22.5 x 4.75; 10.1 lb; 73-102 W | none on page | box fan | http://images.salsify.com/image/upload/s--MV8L29Gw--/pcqix7bl6hwlwqfyke47.pdf (1 p) |
| Twin Window Fan (lasko-twin-window-fan-2-speed-air-intake-or-exhaust) | W07350 | 10.15 x 21.75 x 5.15; 5.0 lb; 23-27 W | none on page | window fan | http://images.salsify.com/image/upload/s--aTjvZj_v--/rjrau5cryfrwhcabg4pg.pdf |
| 36" Tower Fan (lasko-36-tower-fan-oscillating-3-speed-remote-timer) | T36205 | 36.00 x 12.00 x 12.00; 9.21 lb; 37-44 W | prose: "moves up to 239 CFM" (max only) | tower | https://images.salsify.com/image/upload/s--9FqpJe9x--/rli9wvlauldqdiibbyi0.pdf |
| SlimForce 42" Tower Fan (lasko-slimforce-42-tower-fan-oscillating-4-speed-remote-timer) | T42215 | 42.00 x 12.50 x 11.00; 8.55 lb; 33-57 W | none | tower | http://images.salsify.com/image/upload/s--wAnMhPpO--/w9gevfg5zljzcmsovhho.pdf |
| Cyclone 20" Air Circulator (lasko-cyclone-20-air-circulator-fan-wall-mount-3-speed-pivoting) | 3520 | 23.19 x 6.75 x 23.19; 10.0 lb; 63-106 W | prose: "moves up to 1,987 CFM" (max only) | air circulator (floor/wall) | https://images.salsify.com/image/upload/s--9XZOPy19--/quyel3syye4hukyn21cp.pdf |
| 16" Pedestal Fan (lasko-16-pedestal-fan-oscillating-3-speed-adjustable-height-1) | 2527 | 53.38 x 18.00 x 15.38; 10.74 lb; 43-58 W | prose: "up to 1,140 CFM" (max only) | pedestal | https://images.salsify.com/image/upload/s--_oD2Xt3s--/xrskmtknbcz0zienvga9.pdf |
| Rise 54" AC Pedestal Fan (lasko-rise-54-ac-pedestal-fan-oscillating-4-speed-remote-timer) | RTF100 | 54.00 x 14.5 x 14.5; 13.3 lb; 5-33.7 W | none | pedestal | https://images.salsify.com/image/upload/s--Qie5jEd---/ojgswqj39foqmgreglph.pdf |
Colours: each of the above is a single variant (Black, White, Black/Gray, Gray). Stratus 35" DC tower (page spec 35 x 11.4 x 9.3, weight 0.0 lb: blank) not used.
Lasko 3D/AR: `media` of the 7 products above: no model or external_video; two (Rise 54", Stratus 35") carry a hosted `video` only.

## COWAY, the two 3D models (read 2026-12-16, issue 96)
`scripts/airflow-devices/coway.py` builds these. P: printed by the maker. E: an estimate read off a drawing or a photo.

Sources:
- the Mighty's manual, https://cdn.shopify.com/s/files/1/0351/1864/5383/files/9240281_AP-1512HH__Manual_US__25.11.13.pdf
- the Airmega 400's manual, https://original.accentuate.io/4791712645255/1590201445072/Coway-Airmega-300-400-Series-Manual.pdf (its parts page was not read, because the file is over the fetch limit), and the 400S manual's parts page
- the photos on https://cowaymega.com/products/mighty-ap-1512hh and https://cowaymega.com/products/airmega-400

| Part | Airmega Mighty AP-1512HH | Airmega 400 (AP-2015F) |
|---|---|---|
| Size | 16.8 x 18.3 x 9.6 in W x H x D, manual p. 1 (P) | 22.8 x 14.8 x 14.8 in H x W x D, manual p. 26 (P) |
| Body | A rounded slab. Corners about 1.2 in, a recessed base about 0.9 in tall (E) | A square tower on four dark flared legs about 0.105 m tall, under a dark top plate (E) |
| Front | A silver ring 13.1 in across round a domed disc 9.2 in across. "coway AIRMEGA" at the disc's lower left (E, manual p. 8 and photos) | A perforated cover. The blue air-quality ring, 68 mm across, at 0.49 m. "coway AIRMEGA" at the top left (E) |
| Inlets | A slot about 25 mm wide down the front end of each side, beside the cover, from about 0.05 to 0.38 m. A gap under the cover (E, the drawing on manual p. 8). No page says where air goes in | The hole fields of the front and back covers, 0.34 m wide from 0.125 to 0.455 m. Holes about 8 mm across at 18 mm pitch (E). The manual calls the two covers left and right (pp. 9 and 14). The photos show that the face with the logo is one of them |
| Outlet | Louvres in a slot 0.33 by 0.09 m behind the control strip (P place, manual pp. 7 and 8, E size) | A round louvred grille 12 in across in the top (P place, manual p. 9, E size) |
| Lamp | The round air-quality lamp at the right end of the control strip, blue while the air is clean (P, manual p. 10) | The blue ring on the front (E) |
| Other parts | A control strip with the logo and five buttons. The handle in the top of the back. The sensor's cover on the side the manual calls the right (p. 12), seen from the front (P) | A handle recess in each solid side (P, 400S manual p. 9) |
| Not found | The slots' and the outlet's sizes, and the louvres' angle | The buttons' layout, the handles' size, and the louvres' angle |

## AIR KING, the four 3D models (read 2026-12-16, issue 96)
`scripts/airflow-devices/airking.py` builds these.

Sources:
- each model's spec sheet, https://www.airkinglimited.com/wp-content/uploads/2020/09/9723spec1.pdf, 9119Spec1.pdf, 9126Spec1.pdf and 9155Spec1.pdf
- its owner's manual in the same folder, 9723IO1.pdf, 9119IO1.pdf, 9126IO1.pdf and 91551.pdf
- its product photo, https://www.airkinglimited.com/wp-content/uploads/2021/02/97231000.jpg, 91191000.jpg, 91261000.jpg and 91551000.jpg

| Model | Printed by the maker | Estimated from the photos |
|---|---|---|
| 9723 box fan | 21.38 x 6.38 x 22.5 in. A light grey steel box with rounded corners and white plastic grilles. 5 white polypropylene blades 20 in across | About 8 rings and 24 spokes on each grille. A white hub cap about 4.75 in across with a black Air King badge. A ribbed knob near the top's right corner, seen from the front, and a bar handle in a recess beside it |
| 9119 pedestal fan | 18 in blades. A base 20.25 in across. 37 to 53.75 in tall. A steel wire front grille and a plastic back grille. A speed dial on the back of the motor and an oscillation knob on top. The head tilts by hand | 5 slim grey-tinted blades: the manual's text says 3, and the photo and the spec sheet's drawing show 5. The tubes' sizes, the height nut's place, the motor's size, where the head pivots and how far it tilts |
| 9126 pedestal fan | 16 in blades. A base 18 in across. 36 to 52 in tall. 3 white paddle blades | The same estimates as the 9119 |
| 9155 window fan | 26.5 x 8.25 x 22 in. The side panels slide out about 4 in each, to 34.5 in. A white styrene housing and 3 white blades 16 in across. One rotary switch sets the direction and the speed | A shroud bulging round a criss-cross wire grille about 17 in across. The back follows the manual's exploded view (p. 4): a dished rear grille of close radial wires round a plate, with the motor behind it |

## ENERGY STAR smoke CADR (maker-independent list), read 2026-12-15
Source: ENERGY STAR Certified Room Air Cleaners V3.0 dataset, https://data.energystar.gov/resource/gaa3-swy6.json (dataset page updated 2026-12-13), filtered by brand. Fields: smoke_free_clean_air_delivery (cfm), dust, pm25_cadr, room_size_sq_ft.
- Levoit: Core Mini LAP-C161-WUS smoke 34 (dust 39); Core 400S smoke 231 (dust 240), also LAP-C401S-WUSR 234; Core 600S LAP-C601S-WUS smoke 391 (dust 398); Eleva 300X LAP-C341S-WUSZ smoke 161; Eleva 500X LAP-C511S-WUS smoke 301 (dust 298), LAP-C541S-WUS 301; LAP-C311S-WUSR 175; LAP-B851S-WNA 85; LAP-C171-QUSR 34. Core 300, Core 300S, Vital 100S/200S, EverestAir, Vital Pet Pro: NOT in the dataset.
- Dreo: DR-HAP003S (Macro Max S) smoke 294 (dust 306); DR-HAP009 (539) smoke 158, DR-HAP009AS (539AS) 145; DR-HAP010S 130 (matches the 530S "130 CFM" if the 530S is HAP010S: not confirmed); DR-HAP008 / HAP008S 115 (matches 338S "115 CFM" by value only); DR-HAP005S 116, HAP005AS 152, HAP006 102, HAP007S 143, HAP007AS 143, HAP011 74; DR-HTF022S 90.
- Blueair: 21 records keyed by Blueair part number (e.g. 3432111100 smoke 339 dust 364; 4412311000 smoke 321 dust 309; 3613111100 smoke 443; 4312111000 smoke 455; 4512311000 smoke 161; Pure 211+ smoke 348; Pure 411 smoke 98). Names on blueair.com differ from these keys, so the mapping is not confirmed; smoke values 339 and 321 equal the site's 311i+ Max and Blue Signature Medium smoke values.
- Dyson, Lasko: no records.
AHAM Verifide directory: not checked (the Dreo 530S page claims "AHAM-verified").

## What the catalog rule admits
Fan rule: a fan needs the maker's CFM at every speed. Found in this pass: NONE of the Levoit, Dreo, Blueair, Dyson or Lasko fans above. Each maker prints one top-speed figure (Dreo Pilot Max S 1475 CFM, 554S 1473, 117S 892, 707S 1450, 765S 1500; Blueair CoolDrift 850, Pedestal 1900; Lasko 36" tower 239, Cyclone 1,987, 16" pedestal 1,140; Dyson TP07 290 l/s, TP10 288 l/s, TP09 390 l/s at max, BP03 87 l/s) or only an air speed (Levoit tower 26 ft/s, Windi Lift 23 ft/s, Dreo 518S 28 ft/s) or a throw distance (Dreo TurboPoly 90 to 110 ft). Not read: Dreo and Levoit app-side speed tables (not published as documents found). So no new fan is admitted under the current rule.
Purifier rule: a smoke CADR from the maker or AHAM/ENERGY STAR. Admitted by ENERGY STAR with full dimensions from the maker: Levoit Core Mini (34), Core 400S (231), Core 600S (391), Eleva 300X (161), Eleva 500X (301); Dreo Macro Max S/AS (294; dimensions not published by Dreo), 539/539S (158), 539AS (145); Blueair 211i Max (435 on site), 311i+ Max (339), 411i+ Max (167), 511i Max (153), Blue Signature Medium (321), all with W x D x H on the maker page. Maker-published smoke CADR on the maker's own page: Eleva 500X (301), the Blueair five above. Levoit Core 300/300S/Vital/EverestAir pages print "CADR" without naming smoke and are not in ENERGY STAR: they fail the strict rule.
Device kinds new to the simulation (current kinds: box, pedestal, window, purifier): tower fan (vertical slot outlet; Levoit, Dreo, Lasko, tall thin footprint), air circulator on a pedestal or floor (Dreo TurboPoly, Blueair Pedestal, Lasko Cyclone), desk/table air circulator (Blueair CoolDrift, Dreo table fan), bladeless ring (Dyson loop amplifier), and purifier shapes that differ from a cylinder with a top outlet: Levoit Vital 100S/200S and EverestAir (wide slabs), Blue Signature (side outlet), Dyson Big+Quiet (angled forward projection 0/25/50 deg).
