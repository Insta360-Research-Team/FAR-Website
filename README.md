# FAR research homepage

A static project page for *Fast Active Reconstruction by Omnidirectional View* (ICLR 2027).

The public site is [insta360-research-team.github.io/FAR-Website](https://insta360-research-team.github.io/FAR-Website/).

## Preview and build

Run `python3 -m http.server 8046 --bind 127.0.0.1` from the repository root and open [the local preview](http://127.0.0.1:8046/).

After editing JavaScript, CSS, or replay assets, rebuild the site.

```sh
npm install --no-save --no-package-lock three@0.187.0 esbuild@0.25.12
python3 scripts/build.py
python3 scripts/check_replay.py
```

The build bundles `viewer.js` into `assets/viewer.js` and updates the version strings in `index.html` for the bundle, `site.css`, `toc.js` and each replay directory. Commit the updated bundle and HTML with source changes.

The browser check requires Python Playwright, Google Chrome and a running preview. Pass a different preview URL as its first argument if needed. It checks all opening and replay scenes, point counts, cache keys, playback, initialization, split labels, mobile controls, research figures, navigation and the no-WebGL fallback.

## Release

Code, Model and Dataset link to the GitHub repository and the two Hugging Face repositories. The Paper link is still a disabled placeholder: when the paper URL is available, add `href` to `#paper-link` in `index.html`, remove `role`, `aria-disabled` and `data-soon`, and drop the soon dialog and its handler. Configure the host to revalidate HTML on each visit and include query strings in static asset cache keys. Byte-range support lets the opening viewer request just the ground-truth portion of a point cloud and the replay stream its video.

GitHub Pages serves this repository from the `main` branch. The site is built to work from the `/FAR-Website/` subpath.

## Flight demos

- **3D Scenes** shows simulator ground truth along six recorded FAR trajectories. The opening viewer uses the GT prefix of the same binary as the replay. Dragging takes over the camera while playback continues. Reset restores the opening camera and automatic orbit. Narrow screens and reduced-motion preferences start paused. Expand hides the paper credits and enables wheel zoom.
- **RGB-to-3D Flight Replay** starts at Eiffel and offers 13 20-second simulated flights at 30 fps: eight MACARONS++ scenes (cards above the triptych) and five FAR26 scenes (cards below the video: New York City, Rome, Modular Neighborhood, Old Factory and Miami Beach). Interpolated video illustrates the route between captures. FAR uses discrete panoramas and poses. Playback speed has no relation to inference or flight speed. The FAR26 replays are rendered through the SuperSC2D native panorama path (1036×518) and upscaled in the webpage video. Their GT and prediction display clouds are clipped to the half-XY task box, then use the same 2.4M-point adaptive voxel budget and round-point rendering as MACARONS++.
- **Map comparison** uses `comparison.js` to cache color and depth for each side. Dragging the divider composites the two views. Orbiting samples every fourth point until release. Without WebGL, the page keeps the opening poster, replay video and depth pane.
- **Geometry** is shared through `clouds.js` and `trajectory.js`. The generic quadcopter sprite sits at the simulated camera position and respects point depth. Its size is exaggerated for legibility. The opening and replay use separate cameras.

### Export a compact delivery

Run `python3 scripts/flight.py <scene> <run-directory> [output-directory]` from the site root. The default output is `assets/replay/<scene>/`. Use an empty output directory when replacing a run so old captures do not remain. The exporter needs NumPy, SciPy, OpenEXR-enabled OpenCV and imageio-ffmpeg. It reads `poses.csv`, `rgb/`, `depth_gt/`, `depth_pred/`, `video/timeline.csv` and `video/flight_erp.mp4`. Source frames are zero-based. Capture indices start at one.

| Output | Role |
| --- | --- |
| `timeline.json` | Capture anchors drive the GT map. Per-frame `mapSteps` drive predicted depth and the prediction map. Step zero shows initialization. |
| `depth-<capture>.webp` | Only captures marked in `captureValid` have depth images. Colors cover 0–150 m with invalid values masked. |
| `comparison.json` and `comparison.bin` | The manifest holds the camera path, initial view and cumulative counts. The binary stores quantized XYZ and RGB, GT first. Each voxel retains its earliest sample. |
| `erp.mp4` | Continuous 1440 × 720 equirectangular video. |
| `thumb.webp` and `gt-<count>.webp` | Every scene needs a thumbnail. Keep the full GT poster only for opening scenes. |

For display, the prediction cloud excludes points at least 3 m from the complete GT cloud for that run. The five FAR26 scenes additionally clip both GT and prediction clouds to their half-XY task box before the shared 2.4M-point adaptive voxel downsampling and round-point rendering. The depth pane and evaluation metrics are unaffected.

When adding scenes, update the appropriate replay `optgroup` in `index.html`, opening IDs in `viewer.js` if applicable and the expected lists in `scripts/check_replay.py`. Both the desktop rows and the compact menu follow the option groups. Rebuild before testing.

## Research figures

- Main Contributions reports Table 1 means over 11 MACARONS++ scenes. The trajectory gallery compares planners with GT depth in the top row and geometry sources with the FAR planner in the bottom row.
- Reconstruction Quality uses the six panels from Figure 5 with matched crops in `site.css`. The dataset switch changes Table 2 metrics and the sample description independently of the selected example. All methods use the same flights planned with simulator depth.
- Reconstruction Pipeline pairs the original Figure 2 diagram with two short guides. The trajectory figures and pipeline link to full-resolution images.
- The FAR26 gallery opens nine interactive panoramas through `panorama.js`. The five replay examples are independent of the four held-out scenes used to evaluate reconstruction. The other figure controls live in `research.js`. The separate `toc.js` tracks the current chapter.

Outfit and Source Sans 3 are self-hosted in `assets/fonts/`. The site uses the [Insta360 wordmark](https://res.insta360.com/static/e62422e327d41cf6b1a8d9f8659f2575/logo.png) and [Insta360 favicon](https://res.insta360.com/static/b8721190913876c5c9f91ee12ec8dd5f/favicon.ico).
