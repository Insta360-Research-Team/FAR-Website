import {
  Mesh, MeshBasicMaterial, FrontSide, BackSide, BufferGeometry, BufferAttribute, Color,
  Vector3, Sprite, SpriteMaterial, TextureLoader
} from 'three';

// ---------- trajectory tube (parallel transport frames), revealed with drawRange ----------
const RADIAL = 8;
function buildTube(pts, radius) {
  const n = pts.length, P = pts.map(p => new Vector3(...p));
  const T = P.map((p, i) => new Vector3().subVectors(P[Math.min(i + 1, n - 1)], P[Math.max(i - 1, 0)]).normalize());
  let N = new Vector3(0, 0, 1);
  if (Math.abs(N.dot(T[0])) > 0.9) N.set(1, 0, 0);
  N.sub(T[0].clone().multiplyScalar(N.dot(T[0]))).normalize();
  const pos = new Float32Array(n * RADIAL * 3);
  const idx = new Uint32Array((n - 1) * RADIAL * 6);
  const B = new Vector3(), v = new Vector3();
  for (let i = 0; i < n; i++) {
    if (i > 0) { N.sub(T[i].clone().multiplyScalar(N.dot(T[i]))).normalize(); }
    B.crossVectors(T[i], N);
    for (let j = 0; j < RADIAL; j++) {
      const a = (j / RADIAL) * Math.PI * 2, k = (i * RADIAL + j) * 3;
      v.copy(P[i]).addScaledVector(N, Math.cos(a) * radius).addScaledVector(B, Math.sin(a) * radius);
      pos.set([v.x, v.y, v.z], k);
    }
  }
  let t = 0;
  for (let i = 0; i < n - 1; i++) for (let j = 0; j < RADIAL; j++) {
    const a = i * RADIAL + j, b = i * RADIAL + (j + 1) % RADIAL, a2 = a + RADIAL, b2 = b + RADIAL;
    idx.set([a, b, a2, b, b2, a2], t); t += 6;
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setIndex(new BufferAttribute(idx, 1));
  return g;
}

// The sprite is centered on the recorded position. Its world-space size
// stays constant while orbiting, so perspective and point depth apply.
export function createTrajectory(scene, onReady) {
  const texture = new TextureLoader().load('assets/quadcopter.png', onReady);
  const drone = new Sprite(new SpriteMaterial({
    map: texture, depthTest: true, depthWrite: false, sizeAttenuation: true
  }));
  drone.visible = false;
  drone.renderOrder = 3;
  scene.add(drone);

  let path, line, casing, baseWidth = 0;
  function tube(radius, color, order, side) {
    // Only scene geometry writes depth. The route cannot cover the drone.
    const material = new MeshBasicMaterial({
      color, side, transparent: true, depthWrite: false
    });
    const mesh = new Mesh(buildTube(path, radius), material);
    mesh.renderOrder = order;
    scene.add(mesh);
    return mesh;
  }
  function clear() {
    drone.visible = false;
    if (!path) return;
    for (const mesh of [line, casing]) {
      scene.remove(mesh);
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    path = line = casing = null;
  }
  function setPath(points, width, radius, outline) {
    clear();
    path = points;
    baseWidth = width;
    casing = tube(radius * outline, 0xffffff, 1, BackSide);
    line = tube(radius, new Color(249/255, 49/255, 29/255), 2, FrontSide);
  }
  function fit(viewWidth) {
    // Compensate for a small viewport, never for orbit distance.
    const width = baseWidth * Math.min(1.7, Math.max(1, 600 / viewWidth));
    drone.scale.set(width, width * 5 / 8, 1);
  }
  function setEnd(index) {
    const count = Math.max(0, index) * RADIAL * 6;
    line.geometry.setDrawRange(0, count);
    casing.geometry.setDrawRange(0, count);
    drone.visible = index >= 0;
    if (drone.visible) drone.position.fromArray(path[index]);
  }
  return { setPath, setEnd, fit, clear };
}
