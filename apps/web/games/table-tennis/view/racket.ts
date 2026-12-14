import * as THREE from 'three';

export function createRacket(rubberColor: number, scale = 1): THREE.Group {
  const root = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: 0xc8a46e, roughness: 0.5, metalness: 0.02 });
  const rubber = new THREE.MeshPhysicalMaterial({ color: rubberColor, roughness: 0.62, metalness: 0, sheen: 0.4, sheenRoughness: 0.6 });
  const backRubber = new THREE.MeshPhysicalMaterial({ color: 0x0d0f12, roughness: 0.6, metalness: 0, sheen: 0.3 });
  const grip = new THREE.MeshStandardMaterial({ color: 0xb48a58, roughness: 0.55 });
  // Flared wooden handle.
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.014 * scale, 0.019 * scale, 0.1 * scale, 14), grip);
  handle.position.y = 0.02 * scale;
  const back = new THREE.Mesh(new THREE.CylinderGeometry(0.077 * scale, 0.077 * scale, 0.002 * scale, 32), backRubber);
  back.rotation.x = Math.PI / 2;
  back.position.set(0, 0.118 * scale, -0.0055 * scale);
  root.add(back);
  const blade = new THREE.Mesh(new THREE.CylinderGeometry(0.078 * scale, 0.08 * scale, 0.009 * scale, 32), rubber);
  blade.rotation.x = Math.PI / 2;
  blade.position.set(0, 0.118 * scale, 0);
  const edge = new THREE.Mesh(new THREE.TorusGeometry(0.076 * scale, 0.0045 * scale, 6, 32), wood);
  edge.position.copy(blade.position);
  root.add(handle, blade, edge);
  blade.castShadow = true;
  return root;
}

/**
 * First-person arm segment, built along +Y from y = 0 to y = 1 so the view can place it between
 * two joints (shoulder → elbow, elbow → wrist) wherever the stroke puts the hand.
 */
export function createArmSegment(kind: 'forearm' | 'upper'): THREE.Group {
  const root = new THREE.Group();
  const skin = new THREE.MeshStandardMaterial({ color: 0xd8a57c, roughness: 0.58 });
  const sleeve = new THREE.MeshStandardMaterial({ color: 0x2a3344, roughness: 0.72 });
  const r = kind === 'upper' ? 1.22 : 1;
  const profile = (kind === 'upper'
    ? [[0, -0.05], [0.05, -0.04], [0.052, 0.2], [0.046, 0.6], [0.04, 0.95], [0, 1.04]]
    : [[0, -0.04], [0.038, -0.03], [0.043, 0.15], [0.04, 0.45], [0.031, 0.85], [0.027, 0.98], [0, 1.02]]
  ).map(([rad, y]) => new THREE.Vector2(rad * (kind === 'upper' ? r : 1), y));
  root.add(new THREE.Mesh(new THREE.LatheGeometry(profile, 16), skin));
  if (kind === 'upper') {
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.07, 0.5, 16, 1, true), sleeve);
    cuff.position.y = 0.05;
    root.add(cuff);
  }
  return root;
}

/** First-person hand and racket, matching a natural holding pose. */
export function createPlayerRacket(): THREE.Group {
  const root = new THREE.Group();
  const skin = new THREE.MeshStandardMaterial({ color: 0xd8a57c, roughness: 0.58 });

  // Shakehand grip: palm behind the handle, four fingers wrapped around it, thumb resting on
  // the rubber, index finger along the back — reads as a real hand holding the bat.
  const hand = new THREE.Group();
  const palm = new THREE.Mesh(new THREE.CapsuleGeometry(0.03, 0.045, 4, 12), skin);
  palm.scale.set(1.25, 1, 0.75);
  palm.position.set(0.012, 0.0, 0.022);
  hand.add(palm);
  for (let i = 0; i < 4; i += 1) {
    const finger = new THREE.Mesh(new THREE.CapsuleGeometry(0.0105, 0.04, 3, 8), skin);
    finger.rotation.z = Math.PI / 2;
    finger.rotation.y = 0.5;
    finger.position.set(-0.006, -0.022 + i * 0.016, -0.012);
    finger.scale.setScalar(1 - i * 0.06);
    hand.add(finger);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.0105, 8, 6), skin);
    tip.position.set(-0.027, -0.022 + i * 0.016, 0.004);
    hand.add(tip);
  }
  const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.0105, 0.03, 3, 8), skin);
  thumb.position.set(0.01, 0.045, -0.01);
  thumb.rotation.z = -0.7;
  hand.add(thumb);
  hand.position.set(0.0, -0.005, 0.0);
  hand.traverse((o) => ((o as THREE.Mesh).castShadow = false));

  // Red forehand rubber faces the player, as on a real competition bat.
  const racket = createRacket(0xa8182a, 0.92);
  racket.position.set(0, 0.03, -0.01);
  racket.rotation.x = -0.12;
  racket.rotation.z = -0.08;
  root.add(hand, racket);
  return root;
}
