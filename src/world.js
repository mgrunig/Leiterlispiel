// Szene, Brett, Figuren, Würfel und Zeitsteuerung.
import * as THREE from 'three';
import { OrbitControls } from '../vendor/addons/OrbitControls.js';
import { RoundedBoxGeometry } from '../vendor/addons/RoundedBoxGeometry.js';
import { GOAL, SIZE, TYPES, cellToGrid } from './logic.js';
import { STEP, cellPosition, createPiece, ease, hop } from './pieces.js';
import { sound } from './audio.js';

const GROUND = -0.5;
const DIE_REST = new THREE.Vector3(3.4, GROUND + 0.45, 6.5);
const UP = new THREE.Vector3(0, 1, 0);
const reduced = matchMedia('(prefers-reduced-motion: reduce)');

function standard(color, extra) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.7, ...extra });
}

function add(parent, geometry, material, x, y, z) {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

export function createWorld(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.shadowMap.enabled = true;
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xbfe3f2);
  scene.fog = new THREE.Fog(0xbfe3f2, 38, 85);
  const camera = new THREE.PerspectiveCamera(38, 1, 0.5, 140);
  const controls = new OrbitControls(camera, canvas);
  Object.assign(controls, { enableDamping: true, enablePan: false, maxPolarAngle: 1.35, minDistance: 6 });

  scene.add(new THREE.HemisphereLight(0xeaf6ff, 0x8fae6a, 1.9));
  const sun = new THREE.DirectionalLight(0xfff1d6, 2.3);
  sun.position.set(-7, 15, 9);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -10, right: 10, top: 10, bottom: -10, near: 1, far: 40 });
  sun.shadow.normalBias = 0.03;
  scene.add(sun);

  // --- Zeitsteuerung: alles läuft über tick(), damit Tempo und Pause greifen
  let time = 0;
  let speed = 1;
  let tweens = [];
  function animate(ms, fn) {
    return new Promise((done) => tweens.push({ age: 0, ms, fn, done }));
  }
  const wait = (ms) => animate(ms, () => {});

  const clouds = buildScenery(scene);
  const tiles = buildBoard(scene, renderer);
  const flag = buildFlag(scene);
  const die = buildDie(scene);
  const particles = buildParticles(scene);

  // --- Figuren
  let pawns = [];
  let active = -1;
  const arrow = add(scene, new THREE.ConeGeometry(0.16, 0.32, 4), new THREE.MeshBasicMaterial({ color: 0xffffff }), 0, 0, 0);
  arrow.rotation.x = Math.PI;
  arrow.castShadow = false;
  arrow.visible = false;

  /** Platz einer Figur. Teilen sich mehrere ein Feld, rücken sie auseinander. */
  function slot(i, cell = pawns[i].cell) {
    const mates = pawns.map((p, k) => (k === i || p.cell === cell ? k : -1)).filter((k) => k >= 0);
    const p = cellPosition(cell);
    if (mates.length > 1) {
      const k = mates.indexOf(i);
      p.x += k % 2 ? 0.23 : -0.23;
      p.z += k < 2 ? 0.2 : -0.24;
    }
    return p;
  }

  function settle() {
    const moves = pawns.map((pawn, i) => ({ g: pawn.group, from: pawn.group.position.clone(), to: slot(i) }));
    if (moves.every((m) => m.from.distanceTo(m.to) < 0.001)) return Promise.resolve();
    return animate(180, (k) => moves.forEach((m) => m.g.position.lerpVectors(m.from, m.to, k)));
  }

  // --- Brettelemente
  let pieces = [];
  let markers = [];

  function reset(game) {
    tweens = [];
    particles.clear();
    pieces.forEach((p) => p.dispose());
    markers.forEach((m) => m.removeFromParent());
    pawns.forEach((p) => p.group.removeFromParent());
    pieces = game.board.elements.map(createPiece);
    pieces.forEach((p) => scene.add(p.group));
    markers = game.board.specials.map((s) => buildMarker(scene, s));
    pawns = game.players.map((p) => ({ cell: p.cell, color: p.color, group: buildPawn(scene, p.color) }));
    pawns.forEach((p, i) => p.group.position.copy(slot(i)));
    active = -1;
    tiles.paint(game.board);
    die.position.copy(DIE_REST);
  }

  async function walk(i, path) {
    const { group } = pawns[i];
    for (const [n, cell] of path.entries()) {
      sound.step(n);
      await hop(animate, group, cellPosition(cell), 260, 0.45);
      pawns[i].cell = cell;
      await wait(30);
    }
    await settle();
  }

  async function ride(i, element) {
    const pawn = pawns[i];
    pawn.cell = element.to;
    const piece = pieces.find((p) => p.id === element.id);
    await piece.ride(pawn.group, slot(i), { animate, sound, color: pawn.color, puff: particles.puff });
    await settle();
  }

  async function relocate(element, board) {
    sound.move();
    await pieces.find((p) => p.id === element.id).relocate(element, animate);
    tiles.paint(board);
  }

  async function throwDie(value) {
    sound.die();
    const face = die.userData.normals[value - 1];
    const final = new THREE.Quaternion().setFromAxisAngle(UP, Math.random() * 1.2 - 0.6)
      .multiply(new THREE.Quaternion().setFromUnitVectors(face, UP));
    const axis = new THREE.Vector3(Math.random() - 0.5, 0.3, -1).normalize();
    const start = new THREE.Vector3(8.5, 2.5, 9);
    const spin = new THREE.Quaternion();
    await animate(1150, (k) => {
      const e = 1 - (1 - k) ** 2;
      die.position.lerpVectors(start, DIE_REST, e);
      die.position.y = DIE_REST.y + Math.abs(Math.cos(e * Math.PI * 2.5)) * 2.4 * (1 - e) ** 1.2;
      spin.setFromAxisAngle(axis, (1 - e) * 15);
      die.quaternion.multiplyQuaternions(spin, final);
    });
  }

  async function celebrate(i) {
    active = i;
    sound.win();
    const { group } = pawns[i];
    const base = group.position.clone();
    for (let n = 0; n < 5; n++) {
      if (!reduced.matches) particles.confetti(base);
      await animate(520, (k) => {
        group.position.y = base.y + 4 * k * (1 - k) * 0.9;
        group.rotation.y = ease(k) * Math.PI * 2;
      });
    }
    group.rotation.y = 0;
  }

  // --- Bild für Bild
  function tick(seconds) {
    const dt = Math.min(seconds, 0.1) * speed;
    time += dt;
    const motion = reduced.matches ? 0.2 : 1;
    const list = tweens;
    tweens = [];
    for (const t of list) {
      t.age += dt * 1000;
      t.fn(Math.min(1, t.age / t.ms));
      if (t.age >= t.ms) t.done();
      else tweens.push(t);
    }
    for (const p of pieces) p.update(time, motion);
    for (const [i, m] of markers.entries()) {
      m.rotation.y = Math.sin(time * 1.6 + i) * 0.8 * motion;
      m.position.y = m.userData.y + 0.07 * Math.sin(time * 2 + i) * motion;
    }
    pawns.forEach((p, i) => {
      p.group.children[0].position.y = i === active ? Math.abs(Math.sin(time * 4)) * 0.12 * motion : 0;
    });
    arrow.visible = active >= 0 && pawns[active].group.visible;
    if (arrow.visible) {
      arrow.position.copy(pawns[active].group.position);
      arrow.position.y += 1.3 + 0.1 * Math.sin(time * 4) * motion;
      arrow.rotation.y = time * 2 * motion;
    }
    flag(time * motion);
    for (const c of clouds) c.position.x = ((c.userData.x + time * c.userData.v * motion + 45) % 90) - 45;
    particles.update(dt);
    controls.update();
    renderer.render(scene, camera);
  }

  /** Stellt die Kamera so, dass Brett und Würfel zwischen die Anzeigen passen. */
  function resize({ top = 0, bottom = 0 } = {}) {
    const w = innerWidth;
    const h = innerHeight;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.clearViewOffset();
    controls.target.set(0, 0.5, 0.4);
    const usable = Math.max(0.4, (h - top - bottom) / h);
    const dir = new THREE.Vector3(0, 1.12, 1).normalize();
    const corners = [];
    for (const x of [-5.5, 5.5]) corners.push([x, -0.5, 5.5], [x, 3.9, -5.2]);
    corners.push([4.2, -0.5, 7.2], [-4.2, -0.5, 6.2]);
    const v = new THREE.Vector3();
    let lo = 0;
    let hi = 0;
    for (let d = 10; d < 70; d += 0.5) {
      camera.position.copy(controls.target).addScaledVector(dir, d);
      camera.lookAt(controls.target);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      const ndc = corners.map((c) => v.set(...c).project(camera).toArray());
      lo = Math.min(...ndc.map((c) => c[1]));
      hi = Math.max(...ndc.map((c) => c[1]));
      if (ndc.every((c) => Math.abs(c[0]) < 0.97) && hi - lo < usable * 1.94) break;
    }
    // Mitte des Bretts in die Mitte des freien Bereichs rücken
    const shift = (bottom - top) / 2 - ((lo + hi) / 2) * (h / 2);
    camera.setViewOffset(w, h, 0, shift, w, h);
    controls.maxDistance = camera.position.distanceTo(controls.target) * 1.4;
    controls.update();
  }

  const ray = new THREE.Raycaster();
  function hitsDie(event) {
    const p = new THREE.Vector2((event.clientX / innerWidth) * 2 - 1, 1 - (event.clientY / innerHeight) * 2);
    ray.setFromCamera(p, camera);
    return ray.intersectObject(die).length > 0;
  }

  return {
    reset, walk, ride, relocate, throwDie, celebrate, wait, tick, resize, hitsDie,
    setActive: (i) => { active = i; },
    setSpeed: (s) => { speed = s; },
  };
}

function buildScenery(scene) {
  const ground = add(scene, new THREE.CircleGeometry(90, 48), standard(0x86b95a, { roughness: 1 }), 0, GROUND, 0);
  ground.rotation.x = -Math.PI / 2;
  ground.castShadow = false;
  const rock = standard(0x8c9bab, { flatShading: true });
  const snow = standard(0xffffff, { flatShading: true });
  for (const [x, z, r, h] of [[-26, -34, 13, 17], [-9, -42, 15, 22], [10, -38, 12, 16], [27, -36, 15, 20], [44, -30, 12, 13], [-44, -28, 12, 13]]) {
    add(scene, new THREE.ConeGeometry(r, h, 7), rock, x, h / 2 + GROUND, z).castShadow = false;
    add(scene, new THREE.ConeGeometry(r * 0.36, h * 0.36, 7), snow, x, h * 0.825 + GROUND, z).castShadow = false;
  }
  const trunk = new THREE.CylinderGeometry(0.12, 0.16, 0.6, 6);
  const crown = new THREE.ConeGeometry(0.85, 1.5, 7);
  const bark = standard(0x7a5230);
  const green = standard(0x2f6f45, { flatShading: true });
  for (const [x, z, s] of [[-9, -6, 1.2], [-11, -2, 1], [-10, 3, 0.8], [9, -7, 1.3], [11, -3, 1], [10.5, 1.5, 0.85], [-6, -10, 1.1], [6.5, -11, 1], [0.5, -12, 1.3], [-14, -8, 1.5], [14, -9, 1.5]]) {
    const tree = new THREE.Group();
    add(tree, trunk, bark, 0, 0.3, 0);
    add(tree, crown, green, 0, 1.2, 0);
    add(tree, crown, green, 0, 1.9, 0).scale.setScalar(0.72);
    tree.position.set(x, GROUND, z);
    tree.scale.setScalar(s);
    scene.add(tree);
  }
  const puff = new THREE.SphereGeometry(1, 12, 9);
  const white = new THREE.MeshBasicMaterial({ color: 0xffffff });
  return [[-20, 13, -26, 0.5], [6, 16, -30, 0.35], [28, 12, -25, 0.45]].map(([x, y, z, v]) => {
    const cloud = new THREE.Group();
    for (const [dx, dy, s] of [[-1.6, 0, 1.1], [0, 0.4, 1.6], [1.7, 0, 1.2]]) {
      const m = new THREE.Mesh(puff, white);
      m.position.set(dx, dy, 0);
      m.scale.set(s * 1.3, s * 0.8, s);
      cloud.add(m);
    }
    cloud.position.set(x, y, z);
    cloud.userData = { x, v };
    scene.add(cloud);
    return cloud;
  });
}

function buildBoard(scene, renderer) {
  const wood = standard(0x9c5f31);
  for (let row = 0; row < SIZE; row++) {
    const h = row * STEP - GROUND - 0.12;
    add(scene, new THREE.BoxGeometry(10.5, h, 1), wood, 0, GROUND + h / 2, 4.5 - row);
  }
  add(scene, new THREE.BoxGeometry(10.5, 0.4, 0.25), wood, 0, GROUND + 0.2, 5.12);

  const tiles = new THREE.InstancedMesh(new RoundedBoxGeometry(0.95, 0.24, 0.95, 3, 0.06), standard(0xffffff), GOAL);
  tiles.receiveShadow = true;
  tiles.castShadow = true;
  scene.add(tiles);

  // Zahlen aller Felder in einer Textur, damit ein Zeichenaufruf genügt
  const px = 204;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = px * SIZE;
  const g = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const [pos, uv, index] = [[], [], []];
  const m = new THREE.Matrix4();
  const p = new THREE.Vector3();
  for (let cell = 1; cell <= GOAL; cell++) {
    cellPosition(cell, p);
    tiles.setMatrixAt(cell - 1, m.makeTranslation(p.x, p.y - 0.12, p.z));
    const { row, col } = cellToGrid(cell);
    const n = pos.length / 3;
    for (const [dx, dy] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
      pos.push(p.x - 0.45 + dx * 0.9, p.y + 0.004, p.z + 0.45 - dy * 0.9);
      uv.push((col + dx) / SIZE, (row + dy) / SIZE);
    }
    index.push(n, n + 1, n + 2, n, n + 2, n + 3);
  }
  const labels = new THREE.BufferGeometry();
  labels.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  labels.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  labels.setIndex(index);
  labels.computeVertexNormals();
  const top = new THREE.Mesh(labels, new THREE.MeshStandardMaterial({ map: texture, transparent: true, roughness: 0.8 }));
  top.receiveShadow = true;
  scene.add(top);

  const color = new THREE.Color();
  function paint(board) {
    const tint = new Map([[1, 0x3f9b4f], [GOAL, 0x2f5fc4]]);
    for (const e of board.elements) {
      const up = TYPES[e.type].dir > 0;
      tint.set(e.from, up ? 0x7ccb6b : 0xf0705f);
      tint.set(e.to, up ? 0xd3efc6 : 0xfbd2c2);
    }
    g.clearRect(0, 0, canvas.width, canvas.height);
    g.textBaseline = 'alphabetic';
    for (let cell = 1; cell <= GOAL; cell++) {
      const { row, col } = cellToGrid(cell);
      tiles.setColorAt(cell - 1, color.set(tint.get(cell) ?? ((row + col) % 2 ? 0xf4f7fb : 0xb9d0ee)));
      const x = col * px;
      const y = (SIZE - row) * px;
      const end = cell === 1 || cell === GOAL;
      g.fillStyle = end ? '#ffffff' : '#1d2f45';
      g.textAlign = end ? 'center' : 'left';
      g.font = `800 ${end ? 58 : 62}px system-ui, sans-serif`;
      g.fillText(end ? (cell === 1 ? 'START' : 'ZIEL') : cell, end ? x + px / 2 : x + 14, y - 16);
    }
    tiles.instanceColor.needsUpdate = true;
    texture.needsUpdate = true;
  }
  return { paint };
}

function buildFlag(scene) {
  const base = cellPosition(GOAL);
  add(scene, new THREE.CylinderGeometry(0.035, 0.035, 1.7, 8), standard(0xf2f2f2), base.x - 0.38, base.y + 0.85, base.z - 0.38);
  const geometry = new THREE.PlaneGeometry(0.8, 0.5, 14, 4);
  const cloth = add(scene, geometry, standard(0xffc91f, { side: THREE.DoubleSide }), base.x + 0.04, base.y + 1.42, base.z - 0.38);
  cloth.receiveShadow = false;
  const p = geometry.attributes.position;
  return (time) => {
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i) + 0.4;
      p.setZ(i, Math.sin(x * 7 - time * 5) * 0.12 * x);
    }
    p.needsUpdate = true;
    geometry.computeVertexNormals();
  };
}

function buildMarker(scene, special) {
  const group = new THREE.Group();
  if (special.type === 'again') {
    const shape = new THREE.Shape();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 ? 0.12 : 0.27;
      const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
      shape[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r);
    }
    const geometry = new THREE.ExtrudeGeometry(shape, { depth: 0.07, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments: 2 });
    add(group, geometry, standard(0xffb703, { roughness: 0.35 }), 0, 0, -0.035);
  } else {
    const bar = new RoundedBoxGeometry(0.13, 0.42, 0.1, 2, 0.03);
    for (const x of [-0.12, 0.12]) add(group, bar, standard(0x6b4fc0), x, 0, 0);
  }
  cellPosition(special.cell, group.position);
  group.position.y += 0.5;
  group.position.z -= 0.12;
  group.userData.y = group.position.y;
  scene.add(group);
  return group;
}

function buildPawn(scene, color) {
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);
  const material = standard(color, { roughness: 0.3 });
  const profile = [[0, 0], [0.24, 0], [0.25, 0.07], [0.19, 0.13], [0.11, 0.36], [0.09, 0.52], [0.15, 0.55], [0, 0.6]];
  add(body, new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), 28), material, 0, 0, 0);
  add(body, new THREE.SphereGeometry(0.18, 24, 18), material, 0, 0.72, 0);
  const eye = new THREE.SphereGeometry(0.03, 10, 8);
  for (const x of [-0.065, 0.065]) add(body, eye, standard(0x14202b), x, 0.76, 0.165);
  scene.add(group);
  return group;
}

function buildDie(scene) {
  // Reihenfolge der Würfelseiten: +x, -x, +y, -y, +z, -z
  const values = [3, 4, 1, 6, 2, 5];
  const axes = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  const spots = { tl: [0.26, 0.26], tr: [0.74, 0.26], ml: [0.26, 0.5], mr: [0.74, 0.5], bl: [0.26, 0.74], br: [0.74, 0.74], c: [0.5, 0.5] };
  const pips = [['c'], ['tl', 'br'], ['tl', 'c', 'br'], ['tl', 'tr', 'bl', 'br'], ['tl', 'tr', 'c', 'bl', 'br'], ['tl', 'tr', 'ml', 'mr', 'bl', 'br']];
  const materials = values.map((value) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const g = canvas.getContext('2d');
    g.fillStyle = '#fffdf6';
    g.fillRect(0, 0, 128, 128);
    g.fillStyle = value === 1 ? '#d62839' : '#1d2f45';
    for (const key of pips[value - 1]) {
      g.beginPath();
      g.arc(spots[key][0] * 128, spots[key][1] * 128, value === 1 ? 17 : 12, 0, Math.PI * 2);
      g.fill();
    }
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    return standard(0xffffff, { map, roughness: 0.3 });
  });
  const die = add(scene, new RoundedBoxGeometry(0.9, 0.9, 0.9, 4, 0.13), materials, 0, 0, 0);
  die.position.copy(DIE_REST);
  die.userData.normals = [];
  values.forEach((value, i) => { die.userData.normals[value - 1] = new THREE.Vector3(...axes[i]); });
  return die;
}

function buildParticles(scene) {
  const count = 320;
  const geometry = new THREE.IcosahedronGeometry(0.1, 0);
  const cloud = new THREE.InstancedMesh(geometry, new THREE.MeshBasicMaterial({ color: 0xffffff }), count);
  cloud.frustumCulled = false;
  scene.add(cloud);
  const items = Array.from({ length: count }, () => ({ life: 0, max: 1, p: new THREE.Vector3(), v: new THREE.Vector3(), g: 0, s: 1 }));
  const color = new THREE.Color();
  const m = new THREE.Matrix4();
  const party = [0xe23a2e, 0x2f6fd6, 0xffc91f, 0x4caf3f, 0xe85d9e];
  const spread = (n) => (Math.random() - 0.5) * n;
  let next = 0;
  function emit(origin, hex, life, gravity, size) {
    const i = next;
    next = (next + 1) % count;
    const it = items[i];
    Object.assign(it, { life, max: life, g: gravity, s: size });
    it.p.copy(origin);
    cloud.setColorAt(i, color.set(hex));
    cloud.instanceColor.needsUpdate = true;
    return it;
  }
  return {
    puff(origin) {
      emit(origin, 0xffffff, 0.9, 0, 1.5).v.set(spread(0.6), -0.4, spread(0.6));
    },
    confetti(origin) {
      for (let i = 0; i < 60; i++) {
        emit(origin, party[i % party.length], 2 + Math.random(), 7, 0.8).v.set(spread(5), 5 + Math.random() * 3, spread(5));
      }
    },
    clear() {
      for (const it of items) it.life = 0;
    },
    update(dt) {
      items.forEach((it, i) => {
        if (it.life > 0) {
          it.life -= dt;
          it.v.y -= it.g * dt;
          it.p.addScaledVector(it.v, dt);
        }
        const s = Math.max(0, it.life / it.max) * it.s;
        cloud.setMatrixAt(i, m.makeScale(s, s, s).setPosition(it.p));
      });
      cloud.instanceMatrix.needsUpdate = true;
    },
  };
}
