// Bewegliche Brettelemente. Jedes Element wird in jedem Bild aus seinen
// Endpunkten a (Einstieg) und b (Ausstieg) berechnet und kann darum wandern.
import * as THREE from 'three';
import { cellToGrid } from './logic.js';

export const STEP = 0.3;
const UP = new THREE.Vector3(0, 1, 0);
const BACK = new THREE.Vector3(0, 0, -1);
const TAU = Math.PI * 2;

export const ease = (k) => k * k * (3 - 2 * k);
const { lerp, clamp } = THREE.MathUtils;

export function cellPosition(cell, out = new THREE.Vector3()) {
  const { row, col } = cellToGrid(cell);
  return out.set(col - 4.5, row * STEP, 4.5 - row);
}

function toon(color, extra) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.55, ...extra });
}

function mesh(geometry, material, parent, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(x, y, z);
  m.castShadow = true;
  parent.add(m);
  return m;
}

function arcPoint(a, b, t, height, out) {
  out.lerpVectors(a, b, t);
  out.y += height * 4 * t * (1 - t);
  return out;
}

/** Hüpfer einer Figur von ihrem jetzigen Ort zum Ziel. */
export function hop(animate, pawn, target, ms = 260, height = 0.5) {
  const start = pawn.position.clone();
  const end = target.clone();
  return animate(ms, (k) => arcPoint(start, end, k, height, pawn.position));
}

/** Schlauch oder Rinne, deren Mittellinie sich jedes Bild ändern darf. */
class FlexTube {
  constructor(segments, sides, material, arcStart = 0, arcLength = TAU) {
    Object.assign(this, { segments, sides, arcStart, arcLength });
    const count = (segments + 1) * (sides + 1);
    const index = [];
    for (let i = 0; i < segments; i++) {
      for (let j = 0; j < sides; j++) {
        const a = i * (sides + 1) + j;
        const c = a + sides + 1;
        index.push(a, c, a + 1, a + 1, c, c + 1);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setIndex(index);
    this.pos = new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.nor = new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', this.pos);
    geometry.setAttribute('normal', this.nor);
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
    this.points = Array.from({ length: segments + 1 }, () => new THREE.Vector3());
    this.t = new THREE.Vector3();
    this.s = new THREE.Vector3();
    this.n = new THREE.Vector3();
  }

  update(curve, radius, up = UP) {
    const { points, segments, sides, t, s, n, pos, nor } = this;
    for (let i = 0; i <= segments; i++) curve(i / segments, points[i]);
    let v = 0;
    for (let i = 0; i <= segments; i++) {
      const p = points[i];
      t.subVectors(points[Math.min(i + 1, segments)], points[Math.max(i - 1, 0)]).normalize();
      s.crossVectors(t, up).normalize();
      n.crossVectors(s, t);
      const r = radius(i / segments);
      for (let j = 0; j <= sides; j++, v++) {
        const angle = this.arcStart + (this.arcLength * j) / sides;
        const c = Math.cos(angle);
        const q = Math.sin(angle);
        const x = s.x * c + n.x * q;
        const y = s.y * c + n.y * q;
        const z = s.z * c + n.z * q;
        nor.setXYZ(v, x, y, z);
        pos.setXYZ(v, p.x + x * r, p.y + y * r, p.z + z * r);
      }
    }
    pos.needsUpdate = true;
    nor.needsUpdate = true;
  }
}

/** Wandernde Punktspur, zeigt das Ziel von Rakete und Blume. */
class DottedArc {
  constructor(color, parent) {
    this.count = 16;
    this.mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.045, 8, 6), new THREE.MeshBasicMaterial({ color }), this.count);
    this.mesh.frustumCulled = false;
    this.ring = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.035, 8, 32), new THREE.MeshBasicMaterial({ color }));
    this.ring.rotation.x = Math.PI / 2;
    parent.add(this.mesh, this.ring);
    this.m = new THREE.Matrix4();
    this.p = new THREE.Vector3();
  }

  update(a, b, height, time) {
    for (let i = 0; i < this.count; i++) {
      const t = ((i + time * 1.2) % this.count) / this.count;
      arcPoint(a, b, t, height, this.p);
      this.m.makeScale(1, 1, 1).setPosition(this.p.x, this.p.y + 0.1, this.p.z);
      this.mesh.setMatrixAt(i, this.m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.ring.position.set(b.x, b.y + 0.05, b.z);
    this.ring.scale.setScalar(1 + 0.08 * Math.sin(time * 3));
  }
}

class Piece {
  constructor(def) {
    this.id = def.id;
    this.group = new THREE.Group();
    this.a = cellPosition(def.from);
    this.b = cellPosition(def.to);
    this.phase = def.id * 1.7;
  }

  /** Hebt ab, fliegt an den neuen Platz und setzt sich dort nieder. */
  relocate(def, animate) {
    const [a0, b0] = [this.a.clone(), this.b.clone()];
    const [a1, b1] = [cellPosition(def.from), cellPosition(def.to)];
    return animate(1500, (k) => {
      arcPoint(a0, a1, ease(k), 1.6, this.a);
      arcPoint(b0, b1, ease(k), 1.6, this.b);
    });
  }

  dispose() {
    this.group.traverse((o) => {
      o.geometry?.dispose();
      o.material?.dispose();
    });
    this.group.removeFromParent();
  }
}

class Ladder extends Piece {
  constructor(def) {
    super(def);
    const wood = toon(0xd98e32);
    const rail = new THREE.CylinderGeometry(0.055, 0.055, 1, 10);
    this.rails = [mesh(rail, wood, this.group), mesh(rail, wood, this.group)];
    this.rungs = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.04, 0.04, 0.4, 8), toon(0xffd27a), 24);
    this.rungs.castShadow = true;
    this.rungs.frustumCulled = false;
    this.group.add(this.rungs);
    this.sway = 1;
    this.active = -1;
    this.tmp = Array.from({ length: 6 }, () => new THREE.Vector3());
    this.q = new THREE.Quaternion();
    this.m = new THREE.Matrix4();
  }

  at(t, out) {
    out.lerpVectors(this.a, this.b, lerp(-0.03, 1.03, t));
    out.y += 0.3;
    return out;
  }

  update(time, motion) {
    const [p, q, dir, side, c, scale] = this.tmp;
    this.at(0, p);
    this.at(1, q);
    dir.subVectors(q, p);
    const length = dir.length();
    dir.divideScalar(length);
    side.crossVectors(dir, UP).normalize();
    // Leiter wippt um ihre Längsachse
    side.applyAxisAngle(dir, Math.sin(time * 1.6 + this.phase) * 0.16 * motion * this.sway);
    this.q.setFromUnitVectors(UP, dir);
    this.rails.forEach((rail, i) => {
      rail.position.lerpVectors(p, q, 0.5).addScaledVector(side, i ? 0.2 : -0.2);
      rail.quaternion.copy(this.q);
      rail.scale.y = length;
    });
    const count = clamp(Math.round(length / 0.3), 2, 24);
    this.rungs.count = count;
    this.q.setFromUnitVectors(UP, side);
    for (let i = 0; i < count; i++) {
      const t = (i + 0.5) / count;
      c.lerpVectors(p, q, t);
      // eine Welle läuft die Sprossen hinauf und zeigt die Richtung
      const wave = Math.max(0, Math.cos((t - ((time * 0.45 + this.phase) % 1.6)) * 9));
      const thick = 1 + 0.7 * wave ** 6;
      this.m.compose(c, this.q, scale.set(thick, 1, thick));
      this.rungs.setMatrixAt(i, this.m);
    }
    this.rungs.instanceMatrix.needsUpdate = true;
  }

  async ride(pawn, end, { animate, sound }) {
    this.sway = 0.2;
    const steps = Math.max(3, Math.round(this.a.distanceTo(this.b) / 0.45));
    const p = new THREE.Vector3();
    for (let i = 1; i < steps; i++) {
      this.at(i / steps, p).y += 0.05;
      sound.climb(i);
      await hop(animate, pawn, p, 170, 0.18);
    }
    await hop(animate, pawn, end, 300, 0.4);
    this.sway = 1;
  }
}

const SNAKE_COLORS = [0x4caf3f, 0x1fa38a, 0x8bbf2c, 0x7a55c7];

class Snake extends Piece {
  constructor(def) {
    super(def);
    const color = SNAKE_COLORS[def.id % SNAKE_COLORS.length];
    this.tube = new FlexTube(56, 10, toon(color));
    this.group.add(this.tube.mesh);
    this.head = new THREE.Group();
    this.group.add(this.head);
    const skull = mesh(new THREE.SphereGeometry(0.24, 20, 14), toon(color), this.head);
    skull.scale.set(1, 0.75, 1.25);
    for (const x of [-0.11, 0.11]) {
      mesh(new THREE.SphereGeometry(0.085, 12, 10), toon(0xffffff), this.head, x, 0.15, 0.1);
      mesh(new THREE.SphereGeometry(0.042, 10, 8), toon(0x14202b), this.head, x, 0.18, 0.17);
    }
    this.tongue = mesh(new THREE.BoxGeometry(0.05, 0.015, 0.3), toon(0xe5243b), this.head, 0, -0.03, 0.4);
    this.bulge = -1;
    this.gape = 1;
    this.now = 0;
    this.motion = 1;
    this.side = new THREE.Vector3();
    this.p = new THREE.Vector3();
    this.q = new THREE.Vector3();
  }

  at(t, out) {
    const { a, b, side } = this;
    side.set(-(b.z - a.z), 0, b.x - a.x);
    const length = side.length() || 1;
    const waves = Math.max(1, Math.round(length / 1.7));
    const swing = Math.sin(t * waves * TAU - this.now * 2.4 + this.phase);
    const envelope = Math.min(1, t * 5, (1 - t) * 5) * 0.26 * (0.55 + 0.45 * this.motion) + 0.05 * this.motion;
    out.lerpVectors(a, b, t).addScaledVector(side, (swing * envelope) / length);
    const neck = Math.max(0, 1 - t / 0.16);
    out.y += 0.31 + neck * neck * (0.4 + 0.07 * Math.sin(this.now * 1.7 + this.phase) * this.motion);
    return out;
  }

  update(time, motion) {
    this.now = time;
    this.motion = motion;
    this.tube.update((t, o) => this.at(t, o), (t) => {
      const body = 0.15 * Math.min(1, (1 - t) * 3.2 + 0.08);
      const d = (t - this.bulge) / 0.07;
      return body + (this.bulge < 0 ? 0 : 0.17 * Math.exp(-d * d));
    });
    this.at(0, this.p);
    this.at(0.06, this.q);
    this.head.position.copy(this.p);
    // Blick weg vom Körper, nur leicht geneigt
    this.q.set(2 * this.p.x - this.q.x, this.p.y - 0.02, 2 * this.p.z - this.q.z);
    this.head.lookAt(this.q);
    this.head.scale.setScalar(this.gape);
    this.tongue.scale.z = Math.max(0.05, Math.sin(time * 5 + this.phase));
  }

  async ride(pawn, end, { animate, sound }) {
    const head = this.at(0, new THREE.Vector3());
    await animate(220, (k) => { this.gape = 1 + 0.6 * k; });
    sound.gulp();
    const start = pawn.position.clone();
    await animate(320, (k) => {
      arcPoint(start, head, k, 0.6, pawn.position);
      pawn.scale.setScalar(Math.max(0.01, 1 - k));
    });
    pawn.visible = false;
    sound.slide();
    await animate(500 + this.a.distanceTo(this.b) * 260, (k) => {
      this.gape = 1.6 - 0.6 * Math.min(1, k * 4);
      this.bulge = ease(k);
      this.at(this.bulge, pawn.position);
    });
    this.bulge = -1;
    this.gape = 1;
    pawn.visible = true;
    const tail = pawn.position.clone();
    await animate(380, (k) => {
      arcPoint(tail, end, k, 0.6, pawn.position);
      pawn.scale.setScalar(Math.max(0.01, k));
    });
    pawn.scale.setScalar(1);
  }
}

class Slide extends Piece {
  constructor(def) {
    super(def);
    this.tube = new FlexTube(36, 12, toon(0xf04a3a, { side: THREE.DoubleSide, roughness: 0.4 }), Math.PI, Math.PI);
    this.tube.mesh.castShadow = false; // sonst verdunkelt die Rinne sich selbst
    this.group.add(this.tube.mesh);
    const cone = new THREE.ConeGeometry(0.1, 0.22, 3);
    cone.rotateX(Math.PI / 2);
    this.arrows = Array.from({ length: 4 }, () => mesh(cone, toon(0xfff0c2), this.group));
    this.side = new THREE.Vector3();
    this.p = new THREE.Vector3();
    this.q = new THREE.Vector3();
    this.now = 0;
    this.motion = 1;
  }

  at(t, out) {
    const { a, b, side } = this;
    side.set(-(b.z - a.z), 0, b.x - a.x).normalize();
    const sway = Math.sin(t * TAU + Math.sin(this.now * 0.9 + this.phase) * 0.7 * this.motion);
    out.lerpVectors(a, b, t).addScaledVector(side, sway * Math.sin(t * Math.PI) * 0.34);
    out.y += lerp(0.62, 0.44, t) + 0.16 * Math.sin(t * Math.PI); // über die Brettstufen heben
    return out;
  }

  update(time, motion) {
    this.now = time;
    this.motion = motion;
    this.tube.update((t, o) => this.at(t, o), () => 0.3);
    this.arrows.forEach((arrow, i) => {
      const t = (i / this.arrows.length + time * 0.22) % 1;
      this.at(t, this.p);
      this.at(Math.min(1.02, t + 0.04), this.q);
      arrow.position.copy(this.p);
      arrow.position.y -= 0.2;
      this.q.y -= 0.2;
      arrow.lookAt(this.q);
      arrow.scale.setScalar(Math.sin(t * Math.PI) ** 0.5 + 0.01);
    });
  }

  async ride(pawn, end, { animate, sound }) {
    const top = this.at(0, new THREE.Vector3());
    top.y -= 0.22;
    await hop(animate, pawn, top, 280, 0.4);
    sound.slide();
    await animate(500 + this.a.distanceTo(this.b) * 220, (k) => {
      const t = k * k * 0.6 + k * 0.4;
      this.at(t, pawn.position).y -= 0.22;
      pawn.rotation.y = t * TAU * 2;
    });
    pawn.rotation.y = 0;
    await hop(animate, pawn, end, 260, 0.35);
  }
}

class Rocket extends Piece {
  constructor(def) {
    super(def);
    this.arc = new DottedArc(0xffb703, this.group);
    this.ship = new THREE.Group();
    this.group.add(this.ship);
    const profile = [[0.1, 0], [0.19, 0.12], [0.23, 0.4], [0.19, 0.72], [0.1, 0.95], [0, 1.06]].map(([x, y]) => new THREE.Vector2(x, y));
    mesh(new THREE.LatheGeometry(profile, 24), toon(0xf7f7f2, { side: THREE.DoubleSide }), this.ship);
    const nose = profile.slice(3).map((v) => new THREE.Vector2(v.x * 1.04, v.y + 0.01));
    mesh(new THREE.LatheGeometry(nose, 24), toon(0xe23a2e, { side: THREE.DoubleSide }), this.ship);
    const fin = new THREE.BoxGeometry(0.05, 0.3, 0.2);
    for (let i = 0; i < 3; i++) {
      const angle = (i / 3) * TAU + Math.PI;
      const m = mesh(fin, toon(0xe23a2e), this.ship, Math.sin(angle) * 0.24, 0.12, Math.cos(angle) * 0.24);
      m.rotation.y = angle;
    }
    this.window = mesh(new THREE.SphereGeometry(0.1, 16, 12), toon(0x5cc8f2, { roughness: 0.15 }), this.ship, 0, 0.5, 0.17);
    this.flame = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.5, 12), new THREE.MeshBasicMaterial({ color: 0xff9f1c }));
    this.flame.rotation.x = Math.PI;
    this.ship.add(this.flame);
    this.flight = -1;
    this.pose = new THREE.Vector3();
    this.next = new THREE.Vector3();
  }

  get height() {
    return 1.4 + this.a.distanceTo(this.b) * 0.18;
  }

  update(time, motion) {
    this.arc.update(this.a, this.b, this.height, time * motion);
    const flying = this.flight >= 0;
    if (flying) {
      arcPoint(this.a, this.b, this.flight, this.height, this.pose);
      arcPoint(this.a, this.b, this.flight + 0.02, this.height, this.next).sub(this.pose).normalize();
      // Start und Landung senkrecht, dazwischen in Flugrichtung
      this.next.lerp(UP, Math.abs(2 * this.flight - 1) ** 3).normalize();
      this.ship.quaternion.setFromUnitVectors(UP, this.next);
      this.ship.position.copy(this.pose);
      this.ship.position.y += 0.15;
    } else {
      this.ship.position.copy(this.a);
      this.ship.position.y += 0.2 + 0.07 * Math.sin(time * 2.2 + this.phase) * motion;
      this.ship.rotation.set(0, Math.sin(time * 0.8) * 0.5 * motion, Math.sin(time * 1.3) * 0.06 * motion);
    }
    const f = (flying ? 1.5 : 0.35) * (1 + 0.25 * Math.sin(time * 40) * motion);
    this.flame.scale.set(1, f, 1);
    this.flame.position.y = 0.05 - 0.25 * f;
  }

  async ride(pawn, end, { animate, sound, puff, color }) {
    const door = this.a.clone();
    door.y += 0.6;
    const start = pawn.position.clone();
    await animate(320, (k) => {
      arcPoint(start, door, k, 0.5, pawn.position);
      pawn.scale.setScalar(Math.max(0.01, 1 - k));
    });
    pawn.visible = false;
    this.window.material.color.set(color);
    sound.rocket();
    let last = 0;
    await animate(2100, (k) => {
      this.flight = ease(k);
      pawn.position.copy(this.ship.position);
      if (k - last > 0.025) {
        last = k;
        puff(this.ship.position);
      }
    });
    pawn.visible = true;
    await animate(320, (k) => {
      arcPoint(this.b, end, k, 0.7, pawn.position);
      pawn.scale.setScalar(Math.max(0.01, k));
    });
    pawn.scale.setScalar(1);
    this.window.material.color.set(0x5cc8f2);
    await animate(900, (k) => { this.flight = 1 - ease(k); });
    this.flight = -1;
  }
}

class Flower extends Piece {
  constructor(def) {
    super(def);
    this.arc = new DottedArc(0xe85d9e, this.group);
    this.stem = new FlexTube(28, 8, toon(0x3f8f3a));
    this.group.add(this.stem.mesh);
    this.bloom = new THREE.Group();
    this.group.add(this.bloom);
    const disc = mesh(new THREE.CylinderGeometry(0.2, 0.17, 0.1, 24), toon(0x7a4a1e), this.bloom);
    disc.receiveShadow = true;
    const petal = new THREE.SphereGeometry(0.15, 12, 8);
    const yellow = toon(0xffc91f);
    for (let i = 0; i < 11; i++) {
      const angle = (i / 11) * TAU;
      const p = mesh(petal, yellow, this.bloom, Math.cos(angle) * 0.29, 0, Math.sin(angle) * 0.29);
      p.scale.set(1.15, 0.25, 0.55);
      p.rotation.y = -angle;
    }
    const leaf = new THREE.SphereGeometry(0.2, 12, 8);
    this.leaves = [-1, 1].map((s) => {
      const l = mesh(leaf, toon(0x57ab4a), this.group);
      l.scale.set(1, 0.14, 0.45);
      l.userData.side = s;
      return l;
    });
    this.root = new THREE.Vector3();
    this.tip = new THREE.Vector3();
    this.grow = 0; // 0 Ruhe, 1 Kopf am Ziel
    this.dip = 0; // 1 Kopf neigt sich zum Aufsteigen
    this.p = new THREE.Vector3();
  }

  update(time, motion) {
    this.arc.update(this.a, this.b, 0.9, time * motion);
    this.root.copy(this.a);
    this.root.x -= 0.3;
    this.root.z -= 0.3;
    const idleX = this.root.x + Math.sin(time * 1.3 + this.phase) * 0.13 * motion;
    const idleZ = this.root.z + Math.cos(time * 1.1 + this.phase) * 0.08 * motion;
    this.tip.set(
      lerp(idleX, this.a.x, this.dip),
      this.a.y + lerp(1.15, 0.35, this.dip),
      lerp(idleZ, this.a.z, this.dip),
    );
    if (this.grow > 0) {
      this.p.copy(this.b).y += 0.45;
      arcPoint(this.tip, this.p, this.grow, 1.3, this.tip);
    }
    const { root, tip } = this;
    const height = Math.max(0.6, tip.y - root.y);
    this.stem.update((t, o) => {
      const u = 1 - t;
      const cy = root.y + height * 1.1;
      o.x = u * u * root.x + 2 * u * t * root.x + t * t * tip.x;
      o.z = u * u * root.z + 2 * u * t * root.z + t * t * tip.z;
      o.y = u * u * root.y + 2 * u * t * cy + t * t * tip.y;
      return o;
    }, () => 0.05, BACK);
    this.bloom.position.copy(tip);
    const flat = Math.max(this.dip, this.grow);
    this.bloom.rotation.set(lerp(0.75, 0, flat), 0, Math.sin(time * 1.3 + this.phase) * 0.12 * motion * (1 - flat));
    for (const l of this.leaves) {
      const s = l.userData.side;
      l.position.set(root.x + s * 0.18, root.y + 0.3, root.z + 0.03);
      l.rotation.z = s * (0.45 + 0.15 * Math.sin(time * 1.6 + this.phase) * motion);
    }
  }

  async ride(pawn, end, { animate, sound }) {
    await animate(350, (k) => { this.dip = ease(k); });
    const seat = this.a.clone();
    seat.y += 0.42;
    await hop(animate, pawn, seat, 260, 0.45);
    sound.grow();
    await animate(900 + this.a.distanceTo(this.b) * 260, (k) => {
      this.grow = Math.max(0.0001, ease(k));
      pawn.position.copy(this.bloom.position).y += 0.06;
    });
    await hop(animate, pawn, end, 300, 0.45);
    await animate(800, (k) => {
      this.grow = 1 - ease(k);
      this.dip = 1 - ease(k);
    });
    this.grow = 0;
    this.dip = 0;
  }
}

const CLASSES = { ladder: Ladder, snake: Snake, slide: Slide, rocket: Rocket, flower: Flower };
export const createPiece = (def) => new CLASSES[def.type](def);
