# Real-product 3D model pipeline research (2026-12-15)

Target: recognisable, to-scale GLB models of Levoit, Dreo, Blueair, Dyson, Lasko devices for the airflow three.js 0.186 scene.
Repo context: `src/lib/experiments/airflow/scene/look/assets.ts` loads plain GLB with `GLTFLoader` only (no DRACOLoader, KTX2Loader or MeshoptDecoder). three `^0.186.1`.
Since then (#96): `scene/deviceLooks.ts` loads the device models with `MeshoptDecoder` from three's own addons, so meshopt-compressed GLBs need no new dependency.

## 0. Recommended routes (my synthesis of sections 1–6)

**Owned device (the Levoit and Dreo units on hand)**
1. Measure H×W×D and key features with tape/calipers; take orthographic reference photos.
2. Capture photos: an iPhone with LiDAR (12 Pro or later) in Apple's Reality Composer iOS app or the "Scanning objects using Object Capture" sample (iOS 18+, A14+), or any camera at ≥70% overlap. White smooth plastic and grilles are in Apple's documented trouble zones; Apple's fix is to "draw or paint on the surface" (removable tape or markers would be my inference for a device you keep).
3. Reconstruct on this Mac: `PhotogrammetrySession` (probed: supported, 1500 images max) at `.medium` (<100k tris, 4K maps) or `.custom`, `meshPrimitive = .quad`, folder URL → OBJ plus maps.
4. Blender 5.2.3: import, scale to the measured size, apply scale. Model a clean low-poly body over the scan (Retopology overlay, snapping, Shrinkwrap). Make grilles simple geometry or normal/alpha texture. UV unwrap. Cycles bake Selected-to-Active: Diffuse (Color only), Normal (Tangent), AO (wired to a "glTF Material Output" Occlusion input). Use 512 px or 1K maps.
5. Export a .glb with +Y up, JPEG/PNG images, tangents on when a normal map is used, and blades and lamp as separate named nodes.
6. Run `gltf-transform optimize in.glb out.glb --compress meshopt --texture-compress webp --texture-size 1024 --flatten false --join false --simplify false --palette false`. Then add `MeshoptDecoder` (≈7.7 KB gzip) to `assets.ts`. KTX2 is optional: it needs KTX-Software ≥4.4.0, the ≈245 KB gzip Basis transcoder, and `detectSupport(renderer)`.

**Unowned device (Blueair, Dyson, Lasko, other Levoit/Dreo SKUs)**
- Model it by hand in Blender from manufacturer-published dimensions and product photos, then follow steps 4–6. Paint colour and AO instead of baking from a scan.
- Ready-made models: none match Core 300, Dreo tower fan, TP07/TP09 by model number, Blue Pure 211 or a Lasko box fan on Sketchfab.
  - TurboSquid: every branded listing is "Editorial Uses Only", and its WebGL clause needs a non-standard format plus prior approval.
  - CGTrader: Royalty Free branded items exist, but buyers must keep end users from getting the file and must clear trademarks themselves.
  - Sketchfab: free CC-BY items exist. CC BY does not license trademarks.

## 1. Apple Object Capture

Doc text was read from Apple's DocC JSON (`https://developer.apple.com/tutorials/data/documentation/realitykit/<page>.json`), the data behind the HTML pages linked below.

**Mac reconstruction (`PhotogrammetrySession`)**
- Availability: macOS 12.0+, iOS/iPadOS 17.0+, Mac Catalyst 15.0+. Source: https://developer.apple.com/documentation/realitykit/photogrammetrysession
- Hardware: "RealityKit Object Capture is only available on Mac computers that meet the minimum requirements for performing object reconstruction, including a GPU with at least 4 GB of RAM and ray tracing support. It is also available on select iOS devices with LiDAR capabilities." Check `PhotogrammetrySession.isSupported` first. Source: https://developer.apple.com/documentation/realitykit/creating-3d-objects-from-photographs and https://developer.apple.com/documentation/realitykit/photogrammetrysession/issupported
- **Probed on this Mac (M3 Max, macOS 27.3, Xcode 27.2)**: a 6-line Swift program (`/private/tmp/claude-501/s/189592272041/scratchpad/probe/oc.swift`) printed `PhotogrammetrySession.isSupported = true`, `limits.maximumNumberOfInputImages = 1500`, `limits.maximumInputImageDimension = 16384`. (`limits` is documented as device-specific: https://developer.apple.com/documentation/realitykit/photogrammetrysession/limits-swift.struct)
- Output formats: `Request.modelFile(url:detail:geometry:)` "saves a USDZ file if the `url` ends with `.usdz`. If `url` refers to a directory, the request saves an OBJ object and every texture map there." Source: https://developer.apple.com/documentation/realitykit/photogrammetrysession/request/modelfile(url:detail:geometry:)
- Mesh primitive: `Configuration.MeshPrimitive` has `.triangle` and `.quad` (macOS 15.0+). WWDC24 10107: "new this year, A Quad mesh ... ready for further cleanup, optimization, or animation in your tool of choice." Sources: https://developer.apple.com/documentation/realitykit/photogrammetrysession/configuration-swift.struct/meshprimitive-swift.enum , https://developer.apple.com/videos/play/wwdc2024/10107/
- Custom detail (macOS 14.0+): `CustomDetailSpecification` with `maximumPolygonCount`, `maximumTextureDimension`, `outputTextureMaps`, `textureFormat`. WWDC24: "custom detail level with up to 16k textures"; "On Mac models with lots of unified memory you can process up to 2000 images." Sources: https://developer.apple.com/documentation/realitykit/photogrammetrysession/configuration-swift.struct/customdetailspecification-swift.struct , https://developer.apple.com/videos/play/wwdc2024/10107/
- Other config: `featureSensitivity = .high` for "source images [with] few landmarks or poor contrast"; `isObjectMaskingEnabled`; `sampleOrdering`. Source: https://developer.apple.com/documentation/realitykit/photogrammetrysession/configuration-swift.struct
- Mac command-line sample (HelloPhotogrammetry): "Creating a photogrammetry command-line app", macOS 13.0+, Xcode 15.2+. Source: https://developer.apple.com/documentation/realitykit/creating-a-photogrammetry-command-line-app

**Detail levels** (source: https://developer.apple.com/documentation/realitykit/photogrammetrysession/request/detail)

| Detail | Triangles | Est. file size | Texture size | Uncompressed texture memory | Maps |
|---|---|---|---|---|---|
| `.preview` | <25k | ≈5 MB | 1024² | 10.67 MB | diffuse, normal, AO |
| `.reduced` | <50k | ≈10 MB | 2048² | 42.67 MB | diffuse, normal, AO |
| `.medium` | <100k | ≈30 MB | 4096² | 170.67 MB | diffuse, normal, AO |
| `.full` | <250k | ≈100 MB | 8192² | 853.33 MB | diffuse, normal, AO, roughness, displacement |
| `.raw` | <30M | varies | 8192² (multiple, up to 16 diffuse maps) | varies | diffuse only |
| `.custom` | varies | varies | varies | varies | chosen |

- "On iOS, only one detail level – `.reduced` – is currently supported." Raw "aren't suitable for use in an AR scene and you should only use this setting if you plan to export the model to a 3D software package."

**iPhone/iPad capture**
- `ObjectCaptureSession` (guided capture UI) is iOS/iPadOS 17.0+ only; "your app can transfer the images to a Mac or use them locally on the iOS device". Source: https://developer.apple.com/documentation/realitykit/objectcapturesession
- WWDC23 10191: "Object Capture is available on iPhone 12 Pro, iPad Pro 2021, and the later models." "We now support the reconstruction of low-texture objects by leveraging the LiDAR Scanner." "This year, Mac reconstruction also utilizes the LiDAR data we save in our images." "we support only the reduced detail level on iOS." Source: https://developer.apple.com/videos/play/wwdc2023/10191/
- Sample app "Scanning objects using Object Capture" requires "A LiDAR Scanner", "An A14 Bionic chip or later", "iOS or iPadOS 18 or later"; physical device only. Source: https://developer.apple.com/documentation/realitykit/scanning-objects-using-object-capture
- Apple's free Reality Composer iOS app v1.6 (2023-10-10) added Object Capture: "Create high-quality 3D models using photogrammetry and a guided capture process"; the listing says scanning uses LiDAR (iPhone 12 Pro or later, iPad Pro 5th gen or later); output USDZ. Source: https://apps.apple.com/us/app/reality-composer/id1462358802
- Any camera works for Mac-side reconstruction: "RealityKit object creation accepts images captured by any digital camera ... If your source images contain depth data, RealityKit uses it to calculate the real-world size of the scanned object. ... without depth data, ... you may have to scale the object". Source: https://developer.apple.com/documentation/realitykit/capturing-photographs-for-realitykit-object-capture
- Reality Composer Pro (Mac) had Object Capture import per WWDC23 ("You simply import your images into the app, choose a detail level, and get your model"). Local check: `Reality Composer Pro.app` is not in `/Applications/Xcode.app/Contents/Applications/` of Xcode 27.2 and Spotlight finds no copy. Unverified: whether Apple now ships it as a separate download.

**Documented limits on difficult surfaces**
- "Avoid objects that are very thin in one dimension, highly reflective, transparent, or translucent. Additionally, objects that are a single, solid color or have a very smooth surface may not provide enough data ... You can draw or paint on the surface of an object to add color or texture". Use diffuse light, no hard shadows or strong highlights, 70%+ overlap (under 50% may fail), lock AE/AF. Source: https://developer.apple.com/documentation/realitykit/capturing-photographs-for-realitykit-object-capture
- WWDC23: "It's best to avoid objects that are reflective, transparent, or contain very thin structures." "flipping textureless objects can be challenging". "avoid flipping objects that have symmetric or repetitive textures". Source: https://developer.apple.com/videos/play/wwdc2023/10191/
- Perforated grilles are not named explicitly; the nearest documented limits are "very thin in one dimension" and "very thin structures". Inference (not Apple text): white plastic purifier bodies (featureless, smooth) and fan grilles (thin, perforated) both sit in the documented trouble zones, so expect to remodel those parts instead of using scan geometry.
- Optional: `featureSensitivity = .high` for low-contrast sets (Configuration page above).

## 2. Other phone capture apps

| App | Free tier (vendor page) | Formats | Output ownership / licence |
|---|---|---|---|
| **Polycam** | $0: "Limited space, object, and AI captures", "10 Photogrammetry captures", "3 AI Generated Captures", "150 images per capture", exports "All Plans: .gltf". Basic $150/yr ($12.50/mo) or $30/mo adds .obj .fbx .dae .usdz .stl .ply etc. Business $300/yr/user, 2000 images per capture. | Free: glTF only (pricing table: ".gltf (Three.js, Blender, Unity)"; "Mesh: GLTF") | ToS §5.2: "you may copy, modify, publish, distribute, sublicense, commercialize, or otherwise use any Models you generate using the Services, provided that you provide attribution to the Company for any public display of any such Models." §6.4: "we do not claim any ownership in your Models". |
| **Scaniverse** (Niantic Spatial) | App Store: "Free"; "unlimited on-device Gaussian splat capture and processing" in the classic experience; paid plans "unlock more processing, bigger teams, 360° camera scans". Requires iOS 16.6+, A12 Bionic or later; LiDAR optional ("Ignore Lidar option"). | "Export in SPZ, PLY, GLB and FBX" (App Store); product page: "meshes to GLB or USDZ" | Niantic Spatial ToS §6.1 "does not claim ownership rights in User Content"; §6.2 "you own all right, title and interest in and to all Output"; §6.3 you grant Niantic a perpetual licence incl. for training its models. Consumer terms "DO NOT GRANT YOU ANY RIGHTS TO ACCESS AND USE THE SERVICES FOR BUSINESS OR COMMERCIAL PURPOSES". |
| **KIRI Engine** | Basic USD 0: "Unlimited Usage and Free Exports", "Up to 150 Photos, Max 2 GB Per Scan", "4K Texture Resolution", LiDAR scan. Pro USD 79.99/yr: 3DGS scan with mesh, 500 photos, 8K textures, quad mesh retopology, AI PBR maps. | "OBJ, FBX, STL, GLB and etc." on Basic | FAQ: "The 3D scans created and exported are completely belong to each individual user ... scanned proprietary objects may be subjected to copyright." |
| **RealityScan Mobile** (Epic) | "the application and all exports are completely free of charge"; "technically no limit" on direct exports. iOS 16.1+ or ARCore Android 7+. | "Export directly to iOS mobile device - USDZ and OBJ formats only"; Android GLB only; via Sketchfab: OBJ, USDZ, glTF, GLB | Mobile EULA §5: use "does not grant to Licensor any right, title, or interest in any of the content that you produce"; §4.2 opt-in training use; §1.1 licence "for any lawful purpose". |

Sources:
- Polycam pricing: https://poly.cam/pricing ; Polycam ToS: https://poly.cam/legal/terms-of-service (help-centre pages at learn.poly.cam returned HTTP 403 to automated fetch)
- Scaniverse App Store: https://apps.apple.com/us/app/scaniverse-3d-scanner/id1541433223 ; product page (scaniverse.com redirects here): https://www.nianticspatial.com/products/capture ; terms: https://www.nianticspatial.com/terms
- KIRI pricing: https://www.kiriengine.app/pricing ; ownership FAQ: https://www.kiriengine.app/faq/do-i-own-the-3d-scans-i-create ; home page (Featureless Object Scan "shiny, transparent, or in simple-color", now part of 3DGS Scan, a Pro feature): https://www.kiriengine.app/
- RealityScan FAQ: https://www.realityscan.com/en-US/faq ; Mobile EULA: https://www.realityscan.com/en-US/eula-mobile

Notes:
- For featureless white plastic, KIRI's Featureless Object Scan (3DGS with mesh, Pro) is the only vendor here that markets a mode for "shiny, transparent, or in simple-color" objects. Unverified: mesh quality of that mode on a white purifier.
- Polycam free = glTF output, and public display needs Polycam attribution.

## 3. Scan to clean web asset in Blender 5.2

Local install checked: `/Applications/Blender.app` reports `Blender 5.2.3 LTS (hash e13b728c6880 built 2026-10-22)`; bundled glTF add-on `io_scene_gltf2` version (5, 2, 41).

**Scale.** glTF: "The units for all linear distances are meters." and +Y up (https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html §3.4). The airflow scene also works in metres (`deviceMeshes.ts` constants are commented "m"). So: measure the real device with calipers/tape, scale the scan in Blender to those numbers, apply scale (Object > Apply > Scale; https://docs.blender.org/manual/en/5.2/scene_layout/object/editing/apply.html), export with the exporter's "+Y Up" default.

**Retopology / remodel over the scan** (Blender 5.2 manual)
- Retopology page: "create a new mesh that overlaps the original one, then adjust it until it fully covers the original mesh"; use the viewport Retopology overlay, the Poly Build tool, and Snapping to the original mesh. https://docs.blender.org/manual/en/5.2/modeling/meshes/retopology.html
- Remesh modifier (Blocks/Smooth/Sharp/Voxel) produces quad-only topology that "follows the surface curvature of the input". https://docs.blender.org/manual/en/5.2/modeling/modifiers/generate/remesh.html
- Decimate modifier "allows you to reduce the vertex/face count of a mesh with minimal shape changes" (Collapse ratio etc.). https://docs.blender.org/manual/en/5.2/modeling/modifiers/generate/decimate.html
- Shrinkwrap modifier for projecting a clean mesh onto the scan: https://docs.blender.org/manual/en/5.2/modeling/modifiers/deform/shrinkwrap.html
- Apple Object Capture can emit a quad mesh directly on macOS 15+ (see §1), a usable starting cage.
- Practical route for these products (my inference, not a manual statement): boxy purifiers and tower fans are simple primitives (rounded box, cylinder). Model the low-poly body by hand with the scan as a snapping/size reference, then bake surface detail and colour from the scan.

**Baking scan to low-poly (Cycles)** — https://docs.blender.org/manual/en/5.2/render/cycles/baking.html
- "Baking requires a mesh to have a UV map, and either a Color Attribute or an Image Texture node with an image to be baked to. The Active Image Texture node or Color Attribute is used as the baking target." "Cycles uses the render settings (samples, bounces, …) for baking."
- Bake types in 5.2: Combined, Ambient Occlusion, Shadow, Position, Normal, UV, Roughness, Emit, Environment, Diffuse, Glossy, Transmission.
- Colour from a scan: bake type Diffuse with only "Color" enabled: "If only Color is selected you get the pass color, which is a property of the surface and independent of sampling refinement."
- Normal: Space "Tangent ... the default, and the right choice in most cases".
- Selected to Active: "Bake shading on the surface of selected objects to the active object. The rays are cast from the low-poly object inwards towards the high-poly object." Tune with Cage / Cage Extrusion / Max Ray Distance. Note: "There is a CPU fixed memory footprint for every object used to bake from ... the high-poly objects can be joined before the baking process."
- Margin: Extend or Adjacent Faces, size in px, to avoid seams under mip-mapping.
- Bake from Multires is an alternative for normal/displacement if the detail is sculpted on a Multires modifier.

**glTF material wiring** — https://docs.blender.org/manual/en/5.2/addons/import_export/scene_gltf2.html
- Normal map: Image Texture (Non-Color) → Normal Map node (must stay Tangent Space) → Principled BSDF Normal. For Cycles bakes for glTF: "Keep the default space settings (space: Tangent, R: +X, G: +Y, B: +Z)".
- Baked AO: exporter looks for a custom node group named "glTF Material Output" with an "Occlusion" input; "glTF stores occlusion in the red (R) channel", may share one image with roughness (G) and metallic (B).
- Quads/n-gons are triangulated on export; "Discontinuous UVs and flat-shaded edges may result in moderately higher vertex counts".
- Mapping node settings are exported as KHR_texture_transform.

**glTF exporter: extensions it writes (manual "Extensions" list, Export column)**: KHR_draco_mesh_compression, KHR_lights_punctual, KHR_materials_clearcoat, KHR_materials_transmission, KHR_materials_unlit, KHR_materials_emissive_strength, KHR_materials_volume, KHR_materials_sheen, KHR_materials_specular, KHR_materials_anisotropy, KHR_materials_dispersion, KHR_materials_ior, KHR_materials_variants, KHR_texture_transform, EXT_mesh_gpu_instancing, EXT_meshopt_compression, KHR_meshopt_compression. Also EXT_texture_webp when WebP images are chosen (add-on source `blender/exp/material/texture.py:147`).
- Draco panel: compression level, quantization for position/normal/texcoord/color/generic. Meshopt panel: "Choose between EXT_meshopt_compression and KHR_meshopt_compression extensions."
- Images option: manual says PNG, JPEG, WebP or None. Probed in 5.2.3: `export_image_format` enum = `['AUTO','JPEG','WEBP','NONE']` (AUTO keeps PNG/JPEG by source), `export_image_quality` default 75.
- **KTX2/Basis: not written by the exporter itself.** The manual's export extension list has no KHR_texture_basisu and the image formats stop at WebP. The add-on source does carry a hidden **gltfpack** post-process (`export_use_gltfpack`, "KTX2 Compression: Convert all textures to KTX2 with BasisU supercompression", passes `-tc`/`-tq` to the gltfpack binary). Its panel only appears once a gltfpack binary path is set in the add-on preferences (`__init__.py:1438-1441`, `gltfpack_path_ui`). The 5.2 manual page does not document it. Unverified: that it runs end-to-end (needs a gltfpack binary built with BasisU; not installed here).
- Defaults probed: Draco off, Meshopt off (`export_meshopt_extension` default `EXT_meshopt_compression`), tangents off, UVs on.

**Recommended Blender export for this repo** (inference from the above + §4): Format glTF Binary (.glb); Selected Objects; +Y Up; Apply Modifiers; UVs + Normals on; Tangents on if a baked normal map is used (three 0.186 `GLTFLoader.js:3498` sets `useDerivativeTangents` when the mesh has no `tangent` attribute, i.e. screen-space tangents, not the MikkTSpace frame Blender bakes in; exporting tangents keeps the two matched at some file-size cost); Materials Export; Images JPEG (or PNG for the ORM/normal maps) at 1K or 512 px; leave Draco and Meshopt off in Blender and compress in glTF-Transform (§4), so one tool owns compression.

## 4. Compression for three.js

**glTF-Transform CLI** (docs: https://gltf-transform.dev/cli ; current npm `@gltf-transform/cli` 4.5.1; option defaults read from source https://github.com/donmccurdy/glTF-Transform/blob/main/packages/cli/src/cli.ts)
- Install: `npm install --global @gltf-transform/cli` (uses Sharp for images). Docs quickstart: `gltf-transform optimize input.glb output.glb --compress draco --texture-compress webp`; `gltf-transform inspect input.glb` first.
- `optimize` defaults (cli.ts lines 226-470): `--compress meshopt` (choices draco, meshopt, quantize, false), `--texture-compress auto` (choices ktx2, webp, avif, auto, false; "KTX2 optimizes VRAM usage and performance; AVIF and WebP optimize transmission size"), `--texture-size 2048`, `--simplify true` (error 0.0001, from functions/src/simplify.ts), `--palette true`, `--flatten true`, `--join true`, `--join-named true` (JOIN_DEFAULTS.keepNamed = false), `--instance true`, `--prune true`, `--weld true`.
  - Consequence for this scene (inference): fan blades and purifier lamps that `deviceMeshes.ts` animates or recolours must stay separate nodes, so pass `--flatten false --join false` (or at least `--join-named false`), and `--simplify false` on a hand-made low-poly mesh.
- `optimize --texture-compress ktx2` encodes normal, occlusion and metallicRoughness slots as UASTC (level 4, RDO λ 4) and the rest as ETC1S (quality 255).
- Separate commands: `etc1s` ("lower size and lower quality than UASTC"), `uastc` ("higher size and higher quality"; "you may want to use UASTC for normal maps and ETC1S for other textures"), `meshopt`, `draco`, `quantize`, `resize`, `webp`, `avif`, `tangents` ("Generate MikkTSpace vertex tangents"), `simplify`, `weld`, `center`, `validate`.
- KTX2 dependency: "KTX-Software (https://github.com/KhronosGroup/KTX-Software/)"; source `packages/cli/src/transforms/toktx.ts` sets `KTX_SOFTWARE_VERSION_MIN = '4.4.0'`, shells out to `ktx create`, and marks `KHR_texture_basisu` as **required** (`setRequired(true)`). Local check: no `ktx`/`toktx` on PATH here, so `etc1s`/`uastc` need KTX-Software installed first.

**three.js 0.186 loaders** (docs: https://threejs.org/docs/pages/GLTFLoader.html , https://threejs.org/docs/pages/KTX2Loader.html , https://threejs.org/docs/pages/DRACOLoader.html)
- GLTFLoader built-in extension support includes KHR_draco_mesh_compression, KHR_mesh_quantization, KHR_meshopt_compression, EXT_meshopt_compression, KHR_texture_basisu, KHR_texture_transform, EXT_texture_webp, EXT_texture_avif, EXT_mesh_gpu_instancing, KHR_materials_* (anisotropy, clearcoat, dispersion, emissive_strength, ior, specular, transmission, iridescence, unlit, volume, diffuse_roughness).
- `setDRACOLoader(dracoLoader)`: "Required for decoding assets compressed with the KHR_draco_mesh_compression extension." Example: `dracoLoader.setDecoderPath('/examples/jsm/libs/draco/')`.
- `setKTX2Loader(ktx2Loader)`: "Required for loading KTX2 compressed textures." KTX2Loader: `loader.setTranscoderPath('examples/jsm/libs/basis/'); loader.detectSupport(renderer);` "detectSupport ... Must be called before loading a texture." Import `three/addons/loaders/KTX2Loader.js`.
- `setMeshoptDecoder(meshoptDecoder)`: "Required for decoding assets compressed with the EXT_meshopt_compression extension." Decoder ships at `three/addons/libs/meshopt_decoder.module.js` (present in node_modules). Local source: GLTFLoader.js lines 238/244 register the meshopt plugin for both EXT_ and KHR_meshopt_compression; line 1479 throws "setKTX2Loader must be called before loading KTX2 textures" when KHR_texture_basisu is required and no loader is set; line 1622 throws "setMeshoptDecoder must be called before loading compressed files".
- Decoder payload, measured from `node_modules/three/examples/jsm/libs` (raw / gzip -9): meshopt_decoder.module.js 29,256 / 7,733 B; basis_transcoder.wasm 527,333 / 244,575 B (+ basis_transcoder.js 57,529 B raw); draco_decoder.wasm 285,747 / 88,119 B (+ draco_wasm_wrapper.js 58,763 B raw).
- So for a ~6 MB page (static/airflow is 11 MB on disk: models 5.6 MB, textures 4.1 MB, sky 1.1 MB): meshopt is the cheap geometry win (≈8 KB decoder); KTX2 costs ≈250 KB gzipped of transcoder once, and pays back in GPU memory (PNG/JPEG are "fully uncompressed in GPU memory", cli.ts BASIS_SUMMARY). WebP needs no decoder.

**Recommended commands** (inference from the above, not tested on a real asset here)
```
gltf-transform inspect device.glb
gltf-transform optimize device.glb device.opt.glb \
  --compress meshopt --texture-compress webp --texture-size 1024 \
  --flatten false --join false --simplify false --palette false
# or, if adding KTX2Loader: --texture-compress ktx2 (needs KTX-Software ≥ 4.4.0)
gltf-transform validate device.opt.glb
```
Loader wiring needed in `assets.ts` for meshopt: `gltf.setMeshoptDecoder(MeshoptDecoder)` (import from `three/addons/libs/meshopt_decoder.module.js`); for KTX2 also `new KTX2Loader().setTranscoderPath(<copy of libs/basis>).detectSupport(renderer)` then `gltf.setKTX2Loader(...)`. Note `loadLookAssets` today has no renderer argument, which `detectSupport` needs.

## 5. Existing third-party models

Method: listing pages and listing metadata only; nothing downloaded. Sketchfab via its public Data API (`https://api.sketchfab.com/v3/search` and `/v3/models/<uid>`, plain `research-script` UA). TurboSquid and CGTrader block scripted fetches (HTTP 403 / 202-empty), so their listing pages were read in the Claude Browser pane (rendered page text only). Prices are what the listing showed on 2026-12-15.

**No listing found for these exact models**: Levoit Core 300 / 300S (all three sites), Dreo tower fans (all three), Dyson TP07 / TP09 by model number (all three), Blueair Blue Pure 211 or any Blueair (Sketchfab search 0 brand hits; TurboSquid "Explore 0 ... blueair"; CGTrader search 228 results, none Blueair), Lasko box fan on Sketchfab/CGTrader.

**Sketchfab** (note: "The Sketchfab Store has closed. Models can no longer be bought or sold on Sketchfab." https://help.sketchfab.com/en/articles/16152225-store-license-usage-faq — so only free downloadable models are obtainable there)

| Listing | Licence | Faces / verts | Textures | Notes |
|---|---|---|---|---|
| Levoit Air Purifier (desc "Levoit Pet Care True HEPA Air Purifier") https://sketchfab.com/3d-models/levoit-air-purifier-7c40314b6d19433590fe26c01ffa6476 | CC Attribution, downloadable | 4,963 / 2,756 | 5 textures, 1 material, metalness PBR | Unverified which Levoit SKU "Pet Care" maps to |
| Airfilter Levoit https://sketchfab.com/3d-models/airfilter-levoit-0c7204be464146d9a229b38d7f712108 | CC Attribution, downloadable | 734,372 / 359,422 | 2 textures, 6 materials | hard-surface practice piece |
| Dyson Hot+Cool Fan https://sketchfab.com/3d-models/dyson-hotcool-fan-f31f9a62d4f64d2293d3e3969a30737e | CC Attribution, downloadable | 3,416 / 1,744 | 4 textures, metalness | |
| Dyson Pure Humidify+Cool https://sketchfab.com/3d-models/dyson-pure-humidifycool-abcba907e7d54483a668854e82eba47d | CC Attribution, downloadable | 499,736 / 325,513 | 0 textures, 5 materials | "Quick mockup" |
| Bladeless Dyson Fan – Clean Product Model https://sketchfab.com/3d-models/bladeless-dyson-fan-clean-product-model-777ab62b891c4f19b55181c52f82fcef | CC BY-NC | 90,000 / 46,472 | 1 texture | |
| Dyson Hot Cool AM09 https://sketchfab.com/3d-models/dyson-hot-cool-am09-a2a229dd61cb436a9e59a6a5d7b3fda7 | Editorial ("Use only in connection with events that are newsworthy or of public interest") | 11,696 / 5,970 | 3 textures | API `price` 1000 (unit undocumented in Sketchfab's swagger; store closed, not buyable) |
| Air Multiplier Dyson https://sketchfab.com/3d-models/air-multiplier-dyson-996ff23f0f564cb58ae6dbad7a63250f | Standard | 1,314 / 672 | 4 (4096² PNG per desc) | store closed |
| Dyson Tower Fan, Dyson TP00 | no licence, not downloadable | 11,360 / 345,840 faces | | view only |
| Generic CC-BY box fans: https://sketchfab.com/3d-models/box-fan-b8cd2aa65036481380060de47e3c9992 ("totally generic non-brand", 5,748 faces, 5 textures); https://sketchfab.com/3d-models/box-fan-b2fc25b82b5247efb864efec9899ca54 (4,960 faces, 1 texture); https://sketchfab.com/3d-models/box-fan-0253498da1fb4301aff5cf447b6fadee (9,134 faces, 0 textures). Generic CC-BY tower fan: https://sketchfab.com/3d-models/tower-fan-4f3dbbc3226448079d0ebc2a2e32ffb9 (1,216 faces, 3 textures). | CC Attribution | | | not Lasko/Dreo |

**TurboSquid** (search: https://www.turbosquid.com/Search/3D-Models/levoit "21 ... levoit 3D models"; /dreo 4; /lasko 9; /dyson-purifier 45; /blueair 0). Every branded listing opened shows the "Editorial Uses Only" label, tooltip: "The intellectual property depicted in this model, including brands, is not affiliated with or endorsed by the original rights holders and must be used under editorial use restrictions." A generic "Box Fan" (2668385) does not show it.

| Listing | Price | Polys / verts | Textures | Label |
|---|---|---|---|---|
| Air Purifier - Levoit Core 400S (SR 3D Visual) https://www.turbosquid.com/3d-models/air-purifier-levoit-core-400s-3d-model-1808091 | $30 | 5,222 / 5,220 | Textures, Materials, UV Mapped; 27.4×27.4×52 cm | Editorial Uses Only |
| Levoit Core 400S Air Purifier White (flugaria) https://www.turbosquid.com/3d-models/3d-model-levoit-core-400s-air-purifier-white-2038854 | $29 | 126,714 / 134,710 | Textures, UV (non-overlapping) | Editorial Uses Only |
| Core 400S Smart True HEPA Air Purifier (theosophy) https://www.turbosquid.com/3d-models/core-400s-smart-true-hepa-air-purifier-3d-2008842 | $19 | 125,672 / 125,926 | textures incl. | Editorial Uses Only |
| Other Levoit on TurboSquid (from search page): Core 200S/600S white/grey $29 each, Core P350 $30, Vital 100 $30, LV-PUR 131 $30, LV-H 128 $30, Classic 200 $30, Core collection $68.50 | | | | not opened individually |
| DREO Air Circulator PolyFan 502 https://www.turbosquid.com/3d-models/3d-dreo-air-circulator-polyfan-502-2319540 | $20 | 342,056 / 177,527 | Textures, UV (mixed); W33 L28 H100 cm | Editorial Uses Only |
| Box Fan Lasko https://www.turbosquid.com/3d-models/box-fan-lasko-737860 | $39 | 84,658 / 83,347 | Textures, UV, PBR | Editorial Uses Only |
| Air Purifier Dyson HP09 PBR https://www.turbosquid.com/3d-models/air-purifier-dyson-hp09-pbr-model-2188626 | $39 | 4,583 / 4,589 | PBR, Real-Time, overlapping UVs | Editorial Uses Only |
| DYSON Pure Cool Me https://www.turbosquid.com/3d-models/dyson-pure-cool-3d-model-1544822 | $29 | 17,951 / 18,266 | PBR | Editorial Uses Only |
| Dyson Pure Cool Me Air Purifier https://www.turbosquid.com/3d-models/3d-dyson-pure-cool-me-air-purifier-model-1820220 | Free | 474,964 / 233,533 | Textures, unknown UVs | Editorial Uses Only |
| Dyson Purifying Fans Collection https://www.turbosquid.com/3d-models/dyson-purifying-fans-collection-3d-model-1845640 / Collection 2 …-1924097 | $59 / $79 | 104,156 / 133,268 | Textures, UV | Editorial Uses Only; SKUs not named in description excerpt |

**CGTrader** (search https://www.cgtrader.com/search?keywords=levoit "Showing 1-67 of 67"; dreo 73 results, one Dreo item; lasko 68 results)

| Listing | Licence | Price | Polys | Textures |
|---|---|---|---|---|
| Air Purifier - Levoit Core 400S (SR-3D-Visual) https://www.cgtrader.com/3d-models/electronics/other/air-purifier-levoit-core-400s | **Royalty Free License (no AI)** | $35 one-time | 5,222 / 5,220 verts | Textures, Materials; "Unwrapped UVs: No" |
| Collection Air Purifier levoit (same seller; Classic 200, Core 400S, Core P350, LV-H 128, LV-PUR 131, Vital 100) https://www.cgtrader.com/3d-model-collections/collection-air-purifier-levoit | Royalty Free | $175.00 | not stated | "Textures ... include" |
| Core 400S Smart True HEPA (theosophy) https://www.cgtrader.com/3d-models/interior/bedroom/core-400s-smart-true-hepa-air-purifier | Royalty Free (no AI) | not captured | 125,672 | PBR, Textures |
| Levoit Core 400S Air Purifier White (flugaria) https://www.cgtrader.com/3d-models/interior/house-interior/levoit-core-400s-air-purifier-white | **Editorial License (no AI)** | $14.50 | 126,714 | Textures |
| Levoit Core Air Purifiers Collection (flugaria, 200S/400S/600S) https://www.cgtrader.com/3d-model-packs/levoit-core-air-purifiers-collection | Editorial License (no AI) | $68.50 | 89,198 / 126,714 / 173,804 | "All textures used have been included" |
| Dyson Purifier Cool White (lennys) https://www.cgtrader.com/3d-models/electronics/other/dyson-purifier-cool-white | Royalty Free (no AI) | $8 | not stated | PBR, Textures; STL/OBJ/BLEND |
| lasko towerfan gray plastic (Soyam) https://www.cgtrader.com/3d-models/electronics/other/lasko-towerfan-gray-plastic-a7c02ccb-83b5-427d-b591-ec5a89978b0a | Royalty Free (no AI) | $25 | not stated | Low-poly, Textures, UV non-overlapping; FBX/PNG |
| Dreo 711S dehumidifier https://www.cgtrader.com/3d-models/industrial/industrial-machine/dreo-711s-110-pint-smart-basement-dehumidifie | Royalty Free (no AI) | not captured | 200,000 | Textures |

Observation: the same SR-3D-Visual Core 400S is "Royalty Free" on CGTrader and "Editorial Uses Only" on TurboSquid. A Royalty Free label on CGTrader does not clear the brand: see CGTrader §20.3 in section 6.

## 6. Trademark and trade dress (what the sites say)

Reported as the sites state it; no legal conclusion of my own.

**TurboSquid**
- Licence definitions: "'Depicted Intellectual Property' means any intellectual property depicted in the 3D Model, including any copyright, trademark, trade dress, right of publicity, or any other proprietary right". Editorial Uses: "may only be used in an editorial manner, relating to events that are newsworthy or of public interest, or an academic manner ... and may not be used for any commercial, promotional, advertising or merchandising use." "A 3D Model with an Editorial Use label may not be modified so that it no longer contains Depicted Intellectual Property." https://www.turbosquid.com/licensing
- Same page, games and WebGL: "Prohibited games uses: Redistributing or otherwise making TurboSquid 3D Models available to end-users ... you should use proprietary formats that cannot be extracted". "TurboSquid allows content to be used in WebGL applications IF the customer/application converts the content from the DCC format to a JavaScript/other non-standard format ... A) the format has no known reverse engineering methods and/or B) The textures and topology of the mesh have been modified in such a way to make it a substantially different product. These uses must be approved in advance". (A served .glb is a standard, readable format.)
- Editorial Use Information (updated April 27, 2026): "'Editorial Use Only' models depict branded or trademarked products owned by other companies." "For any non-editorial purposes, explicit permission from the intellectual property (IP) owner is required." FAQ: "Can I use 'Editorial Use Only' models in a video game? No, using these models in video games is considered a commercial use". Prohibited: "Modifying the model to remove or obscure the depicted intellectual property is prohibited." Allowed: news, documentaries, "Academic and Research Contexts". https://www.turbosquid.com/help/en/articles/9937424-editorial-use-information
- Associated Brands: "Unless explicitly noted, TurboSquid does not license the rights of Other Parties that could be depicted in a 3D Model, such as trademark, trade dress, and other rights." "It is your responsibility as a customer to determine the need for, and get, proper legal clearances". https://www.turbosquid.com/help/en/articles/9937426-associated-brands-information
- **Logos vs shape** (TurboSquid's generic-content policy for sellers): "simply removing logos and brand references from a branded model may not be enough to accurately call a product generic"; "Trade dress refers to visual characteristics of a product, its packaging, and/or its design"; "make sure that you are not copying the contours, surface, and identifying characteristics of one specific product." https://resources.turbosquid.com/general-info/terms-agreements/turbosquids-policy-on-publishing-generic-content/

**CGTrader** (https://www.cgtrader.com/pages/terms-and-conditions)
- §20.3: "Certain Products with third party copyrighted or trademarked images, logos, brand names, etc., may require additional licensing, rights, permissions, releases, or clearance for use. It is the sole responsibility of the Buyer ... to determine ... whether additional licensing ... are necessary".
- §22 Editorial License: "Buyers may only use Products marked 'editorial' or 'editorial license' for legitimate, editorial purposes on some issue of journalistic, editorial, cultural or otherwise newsworthy value ... Editorial uses include use of the Product in a news program, news-related website, or news-related video media. The Buyer understands and agrees that such Products may contain material that is not released from its rights holders."
- §21A (Royalty Free), software: "If you use any Product in software products (such as video games, simulations, or VR-worlds) you must take all commercially reasonable measures to prevent the end user from gaining access to the Product", e.g. "using a proprietary Product format" or "encrypting the Product data". Platforms: allowed if "Product is not downloadable by users ... in the form in which it is downloaded from the Site".

**Sketchfab**
- Licence list from the API (https://api.sketchfab.com/v3/licenses): Editorial = "Use only in connection with events that are newsworthy or of public interest"; Standard = "Under basic restrictions, use worldwide, on all types of media, commercially or not, and in all types of derivative works"; CC BY = "Author must be credited. Commercial use is allowed."; CC BY-NC = "No commercial use."
- Store closed (help page above), so Standard/Editorial models there can't be bought now.
- CC BY 4.0 legal code §2(b)(2): "Patent and trademark rights are not licensed under this Public License." https://creativecommons.org/licenses/by/4.0/legalcode.en — so a CC-BY model of a Dyson or Levoit carries the modeller's copyright licence only.

**Capture apps** (relevant when scanning a branded device you own): KIRI FAQ "scanned proprietary objects may be subjected to copyright"; Polycam requires attribution to Polycam for public display of models (ToS §5.2). See section 2.

**Summary of what the sites say about logos vs shape**: TurboSquid and CGTrader both treat logos/brand names as third-party IP, and TurboSquid's definitions and seller policy extend that to trade dress (product design, "contours, surface, and identifying characteristics"). None of the pages read says that removing a logo is enough; TurboSquid says it "may not be enough". Not checked: any brand owner's own policy (Levoit/Vesync, Dreo, Dyson, Blueair, Lasko) — none of these was read.
