// Spent casings. A reload empties the revolver's cylinder, or breaks the shotgun
// open, and the spent cases tumble to the ground at the hero's feet (a shotgun
// throws them back over the shoulder), lie there a moment and fade. Only the shots
// actually fired drop a case. Looks only: nothing here touches the reload's timing
// or the ammo count.

const CASINGS = Object.freeze({
  // Dumped from the cylinder: they fall from under the gun, with little throw.
  revolver: Object.freeze({ effect: 'revolver-casing', reach: [-6, 6], lift: [3, 9], flight: [300, 420] }),
  // Kicked out of the opened breech: thrown back over the shoulder.
  shotgun: Object.freeze({ effect: 'shotgun-shell', reach: [16, 32], lift: [14, 24], flight: [380, 480] }),
});
const MAX_CASINGS = 6;

const between = ([low, high], random) => low + (high - low) * random();

// Where the hero stands: their feet, from the drawn character's baseline.
function groundY(scene, player) {
  const manifest = scene.heroArtManifest;
  const height = player.displayHeight || manifest?.frameHeight || 78;
  if (!manifest?.baseline || !manifest.frameHeight) return player.y + height * .4;
  return player.y + (manifest.baseline / manifest.frameHeight - (player.originY ?? .5)) * height - 2;
}

export function casingEffect(weaponId) {
  return Object.hasOwn(CASINGS, weaponId) ? CASINGS[weaponId].effect : null;
}

export function ejectCasings(scene, weaponId, spent, random = Math.random) {
  const kind = Object.hasOwn(CASINGS, weaponId) ? CASINGS[weaponId] : null;
  const fx = scene?.weaponFx;
  const player = scene?.player;
  const count = Math.min(MAX_CASINGS, Math.floor(spent) || 0);
  if (!kind || count <= 0 || !fx?.has(kind.effect) || !player?.active) return 0;
  const weapon = scene.weaponSkin?.weapon;
  const from = weapon?.active && weapon.visible !== false ? weapon : player;
  const ground = groundY(scene, player);
  // Behind the hero: the side away from where they face.
  const back = (scene.facing?.x ?? 1) < 0 ? 1 : -1;
  const depth = (Number.isFinite(player.depth) ? player.depth : 25) - 1;
  let thrown = 0;
  for (let i = 0; i < count; i++) {
    const sprite = fx.toss(kind.effect, from.x, from.y, {
      dx: back * between(kind.reach, random),
      dy: ground - from.y + between([-4, 6], random),
      lift: between(kind.lift, random),
      flight: between(kind.flight, random),
      rest: 500 + 300 * random(),
      restFrame: random() < .5 ? 0 : 3,
      depth,
    });
    if (sprite) thrown++;
  }
  return thrown;
}
