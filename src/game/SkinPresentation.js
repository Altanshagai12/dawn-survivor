import { weaponGrip, weaponHandPosition, weaponMuzzleUV } from './WeaponHandAnchors.js?build=20261207n';

export const WEAPON_SKIN_ALPHA = .96;
// How far the gun kicks back along the aim, and how much its muzzle lifts, at the
// moment of a shot (heroes drawn without a weapon recoil through the gun, not the body).
const KICK_PX = 4.5;
const KICK_LIFT = .16;
// Redrawn heroes only. The plain guns fill more of their canvas than the skin guns,
// so they are drawn a little smaller to match them. Seen from the game's camera
// (about 35° from above), a gun aimed up or down the screen points into or out of
// the ground plane and looks shorter, so its length shrinks with the aim.
const BASE_WEAPON_SCALE = .85;
const FORESHORTEN = .3;

// The gun held in the hand: a premium skin's weapon, or for heroes drawn without
// a weapon (scene.heroArtManifest) the plain gun when no skin is equipped.
export function applyWeaponSkin(scene) {
  const key = scene?.state?.skin ? scene.skinWeaponKey : scene?.baseWeaponKey;
  if (!scene?.player || !key) return null;
  const gripId = scene.state.skin?.id || 'base';
  const grip = weaponGrip(gripId, scene.state.weapon?.id);
  const weapon = scene.add.image(scene.player.x, scene.player.y, key)
    .setOrigin(grip.x, grip.y).setDepth(32).setAlpha(WEAPON_SKIN_ALPHA);
  const presentation = { scene, weapon, grip, gripId, hands: scene.heroArtManifest?.hands || null, visibility: 1 };
  syncWeaponSkin(presentation, scene.player);
  return presentation;
}

export function restorePlayerTint(scene) {
  if (scene?.player?.active) scene.player.clearTint();
}

export function setWeaponSkinVisibility(presentation, multiplier = 1) {
  if (!presentation) return;
  presentation.visibility = Math.max(0, Math.min(1, multiplier));
  presentation.weapon.setAlpha(WEAPON_SKIN_ALPHA * presentation.visibility);
}

function heldWeaponPose(presentation, player, aimAngle) {
  const scene = presentation.scene;
  const facing = scene.facing || { x: 0, y: 1 };
  const hand = weaponHandPosition(scene.state?.hero?.id, player, presentation.hands);
  const mode = hand.mode || 'grip';
  // Resting in the right hand (victory pose): the gun hangs straight down.
  let angle = mode === 'right' ? Math.PI / 2 : Number.isFinite(aimAngle) ? aimAngle : Math.atan2(facing.y, facing.x);
  const height = player.displayHeight || (player.height || 181) * Math.abs(player.scaleY ?? 1);
  const width = presentation.weapon.width || 768;
  const depth = Number.isFinite(player.depth) ? player.depth : 25;
  const flipY = Math.cos(angle) < 0;
  const grip = presentation.grip || weaponGrip(scene.state?.skin?.id, scene.state?.weapon?.id);
  let { x, y } = hand;
  const kick = presentation.hands && mode === 'grip' ? scene.shotRecoil?.strength || 0 : 0;
  if (kick) {
    x -= Math.cos(angle) * KICK_PX * kick;
    y -= Math.sin(angle) * KICK_PX * kick;
    angle += (flipY ? 1 : -1) * KICK_LIFT * kick;
  }
  const size = height * .73 / width * (presentation.hands && presentation.gripId === 'base' ? BASE_WEAPON_SCALE : 1);
  const reach = presentation.hands && mode === 'grip' ? 1 - FORESHORTEN * Math.sin(angle) ** 2 : 1;
  return { x, y, angle, flipY, grip, mode, scaleX: size * reach, scaleY: size,
    depth: depth + (Math.sin(angle) < -.2 ? -1 : 1) };
}

export function syncWeaponSkin(presentation, player, _deltaSeconds = 0, aimAngle) {
  if (!presentation || !player?.active) return;
  const pose = heldWeaponPose(presentation, player, aimAngle);
  presentation.weapon.setPosition(pose.x, pose.y)
    // Mirror the origin with the pixels so facing left cannot move the grip.
    .setOrigin(pose.grip.x, pose.flipY ? 1 - pose.grip.y : pose.grip.y)
    .setDepth(pose.depth).setFlipY(pose.flipY)
    .setRotation(pose.angle).setScale(pose.scaleX, pose.scaleY);
  presentation.weapon.setVisible?.(pose.mode !== 'hidden');
}

// The death fall lets go of the gun: it drops from the hand to the ground at the
// hero's feet, turns flat and settles with a small bounce. It stays there until a
// revive (which kills these tweens; the next sync puts it back in the hand).
export function dropHeldWeapon(presentation, player, manifest) {
  const weapon = presentation?.weapon;
  const tweens = presentation?.scene?.tweens;
  if (!weapon?.active || !tweens || !player?.active || !manifest) return false;
  const height = player.displayHeight || manifest.frameHeight;
  const ground = player.y + (manifest.baseline / manifest.frameHeight - (player.originY ?? .5)) * height - 2;
  const dir = weapon.flipY ? -1 : 1;
  const flat = (weapon.flipY ? Math.PI : 0) + dir * .1;
  const turn = Math.atan2(Math.sin(flat - weapon.rotation), Math.cos(flat - weapon.rotation));
  weapon.setVisible(true).setDepth((Number.isFinite(player.depth) ? player.depth : 25) + 1);
  tweens.add({ targets: weapon, y: ground, duration: 420, ease: 'Bounce.Out' });
  tweens.add({ targets: weapon, x: weapon.x + dir * 8, rotation: weapon.rotation + turn,
    scaleY: weapon.scaleY * .75, duration: 300, ease: 'Quad.Out' });
  return true;
}

export function heldWeaponMuzzle(scene, aimAngle) {
  const presentation = scene?.weaponSkin;
  if (!scene?.player?.active || !presentation?.weapon?.active) return null;
  if (!scene.state?.skin && !presentation.hands) return null;
  // Recompute from the current body frame, size, recoil and shot aim. Do not
  // read yesterday's rendered weapon transform at the physics/VFX boundary.
  const pose = heldWeaponPose(presentation, scene.player, aimAngle);
  const muzzle = weaponMuzzleUV(presentation.gripId || scene.state.skin?.id, scene.state.weapon?.id);
  const x = (muzzle.x - pose.grip.x) * (presentation.weapon.width || 768) * pose.scaleX;
  const y = (muzzle.y - pose.grip.y) * (presentation.weapon.height || 384) * pose.scaleY * (pose.flipY ? -1 : 1);
  return {
    x: pose.x + x * Math.cos(pose.angle) - y * Math.sin(pose.angle),
    y: pose.y + x * Math.sin(pose.angle) + y * Math.cos(pose.angle),
  };
}

// A shot is spawned from inside the hero's hands, a little behind the drawn gun's
// mouth (its hitbox origin is fixed); trails wait until it has flown past the mouth
// along its own path. Always true when no gun is drawn in the hand.
export function pastMuzzle(scene, bullet) {
  const muzzle = heldWeaponMuzzle(scene);
  if (!muzzle || !bullet) return true;
  const angle = bullet.trajectoryAngle ?? bullet.rotation ?? 0;
  return (bullet.x - muzzle.x) * Math.cos(angle) + (bullet.y - muzzle.y) * Math.sin(angle) > 0;
}

export function destroyWeaponSkin(presentation) {
  presentation?.weapon?.destroy();
}
