"""Build the RGB-to-3D flight replay assets for one compact homepage delivery run.

usage: python3 scripts/flight.py <scene> <run-dir> [out-dir]
       out-dir defaults to assets/replay/<scene>

Reads the compact delivery layout (poses.csv, rgb/, depth_gt/, depth_pred/,
video/timeline.csv, video/flight_erp.mp4) and writes:
  timeline.json, comparison.json/bin, erp.mp4, depth-<capture>.webp (valid predictions only),
  thumb.webp, gt-<last-capture>.webp (opening poster)
"""
import csv
import json
import os
from pathlib import Path
import subprocess
import sys

os.environ['OPENCV_IO_ENABLE_OPENEXR'] = '1'
import cv2
import imageio_ffmpeg
import numpy as np
from scipy.spatial import cKDTree
from scipy.spatial.transform import Rotation

SCENE = sys.argv[1]
RUN = Path(sys.argv[2])
OUT = Path(sys.argv[3]) if len(sys.argv) > 3 else Path('assets/replay') / SCENE
OUT.mkdir(parents=True, exist_ok=True)
FPS = 30.0
WIDTH, HEIGHT = 1200, 800
TARGET_POINTS = 2_400_000  # combined GT + prediction budget for comparison.bin
MIN_VOXEL = 0.08  # start fine and grow until the point budget fits
# FAR26 replay runs use the half-XY task boxes from the cloud experiment; display clouds
# are clipped to those boxes before the same adaptive-voxel + round-point strategy.
SCENE_BBOX = {
    'old_factory': [16.03, -46.00, -10.90, 116.92, 61.19, 58.50],
    'rome': [-118.30, -93.08, -12.00, 57.17, 44.45, 34.01],
    'newyork_city': [-71.47, -178.64, -7.05, 118.26, 80.33, 144.29],
    'modular_neighborhood_pack': [-198.06, -244.16, -24.05, 194.81, 178.22, 23.91],
    'miami_beach': [-144.59, -160.93, -22.80, 143.51, 262.70, 102.05],
}


def clip_bbox(p, c, bbox):
    if not len(p):
        return p, c
    x0, y0, z0, x1, y1, z1 = bbox
    keep = ((p[:, 0] >= x0) & (p[:, 0] <= x1) &
            (p[:, 1] >= y0) & (p[:, 1] <= y1) &
            (p[:, 2] >= z0) & (p[:, 2] <= z1))
    return p[keep], c[keep]


def save(name, img, quality=85):
    assert cv2.imwrite(str(OUT / f'{name}.webp'), img, [cv2.IMWRITE_WEBP_QUALITY, quality])


# ---------- delivery inputs ----------
poses = np.loadtxt(RUN / 'poses.csv', delimiter=',', skiprows=1, usecols=range(9))
poses = poses[np.argsort(poses[:, 0])]
captures = sorted((RUN / 'rgb').glob('frame_*.png'))
assert len(captures) == len(poses), (len(captures), len(poses))
with (RUN / 'video' / 'timeline.csv').open() as f:
    rows = list(csv.DictReader(f))
frames = len(rows)
assert frames == 600 and abs(float(rows[1]['video_time_s']) - 1 / FPS) < 1e-5
anchors = []
for r in rows:
    if r['capture_idx']:
        anchors.append([int(r['capture_idx']), int(r['video_frame'])])
assert len(anchors) == len(poses) and [c for c, _ in anchors] == list(range(1, len(poses) + 1))
positions = np.array([[float(r['x_enu']), float(r['y_enu']), float(r['z_enu'])] for r in rows])
map_steps = [int(r['map_step']) for r in rows]
assert anchors[0][1] == 0 and anchors[-1][1] == frames - 1
for i, row in enumerate(rows):
    assert int(row['video_frame']) == i and abs(float(row['video_time_s']) - i / FPS) < 1e-5
    assert 0 <= map_steps[i] <= int(row['last_capture_idx'])
    assert i == 0 or map_steps[i] >= map_steps[i - 1]
for cap, i in anchors:
    assert np.linalg.norm(positions[i] - poses[cap - 1, 2:5]) < .001


def capture_name(cap):
    idx = int(poses[cap - 1, 0])
    assert idx == cap - 1
    return f'frame_{idx:06d}'


def read_depth(path):
    d = cv2.imread(str(path), -1)
    assert d is not None and d.ndim == 2, path
    return d.astype(np.float32)


def cloud_from(depth, rgb, pose):
    h, w = depth.shape
    y, x = np.mgrid[:h:2, :w:2]
    lon = (x + .5) * 2 * np.pi / w - np.pi
    lat = np.pi / 2 - (y + .5) * np.pi / h
    rays = np.stack([np.cos(lat) * np.cos(lon), np.cos(lat) * np.sin(lon), -np.sin(lat)], -1)
    dirs = Rotation.from_quat(pose[5:9]).apply(rays.reshape(-1, 3))[:, [1, 0, 2]] * [1, 1, -1]
    d = depth[::2, ::2].ravel()
    keep = (d > .5) & (d < 130)
    pts = dirs[keep] * d[keep, None] + pose[2:5]
    col = rgb[::2, ::2].reshape(-1, 3)[keep]
    return pts.astype(np.float32), col

# ---------- per-capture clouds + depth displays ----------
empty_p = np.zeros((0, 3), np.float32)
empty_c = np.zeros((0, 3), np.uint8)
gt_frames, pred_raw, valid = [], [], []
all_gt = []
for cap in range(1, len(poses) + 1):
    name = capture_name(cap)
    pose = poses[cap - 1]
    rgb = cv2.imread(str(RUN / 'rgb' / f'{name}.png'))
    gt = read_depth(RUN / 'depth_gt' / f'{name}.exr')
    assert gt.shape == rgb.shape[:2]
    g, gc = cloud_from(gt, rgb, pose)
    all_gt.append(g)
    if SCENE in SCENE_BBOX:
        g, gc = clip_bbox(g, gc, SCENE_BBOX[SCENE])
    gt_frames.append((g, gc))
    ppath = RUN / 'depth_pred' / f'{name}.exr'
    if ppath.exists():
        pred = read_depth(ppath)
        assert pred.shape == gt.shape
        p, pc = cloud_from(pred, rgb, pose)
        pred_raw.append((p, pc))
        valid.append(True)
        display = cv2.applyColorMap(np.clip(255 - pred * 255 / 150, 0, 255).astype('uint8'), cv2.COLORMAP_INFERNO)
        display[(pred >= 999) | (pred <= 0) | ~np.isfinite(pred)] = [24, 22, 20]
        save(f'depth-{cap}', display)
    else:
        pred_raw.append((empty_p, empty_c))
        valid.append(False)

# Display filter: keep predicted points within 3 m of the complete GT cloud.
tree = cKDTree(np.concatenate(all_gt))
pred_frames = []
for p, c in pred_raw:
    if len(p):
        keep = tree.query(p, distance_upper_bound=3, workers=4)[0] < 3
        pred_frames.append((p[keep], c[keep]))
    else:
        pred_frames.append((empty_p, empty_c))
if SCENE in SCENE_BBOX:
    pred_frames = [clip_bbox(p, c, SCENE_BBOX[SCENE]) for p, c in pred_frames]

# ---------- shared camera projection ----------
# Frame the flight and its subject. Distant terrain should not shrink the
# building to a speck. Use the same 30-degree vertical FOV as the 3D viewer.
axis = np.array([-1., -.52, .72 if SCENE in ('bridge', 'pisa', 'colosseum') else .49])
axis /= np.linalg.norm(axis)
right = np.cross([0, 0, 1], axis)
right /= np.linalg.norm(right)
basis = np.stack([right, np.cross(axis, right), axis]).T
center = (positions.min(0) + positions.max(0)) / 2
q = (positions - center) @ basis
dist = np.max(q[:, 2] + np.maximum(abs(q[:, 0]) / .235, abs(q[:, 1]) / .17))
# Short flights around tall monuments need extra headroom.
dist = max(dist, {'liberty': 240, 'redeemer': 175}.get(SCENE, 0))
if SCENE not in ('liberty', 'redeemer'):
    center -= basis[:, 1] * dist * .036
focal = (HEIGHT / 2) / np.tan(np.deg2rad(15))


def project(p):
    q = (p - center) @ basis
    denom = np.maximum(.01, dist - q[:, 2])
    return np.stack([q[:, 0] * focal / denom + WIDTH / 2,
                     -q[:, 1] * focal / denom + HEIGHT / 2], 1), q[:, 2]


# ---------- final GT poster + thumbnail ----------
zbuf = np.full((HEIGHT, WIDTH), -np.inf)
canvas = np.full((HEIGHT, WIDTH, 3), [26, 22, 19], 'uint8')
for p, c in gt_frames:
    if len(p):
        uv, z = project(p)
        x, y = np.rint(uv).astype(int).T
        ok = (z < dist) & (x >= 0) & (y >= 0) & (x < WIDTH) & (y < HEIGHT)
        x, y, z, c = x[ok], y[ok], z[ok], c[ok]
        np.maximum.at(zbuf, (y, x), z)
        keep = zbuf[y, x] == z
        canvas[y[keep], x[keep]] = c[keep]

# Fill one-pixel gaps once after accumulating the complete GT cloud.
image = canvas.copy()
empty = ~np.isfinite(zbuf)
for dy, dx in [(1, 0), (0, 1), (-1, 0), (0, -1)]:
    dest = (slice(1, -1), slice(1, -1))
    src = (slice(1 + dy, HEIGHT - 1 + dy), slice(1 + dx, WIDTH - 1 + dx))
    fill = empty[dest] & np.isfinite(zbuf[src])
    image[dest][fill] = canvas[src][fill]
    empty[dest][fill] = False
save(f'gt-{len(poses)}', image)
save('thumb', cv2.resize(image, (300, 200), interpolation=cv2.INTER_AREA), 90)

# ---------- quantized cumulative split clouds ----------
map_frames = []
for cap in range(1, len(poses) + 1):
    g, gc = gt_frames[cap - 1]
    p, pc = pred_frames[cap - 1]
    map_frames.append({'gt': (g, gc), 'prediction': (p, pc)})

gt_cat = np.concatenate([f['gt'][0] for f in map_frames]).astype(np.float64)
pr_cat = np.concatenate([f['prediction'][0] for f in map_frames]).astype(np.float64)
voxel = MIN_VOXEL
for _ in range(14):
    def n_unique(xyz, v):
        cells = np.floor(xyz / v).astype(np.int64)
        x, y, z = cells.T
        return len(np.unique(x * 2**32 + y * 2**16 + z))
    total = n_unique(gt_cat, voxel) + n_unique(pr_cat, voxel)
    if total <= TARGET_POINTS:
        break
    voxel *= max((total / TARGET_POINTS) ** .5, 1.002)
print(SCENE, 'voxel %.3f unique total ~%d' % (voxel, total), flush=True)

manifest = dict(scene=SCENE, fps=FPS, frames=frames, duration_s=frames / FPS,
                anchors=anchors, captureValid=valid, mapSteps=map_steps)
(OUT / 'timeline.json').write_text(json.dumps(manifest, separators=(',', ':')))

eye = (center + axis * dist).round(2)
comp = dict(path=np.round(positions, 4).tolist(), target=center.round(2).tolist(),
            eye=eye.tolist(), voxel=round(float(voxel), 4),
            pointStyle='round', pointScale=2.0, pointMinPx=2.0, pointMaxPx=5.0)
if SCENE in SCENE_BBOX:
    comp['bbox'] = SCENE_BBOX[SCENE]
with (OUT / 'comparison.bin').open('wb') as data:
    for side in ('gt', 'prediction'):
        xyz = np.concatenate([f[side][0] for f in map_frames]).astype(np.float64)
        rgb = np.concatenate([f[side][1] for f in map_frames]).astype(np.uint8)
        if len(xyz):
            cells = np.floor(xyz / voxel).astype(np.int64)
            x, y, z = cells.T
            assert np.abs(cells).max() < 32768
            _, first = np.unique(x * 2**32 + y * 2**16 + z, return_index=True)
            first.sort()
            xyz = xyz[first]
            rgb = rgb[first, ::-1]
            ends = np.cumsum([len(f[side][0]) for f in map_frames])
            prefix = np.concatenate(([0], np.searchsorted(first, ends)))
            lo, hi = xyz.min(0), xyz.max(0)
            quantized = np.rint((xyz - lo) / (hi - lo) * 65535).astype('<u2')
            quantized.tofile(data)
            rgb.tofile(data)
            if data.tell() % 2:
                data.write(b'\0')
            comp[side] = dict(lo=lo.tolist(), hi=hi.tolist(), prefix=prefix.tolist())
            print(OUT, side, len(first), flush=True)
        else:
            comp[side] = dict(lo=[0, 0, 0], hi=[1, 1, 1], prefix=[0] * (len(map_frames) + 1))
(OUT / 'comparison.json').write_text(json.dumps(comp, separators=(',', ':')))

# ---------- video (1440x720, 30 fps, faststart) ----------
src = RUN / 'video' / 'flight_erp.mp4'
cap = cv2.VideoCapture(str(src))
assert int(cap.get(cv2.CAP_PROP_FRAME_COUNT)) == frames
assert abs(cap.get(cv2.CAP_PROP_FPS) - FPS) < .01
cap.release()
subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(), '-loglevel', 'error', '-y', '-i', str(src),
                '-an', '-vf', 'scale=1440:-2:flags=lanczos', '-c:v', 'libx264', '-threads', '6',
                '-crf', '21', '-preset', 'medium', '-pix_fmt', 'yuv420p', '-g', '30',
                '-movflags', '+faststart', str(OUT / 'erp.mp4')], check=True)
print(SCENE, 'done', flush=True)
