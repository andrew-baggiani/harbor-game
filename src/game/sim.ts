import { enterFocus, focusActive, showApp } from "@/game/focus";
import { playSfx, setBed, setBedFor, warmSounds } from "@/game/sound";
import { mondayNearby, mondayUse, pokeClock } from "@/game/mondayPlay";
import { tickFallout } from "@/game/fallout";
import { type Box, DESK, DOOR, ELEVATOR, ELEVATOR_F14, LAPTOP, MAYA, OFFICE_Y, PRINTER, USB, blocked, slide, walker } from "@/game/layout";
import { blip, caption, say, setEngine, setRing, setWalking, tickAudio, voiceBusy, sayNext } from "@/game/audio";
import { objectiveFor } from "@/game/story";
import { MONDAY_FINDS, MONDAY_TOYS } from "@/content/week/play";
import { keys, useHarbor, world, fleet } from "@/game/state";
import { afterHoursActive, afterHoursLocked, afterHoursNearby, afterHoursSpot, afterHoursUse } from "@/game/afterhours/store";

const traffic = [
  { x: -50, z: -9.3, dir: 1, speed: 7.5 },
  { x: 20, z: -9.3, dir: 1, speed: 9 },
  { x: 55, z: -13.4, dir: -1, speed: 8 },
  { x: -10, z: -13.4, dir: -1, speed: 6.5 },
];

export function trafficCars() {
  return traffic;
}

function nearestFleet(px: number, pz: number, reach = 4.2) {
  let best = -1;
  let bestD = reach;
  fleet.forEach((car, index) => {
    const d = Math.hypot(px - car.x, pz - car.z);
    if (d < bestD) {
      bestD = d;
      best = index;
    }
  });
  return best;
}

function len(x: number, z: number) {
  return Math.hypot(x, z);
}

function damp(current: number, target: number, lambda: number, dt: number) {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

export function insideTower(x: number, z: number) {
  return x > -10.7 && x < 10.7 && z < -0.95 && z > -17.6;
}

function dist(x: number, z: number, p: { x: number; z: number }) {
  return Math.hypot(x - p.x, z - p.z);
}

// Freeze the hero in place: stops footsteps and drops the run/walk animation to idle.
function standStill() {
  setEngine(0, false);
  setRing(false);
  setWalking(false, 0);
  if (!world.driving) {
    world.moving = false;
    world.speed = 0;
    world.vx = 0;
    world.vz = 0;
  }
}

/** How quickly walking speeds up and slows down (1/s): about 0.2 s to get going, 0.15 s to stop. */
const ACCEL = 11;
const DECEL = 15;

export function step(dt: number) {
  const store = useHarbor.getState();
  publishProbe();
  dt = Math.min(dt, 0.033);
  tickAudio(dt);
  stepReach(dt);
  stepTiming(dt);
  walker.x = world.px;
  walker.y = world.py;
  walker.z = world.pz;
  // What plays under Monday: muzak in the elevator, the room's own bed indoors, the water outside.
  const riding = world.ride === "board" || world.ride === "hold" || world.ride === "shut" || world.ride === "ride";
  if (store.boot) setBed(null, null);
  else {
    warmSounds();
    setBedFor(riding ? "elevator" : world.py > 10 ? "f14" : world.py < 2 && insideTower(world.px, world.pz) ? "lobby" : "harbor");
  }

  if (world.ride === "idle" && world.fadingIn) {
    world.fade = Math.max(0, world.fade - dt * 1.7);
    if (world.fade === 0) world.fadingIn = false;
  }
  stepLanes(dt);
  stepDoor(dt, store);
  stepRide(dt);
  if (world.ride === "hold" || world.ride === "shut" || world.ride === "ride") {
    standStill();
    if (world.cabGlide) {
      // Walking into the middle of the cab (see stepRide): legs move, nothing to steer.
      world.moving = true;
      world.speed = 1.4;
      setWalking(true, 1.4);
    }
    // Nothing to steer in the cab, but the floor buttons are right there.
    const want = world.wantInteract;
    world.wantInteract = false;
    if (want && world.interactCd <= 0 && !store.talk) {
      mondayUse("toy:cab-panel");
      world.interactCd = 0.28;
    }
    store.setPrompt(store.talk ? null : "E  ·  Floor buttons");
    world.use = store.talk ? "" : "cab-go";
    return;
  }

  // Zoomed into the desk screen: the player is sitting, the app has the keyboard.
  if (focusActive()) {
    standStill();
    world.use = "";
    store.setPrompt(null);
    return;
  }
  if (!store.paused && !store.boot && !world.ending) tickFallout(dt);

  if (world.ending) {
    world.endT += dt;
    world.use = "";
    standStill();
    return;
  }

  if (store.paused || store.boot) {
    standStill();
    return;
  }

  world.interactCd = Math.max(0, world.interactCd - dt);
  if (world.barkT > 0) {
    world.barkT -= dt;
    if (world.barkT <= 0) store.setBark(null);
  }

  world.minutes += dt * 0.35;
  store.setMinute(Math.floor(world.minutes));

  const locked = store.talk != null || world.entering >= 0 || afterHoursLocked();
  let mx = 0;
  let mz = 0;
  let pace = 0;

  if (!locked) {
    const forward = (keys.w ? 1 : 0) - (keys.s ? 1 : 0) + world.stickY;
    const strafe = (keys.d ? 1 : 0) - (keys.a ? 1 : 0) + world.stickX;
    const yaw = world.camYaw;
    const fx = Math.cos(yaw);
    const fz = Math.sin(yaw);
    const rx = -fz;
    const rz = fx;
    mx = fx * forward + rx * strafe;
    mz = fz * forward + rz * strafe;
    const mag = len(mx, mz);
    const input = mag > 1 ? 1 : mag;
    if (mag > 1) {
      mx /= mag;
      mz /= mag;
    }
    pace = (keys.run || world.touchRun ? 7.4 : 2.15) * (input > 0.04 ? input : 0);
  }

  if (keys.left) world.camYaw -= dt * 1.8;
  if (keys.right) world.camYaw += dt * 1.8;
  if (keys.up) world.camPitch -= dt * 1.7;
  if (keys.down) world.camPitch += dt * 1.7;
  if (keys.left || keys.right || keys.up || keys.down || world.lookX !== 0 || world.lookY !== 0) world.lookIdle = 0;
  else world.lookIdle += dt;
  world.camYaw += world.lookX;
  world.camPitch = Math.max(-1.05, Math.min(1.15, world.camPitch + world.lookY));
  world.lookX = 0;
  world.lookY = 0;

  if (world.driving) {
    const throttle = locked ? 0 : Math.min(1, (keys.w ? 1 : 0) + Math.max(0, world.stickY));
    const brake = locked ? 0 : Math.min(1, (keys.s ? 1 : 0) + Math.max(0, -world.stickY));
    const steer = locked ? 0 : (keys.a ? 1 : 0) - (keys.d ? 1 : 0) - world.stickX;
    world.brake = brake > 0.2 && world.carSpeed > 0.35;
    const drive = throttle * 16 - brake * (world.carSpeed > 0.15 ? 32 : -9);
    world.carSpeed += drive * dt;
    world.carSpeed *= Math.exp(-(throttle > 0.08 ? 0.7 : 1.8) * dt);
    world.carSpeed = Math.max(-5.5, Math.min(14, world.carSpeed));
    const sp = Math.abs(world.carSpeed);
    const turn = sp < 0.35 ? 0 : 0.55 + Math.min(0.7, sp / 10);
    world.carYaw += steer * turn * dt * Math.sign(world.carSpeed || 1);
    const axis = Math.cos(world.carYaw) >= 0 ? 0 : Math.PI;
    let off = world.carYaw - axis;
    while (off > Math.PI) off -= Math.PI * 2;
    while (off < -Math.PI) off += Math.PI * 2;
    const limit = sp < 2.4 ? 1.15 : 0.58;
    if (Math.abs(off) > limit) world.carYaw = dampAngle(world.carYaw, axis + Math.sign(off) * limit, 8, dt);
    world.wheelSteer = damp(world.wheelSteer, steer * 0.42, 10, dt);
    world.carRoll = damp(world.carRoll, -steer * Math.min(0.08, sp * 0.006), 6, dt);
    let nx = world.carX + Math.cos(world.carYaw) * world.carSpeed * dt;
    let nz = world.carZ + Math.sin(world.carYaw) * world.carSpeed * dt;
    const minZ = 7.5;
    const maxZ = 15.35;
    if (nz < minZ || nz > maxZ) {
      nz = Math.max(minZ, Math.min(maxZ, nz));
      const into = Math.abs(Math.sin(world.carYaw));
      world.carSpeed -= Math.sign(world.carSpeed || 1) * into * 10 * dt;
    }
    if (nx < -92 || nx > 92) {
      nx = Math.max(-92, Math.min(92, nx));
      world.carSpeed *= 0.2;
    }
    world.carX = nx;
    world.carZ = nz;
    world.px = world.carX;
    world.pz = world.carZ;
    world.py = 0;
    world.face = world.carYaw;
    world.moving = sp > 0.35;
    world.speed = 0;
    const looking = keys.left || keys.right || keys.up || keys.down || Math.abs(world.lookX) + Math.abs(world.lookY) > 0;
    if (sp > 0.8 && !looking) world.camYaw = damp(world.camYaw, world.carYaw, 3.4, dt);
    fleet[0].x = world.carX;
    fleet[0].z = world.carZ;
    fleet[0].yaw = world.carYaw;
  } else {
    // Ease the velocity toward what's asked: no instant starts and stops (the camera follows the body, so this is
    // most of what makes walking feel smooth rather than twitchy).
    const wantX = mx * pace;
    const wantZ = mz * pace;
    const speeding = wantX * wantX + wantZ * wantZ > world.vx * world.vx + world.vz * world.vz;
    const k = 1 - Math.exp(-(speeding ? ACCEL : DECEL) * dt);
    world.vx += (wantX - world.vx) * k;
    world.vz += (wantZ - world.vz) * k;
    if (pace === 0 && world.vx * world.vx + world.vz * world.vz < 0.0025) {
      world.vx = 0;
      world.vz = 0;
    }
    const next = slide(world.px, world.pz, world.py, world.vx * dt, world.vz * dt, 0.32, movingBlocks());
    const moved = Math.hypot(next.x - world.px, next.z - world.pz);
    world.moving = moved > 0.001;
    // What actually happened: pressing into a wall doesn't build up speed, and the legs match the ground covered.
    if (dt > 0) {
      world.vx = (next.x - world.px) / dt;
      world.vz = (next.z - world.pz) / dt;
    }
    const speed = world.moving && dt > 0 ? moved / dt : 0;
    world.speed = speed;
    world.px = next.x;
    world.pz = next.z;
    if (world.py > 40) {
      world.px = Math.max(-9.5, Math.min(9.5, world.px));
      world.pz = Math.max(-17.8, Math.min(-1.05, world.pz));
    }
    if (world.moving && speed > 0.05) {
      // Face where you're going (the eased velocity, not the raw input: letting go doesn't snap you round).
      const desired = Math.atan2(world.vz, world.vx);
      world.face = dampAngle(world.face, desired, 10, dt);
      // Follow camera: a moment after the player stops steering the camera themselves, it swings in
      // behind them as they walk, so turning with A/D (or the stick) carves a smooth arc with the camera
      // over their shoulder. Walking back toward the camera leaves it alone, or it would spin round.
      if (cameraFollows() && world.lookIdle > 0.9) {
        let off = world.face - world.camYaw;
        while (off > Math.PI) off -= Math.PI * 2;
        while (off < -Math.PI) off += Math.PI * 2;
        if (Math.abs(off) < 2.1) {
          world.camYaw = dampAngle(world.camYaw, world.face, 1.6 * Math.min(1, pace / 2.15), dt);
          world.camPitch += (0.12 - world.camPitch) * (1 - Math.exp(-1.2 * dt));
        }
      }
      world.walk += dt * 9;
      if (store.hint && Math.hypot(world.px, world.pz - 4) > 2) store.setHint(false);
    }
    setWalking(world.moving, world.speed);
  }

  setEngine(world.carSpeed, world.driving);
  setRing(store.beat === "phone" && !store.talk && world.py > 10);
  if (world.driving) setWalking(false, 0);

  for (const car of traffic) {
    const ahead = car.x + car.dir * 9;
    const playerOnLane = Math.abs(world.pz - car.z) < 2.2 && Math.abs(world.px - ahead) < 6;
    const cruise = playerOnLane ? 0 : car.speed;
    car.x += car.dir * cruise * dt;
    if (car.x > 78) car.x = -68;
    if (car.x < -68) car.x = 78;
  }

  updateGuy(dt, store.flags.door);

  if (!world.greeted && store.beat === "lobby" && world.py < 2 && insideTower(world.px, world.pz)) {
    world.greeted = true;
    world.barkT = 6;
    sayNext("reception");
    store.setBark({ who: "June Park · Reception", text: "You're on my list for fourteen. Straight back, gold doors." });
  }

  if (store.beat === "leave" && world.py < 5 && world.pz > 0.55 && Math.abs(world.px) < 8) {
    store.finish();
  }

  if (world.buzz > 0) world.buzz = Math.max(0, world.buzz - dt);
  if (world.pending && !store.talk && !store.paused && !store.boot) {
    if (voiceBusy()) world.quiet = 0;
    else world.quiet += dt;
    const wait = world.pending === "signin" ? 3 : 0.45;
    if (world.quiet >= wait) {
      const which = world.pending;
      world.pending = "";
      world.quiet = 0;
      if (which === "misdirect") {
        world.misdirectScreen = "compose";
        sayNext("misdirect");
        if (!enterFocus("desk", "misdirect")) store.openPanel("misdirect");
      } else if (which === "signin") {
        world.signinScreen = "alert";
        world.buzz = 1.2;
        blip(740);
        sayNext("signin");
        // v2: authenticator push with number matching and repeat pushes; v1 panel is the fallback.
        if (!showApp("signin")) store.openPanel("signin");
      } else {
        world.printouts = true;
        sayNext("cleandesk");
        blip(480);
      }
    }
  }

  const want = world.wantInteract;
  world.wantInteract = false;
  const prompt = computePrompt();
  if (want && world.interactCd <= 0 && !store.talk && !locked) {
    tryInteract();
    world.interactCd = 0.28;
  }

  store.setPrompt(store.talk ? null : prompt);
  store.setDriving(world.driving);
}

/**
 * "Skip the walk", for players who'd rather not walk: where to stand for the next thing to do, within reach of it and
 * facing it. Null when there's nothing to walk to (a screen opens by itself, you're in the cab, the night is over).
 */
export function skipTarget(): { x: number; y: number; z: number; yaw: number } | null {
  const store = useHarbor.getState();
  if (store.boot || store.report || world.ending || world.driving) return null;
  if (world.ride !== "idle") return null;
  const beat = store.beat;
  const up = world.py > 10;
  const inLobby = world.py < 2 && insideTower(world.px, world.pz);
  const facing = (x: number, z: number, tx: number, tz: number) => Math.atan2(tz - z, tx - x);
  const lobbyCall = () => ({ x: world.callX, y: 0, z: world.callZ + 1.25, yaw: -Math.PI / 2 });
  if ((beat === "tower" || beat === "door") && !store.flags.door) {
    if (up || inLobby) return null;
    return { x: -0.55, y: 0, z: 1.7, yaw: facing(-0.55, 1.7, DOOR.x, DOOR.z) };
  }
  const f14: Partial<Record<string, { x: number; z: number; r: number }>> = {
    desk: { ...DESK, r: 2.6 },
    phone: { ...DESK, r: 2.8 },
    usb: { ...USB, r: 2.6 },
    updates: { ...LAPTOP, r: 1.4 },
    maya: { ...MAYA, r: 2.8 },
    cleandesk: { ...PRINTER, r: 1.6 },
    down: { ...ELEVATOR_F14, r: 2.8 },
  };
  const t = f14[beat];
  if (t) {
    if (!up) return lobbyCall();
    if (beat === "updates" && store.flags.updates) return null;
    if (beat === "cleandesk" && store.flags.cleandesk) return null;
    const at = standNear(t.x, t.z, OFFICE_Y, t.r);
    return at ? { x: at.x, y: OFFICE_Y, z: at.z, yaw: facing(at.x, at.z, t.x, t.z) } : null;
  }
  if (beat === "lobby") return up ? null : lobbyCall();
  if (beat === "leave") {
    if (up) return null;
    return { x: 0, y: 0, z: -2.5, yaw: Math.PI / 2 };
  }
  return null;
}

/** A free spot within reach of (x, z): ringed around it, nearest to where the player is now (the open side, usually). */
function standNear(x: number, z: number, y: number, reach: number): { x: number; z: number } | null {
  let best: { x: number; z: number } | null = null;
  let bestD = Infinity;
  for (const k of [0.55, 0.72, 0.88]) {
    const r = Math.max(0.75, reach * k);
    for (let i = 0; i < 24; i += 1) {
      const a = (i / 24) * Math.PI * 2;
      const px = x + Math.cos(a) * r;
      const pz = z + Math.sin(a) * r;
      if (blocked(px, pz, y, 0.36)) continue;
      const d = Math.hypot(px - world.px, pz - world.pz) + k * 0.5;
      if (d < bestD) {
        bestD = d;
        best = { x: px, z: pz };
      }
    }
    if (best) return best;
  }
  return best;
}

/** Take the player to skipTarget(): a dip to black, then you're there, facing it. Returns false if there's nowhere to go. */
export function skipWalk(): boolean {
  const to = skipTarget();
  const store = useHarbor.getState();
  if (!to || store.talk || store.paused || focusActive()) return false;
  // Coming in from the street: the door is behind you now, badged (the courier call is already made).
  if (world.py < 2 && to.y < 2 && insideTower(to.x, to.z) && !insideTower(world.px, world.pz)) {
    world.doorOpen = 1;
    world.reader = "green";
  }
  world.px = to.x;
  world.py = to.y;
  world.pz = to.z;
  world.face = to.yaw;
  world.camYaw = to.yaw;
  world.camPitch = 0.1;
  world.lookIdle = 9;
  world.snap = true;
  world.fade = 1;
  world.fadingIn = true;
  world.wantInteract = false;
  standStill();
  if (store.hint) store.setHint(false);
  return true;
}

/** "follow" (default): the camera settles in behind the player as they walk. "free": it stays where it's put. */
let followCache: boolean | null = null;
export function cameraFollows(): boolean {
  if (followCache !== null) return followCache;
  try {
    followCache = window.localStorage.getItem("drc-camera") !== "free";
  } catch {
    followCache = true;
  }
  return followCache;
}

export function toggleCameraFollow(): boolean {
  const on = !cameraFollows();
  followCache = on;
  try {
    window.localStorage.setItem("drc-camera", on ? "follow" : "free");
  } catch {
    /* fine */
  }
  return on;
}

const DOOR_BOX: Box = { minX: -1.4, maxX: 1.4, minZ: -1.2, maxZ: -0.45, minY: 0, maxY: 2.7 };
const GATE_BOXES: Box[] = [];
const leafPair = (): Box[] => [
  { minX: DOOR.x - 1.22, maxX: DOOR.x - 0.98, minZ: 0, maxZ: 0, minY: 0, maxY: 2.7 },
  { minX: DOOR.x + 0.98, maxX: DOOR.x + 1.22, minZ: 0, maxZ: 0, minY: 0, maxY: 2.7 },
];
const LEAF_IN = leafPair();
const LEAF_OUT = leafPair();
const blockList: Box[] = [];

/** The lobby door and closed gate lanes, as one reused list (it used to be rebuilt every frame). */
function movingBlocks(): Box[] {
  blockList.length = 0;
  if (world.py > 4) return blockList;
  if (world.doorT <= 0.55) blockList.push(DOOR_BOX);
  else if (world.doorT > 0.9) {
    // The open leaves stand square to the facade, beside the jambs: solid, so you can't walk through the glass. (Never
    // one you're already standing in, so a door opening beside you can't trap you.)
    const [minZ, maxZ] = world.doorDir >= 0 ? [DOOR.z - 1.32, DOOR.z - 0.1] : [DOOR.z + 0.1, DOOR.z + 1.32];
    for (const leaf of world.doorDir >= 0 ? LEAF_IN : LEAF_OUT) {
      leaf.minZ = minZ;
      leaf.maxZ = maxZ;
      const inside = world.px > leaf.minX - 0.3 && world.px < leaf.maxX + 0.3 && world.pz > minZ - 0.3 && world.pz < maxZ + 0.3;
      if (!inside) blockList.push(leaf);
    }
  }
  GATE_LANES.forEach((_, index) => {
    if (world.laneT[index] <= 0.75) blockList.push(GATE_BOXES[index]);
  });
  return blockList;
}

const GATE_LANES: [number, number][] = [
  [-1.7, -0.8],
  [-0.6, 0.3],
  [0.5, 1.4],
  [1.6, 2.7],
];

for (const [minX, maxX] of GATE_LANES) GATE_BOXES.push({ minX, maxX, minZ: -12.35, maxZ: -11.65, minY: 0, maxY: 1.5 });

const RIDE_FLOORS = ["L", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11", "12", "13", "14"];

function inCab() {
  return Math.abs(world.px - 1.5) < 0.75 && world.pz < world.cabZ - 0.35 && Math.abs(world.py - world.cabY) < 1.6;
}

/** Over the threshold: far enough in for the ride to start (it walks you the rest of the way). */
function overThreshold() {
  return Math.abs(world.px - 1.5) < 0.8 && world.pz < world.cabZ - 0.12 && Math.abs(world.py - world.cabY) < 1.6;
}

/** In front of the open cab, close enough to press its floor button from the doorway. */
function atCabDoor() {
  return Math.abs(world.px - 1.5) < 1.5 && world.pz < world.cabZ + 1.9 && Math.abs(world.py - world.cabY) < 1.6;
}

/** Start the ride from "board": light the floor button and close the doors once you're in the middle of the cab. */
function boardCab(up: boolean) {
  world.ride = "hold";
  world.rideT = 0;
  world.boardAway = 0;
  world.callLit = false;
  world.cabButton = up ? "14" : "L";
  world.cabGlide = true;
}

/** The gate lane the player is lined up with (by x), or -1. */
function laneAt(x: number) {
  return GATE_LANES.findIndex(([minX, maxX]) => x > minX - 0.12 && x < maxX + 0.12);
}

const GATE_Z = -12;

function stepLanes(dt: number) {
  const here = world.py < 3 ? laneAt(world.px) : -1;
  // Free exit, like real turnstiles: walking up to a lane from the elevator side opens it, the flaps swinging away
  // from you (toward the lobby). Badging is only needed on the way in.
  if (here >= 0 && world.pz < -12.3 && world.pz > -14.6 && world.laneOpen[here] === 0) {
    if (world.laneT[here] < 0.02) world.laneDir[here] = -1;
    world.laneOpen[here] = 1;
    world.laneHold[here] = 2.5;
  }
  for (let index = 0; index < 4; index += 1) {
    const target = world.laneOpen[index];
    const step = dt / 0.4;
    world.laneT[index] = world.laneT[index] < target ? Math.min(target, world.laneT[index] + step) : Math.max(target, world.laneT[index] - step);
    if (world.laneOpen[index] === 1 && world.laneT[index] > 0.95) {
      // Stays open while you're in the lane, then closes behind you a moment after you're through.
      const inLane = index === here && Math.abs(world.pz - GATE_Z) < 1.05;
      if (inLane) world.laneHold[index] = Math.max(world.laneHold[index], 0.9);
      world.laneHold[index] -= dt;
      if (world.laneHold[index] <= 0) world.laneOpen[index] = 0;
    }
  }
}

/** The lobby doors: ease toward open or shut, open for you from inside, and close behind you once nobody is near. */
function stepDoor(dt: number, store: ReturnType<typeof useHarbor.getState>) {
  const inside = world.pz < DOOR.z;
  const near = world.py < 2 && Math.abs(world.px - DOOR.x) < 2.2 && world.pz > DOOR.z - 2.4 && world.pz < DOOR.z + 2.4;
  // Free egress: walking up to the doors from inside opens them, swinging out, away from you.
  if (world.py < 2 && inside && world.doorOpen === 0 && world.doorT < 0.02 && Math.abs(world.px - DOOR.x) < 1.3 && world.pz > DOOR.z - 1.9) {
    world.doorOpen = 1;
    world.doorDir = -1;
  }
  // A swing starting from shut goes away from whoever opened it.
  if (world.doorOpen === 1 && world.doorT < 0.01) world.doorDir = inside && world.py < 2 ? -1 : 1;
  const step = dt / 0.9;
  world.doorT = world.doorT < world.doorOpen ? Math.min(world.doorOpen, world.doorT + step) : Math.max(world.doorOpen, world.doorT - step);
  if (world.doorOpen !== 1 || world.doorT < 0.95) {
    world.doorIdle = 0;
    return;
  }
  // Never on the courier while he's walking through, and never mid-decision at the door.
  const guyNear = world.guyVisible && Math.abs(world.guyX - DOOR.x) < 2.2 && Math.abs(world.guyZ - DOOR.z) < 2.6;
  if (near || guyNear || store.beat === "door" || store.talk) {
    world.doorIdle = 0;
    return;
  }
  world.doorIdle += dt;
  if (world.doorIdle > 1.2) world.doorOpen = 0;
}

function beginRide(up: boolean) {
  world.ride = "open";
  world.rideDir = up ? "up" : "down";
  world.rideT = 0;
  world.rideMoved = false;
  world.cabShown = true;
  world.cabY = up ? 0 : 50.6;
  world.cabZ = up ? -17.36 : -16.51;
  world.elevDoor = 0;
  world.callLit = true;
  world.cabButton = "";
  world.indicator = up ? "L" : "14";
  world.arrow = up ? "up" : "down";
  blip(240);
}

function stepRide(dt: number) {
  if (world.ride === "idle") return;
  const up = world.rideDir === "up";
  if (world.ride === "open") {
    world.cabShown = true;
    world.callLit = true;
    world.elevDoor = Math.min(1, world.elevDoor + dt / 1.2);
    world.indicator = up ? "L" : "14";
    world.arrow = up ? "up" : "down";
    if (world.elevDoor >= 1) world.ride = "board";
    return;
  }
  if (world.ride === "board") {
    // Walking in over the threshold starts the ride (pressing the floor button from the doorway does too, see
    // tryInteract). No hunting for the exact spot in the middle of the cab: the ride walks you there.
    if (overThreshold()) {
      boardCab(up);
      return;
    }
    // Wandered off with the doors open: after a while they close, and the call button works again.
    const far = Math.abs(world.py - world.cabY) > 2 || Math.hypot(world.px - 1.5, world.pz - world.cabZ) > 7;
    world.boardAway = far ? world.boardAway + dt : 0;
    if (world.boardAway > 4) {
      world.ride = "close";
      world.boardAway = 0;
    }
    return;
  }
  if (world.ride === "close") {
    world.callLit = false;
    world.elevDoor = Math.max(0, world.elevDoor - dt / 1.2);
    if (world.elevDoor <= 0) {
      world.cabShown = false;
      world.ride = "idle";
      world.arrow = "";
    }
    return;
  }
  if (world.ride === "hold") {
    world.rideT += dt;
    // Into the middle of the cab first, at a walk, then turn round to face the doors the way anyone does.
    const sx = 1.5;
    const sz = world.cabZ - 0.85;
    const dx = sx - world.px;
    const dz = sz - world.pz;
    const d = Math.hypot(dx, dz);
    world.cabGlide = d > 0.05 && world.rideT < 2.5;
    if (world.cabGlide) {
      const stepLen = Math.min(d, 1.4 * dt);
      world.px += (dx / d) * stepLen;
      world.pz += (dz / d) * stepLen;
      world.face = dampAngle(world.face, Math.atan2(dz, dx), 10, dt);
      world.rideT = Math.min(world.rideT, 0.2);
      return;
    }
    world.face = dampAngle(world.face, Math.PI / 2, 4.5, dt);
    world.camYaw = dampAngle(world.camYaw, Math.PI / 2, 4.5, dt);
    world.camPitch += (-0.13 - world.camPitch) * (1 - Math.exp(-4 * dt));
    if (world.rideT >= 1.1) world.ride = "shut";
    return;
  }
  if (world.ride === "shut") {
    world.face = dampAngle(world.face, Math.PI / 2, 4.5, dt);
    world.camYaw = dampAngle(world.camYaw, Math.PI / 2, 4.5, dt);
    world.elevDoor = Math.max(0, world.elevDoor - dt / 1.2);
    if (world.elevDoor <= 0) {
      world.ride = "ride";
      world.rideT = 0;
      world.rideMoved = false;
    }
    return;
  }
  if (world.ride === "ride") {
    // The whole ride happens inside the cab: doors shut, the readout above them counts the floors,
    // a little sway. The jump between floors happens behind closed doors, so there's nothing to see.
    world.rideT += dt;
    const RIDE = 5.2;
    const k = Math.min(1, world.rideT / RIDE);
    const eased = k * k * (3 - 2 * k);
    world.rideBob = Math.sin(world.rideT * 7) * 0.006 * Math.sin(Math.PI * k);
    const floors = up ? RIDE_FLOORS : [...RIDE_FLOORS].reverse();
    world.indicator = floors[Math.min(floors.length - 1, Math.round(eased * (floors.length - 1)))];
    world.arrow = up ? "up" : "down";
    if (!world.rideMoved) {
      world.py += up ? 50.6 : -50.6;
      world.pz += up ? 0.85 : -0.85;
      world.cabY += up ? 50.6 : -50.6;
      world.cabZ += up ? 0.85 : -0.85;
      world.camY += up ? 50.6 : -50.6;
      world.camZ += up ? 0.85 : -0.85;
      world.rideMoved = true;
    }
    if (world.rideT >= RIDE) {
      world.ride = "arrive";
      world.rideBob = 0;
      playSfx("sfx-elevator-ding", 0.6);
      world.rideT = 0;
      world.cabButton = "";
      world.indicator = up ? "14" : "L";
      world.arrow = "";
      if (up) {
        useHarbor.setState({ beat: "desk", objective: objectiveFor("desk") });
        world.minutes += 4;
      } else {
        useHarbor.setState({ beat: "leave", objective: objectiveFor("leave") });
      }
    }
    return;
  }
  if (world.ride === "arrive") {
    world.elevDoor = Math.min(1, world.elevDoor + dt / 1.2);
    world.callLit = false;
    if (world.elevDoor >= 1) {
      world.ride = "out";
      world.rideT = 0;
    }
    return;
  }
  world.rideT += dt;
  // Doors stay open until you've stepped out: never close on the player.
  const clear = !inCab() && (world.pz > world.cabZ + 0.9 || Math.abs(world.px - 1.5) > 1.3 || Math.abs(world.py - world.cabY) > 2);
  if (world.rideT > 0.8 && clear) {
    world.elevDoor = Math.max(0, world.elevDoor - dt / 1.2);
    if (world.elevDoor <= 0) {
      world.cabShown = false;
      world.ride = "idle";
      world.arrow = "";
      world.rideBob = 0;
    }
  }
}

function dampAngle(current: number, target: number, lambda: number, dt: number) {
  let delta = target - current;
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta < -Math.PI) delta += Math.PI * 2;
  return current + delta * (1 - Math.exp(-lambda * dt));
}

function updateGuy(dt: number, door: "held" | "shut" | null) {
  if (!world.guyVisible) return;
  let tx = 1.55;
  let tz = 1.05;
  if (door === "held") {
    // Once he's through, he stays in (the doors close behind him).
    const through = world.doorOpen > 0.45 || world.guyZ < DOOR.z - 0.6;
    tx = through ? 0.2 : 1.35;
    tz = through ? -3.4 : 0.35;
  } else if (door === "shut") {
    // Off down the street, back toward his van, until he's out of sight.
    tx = 19;
    tz = 2.6;
  }
  // Walk there at a person's pace instead of gliding in on an ease-out curve.
  const dx = tx - world.guyX;
  const dz = tz - world.guyZ;
  const d = Math.hypot(dx, dz);
  const pace = door === "shut" ? 1.5 : 1.25;
  if (d > 0.02) {
    const stepLen = Math.min(d, pace * dt);
    world.guyX += (dx / d) * stepLen;
    world.guyZ += (dz / d) * stepLen;
  }
  if (door === "shut" && Math.hypot(world.guyX - tx, world.guyZ - tz) < 0.4) world.guyVisible = false;
}

/** The driver-side handle of a parked car, on whichever side the player is standing. */
function exitSpot(cx: number, cz: number, yaw: number) {
  const th = -yaw;
  const at = (f: number, side: number) => ({ x: cx + f * Math.cos(th) + side * Math.sin(th), z: cz - f * Math.sin(th) + side * Math.cos(th) });
  const tries: [number, number][] = [
    [0.35, 1.45],
    [0.35, -1.45],
    [-3.1, 0],
    [3.3, 0],
    [0.35, 2.4],
    [0.35, -2.4],
    [-4.4, 0],
    [4.6, 0],
  ];
  for (const [f, side] of tries) {
    const p = at(f, side);
    if (!blocked(p.x, p.z, 0, 0.34)) return p;
  }
  return at(0.35, 1.45);
}

function carHandle(index: number) {
  const car = fleet[index];
  const th = -car.yaw;
  const lx = car.kind === "van" ? 0.6 : 0.35;
  const sideA = { x: car.x + lx * Math.cos(th) + 0.86 * Math.sin(th), z: car.z - lx * Math.sin(th) + 0.86 * Math.cos(th) };
  const sideB = { x: car.x + lx * Math.cos(th) - 0.86 * Math.sin(th), z: car.z - lx * Math.sin(th) - 0.86 * Math.cos(th) };
  const a = Math.hypot(world.px - sideA.x, world.pz - sideA.z) < Math.hypot(world.px - sideB.x, world.pz - sideB.z) ? sideA : sideB;
  return { x: a.x, y: car.kind === "van" ? 0.96 : 0.82, z: a.z };
}

/** On the main path vs. exploring: walking away from the marker, or a moment around each poke or find. */
function stepTiming(dt: number) {
  const store = useHarbor.getState();
  if (store.boot || store.report || store.paused) return;
  const t = world.time;
  if (store.talk) {
    t.onTask += dt;
    return;
  }
  const spot = markerNow();
  const dist = spot ? Math.hypot(world.px - spot.x, world.pz - spot.z) : 0;
  const away = world.moving && !world.driving && dist > 2 && dist >= t.lastDist - 0.01;
  const poking = performance.now() - pokeClock.last < 2500;
  if (away || poking) t.exploring += dt;
  else t.onTask += dt;
  t.lastDist = dist;
}

function smooth01(t: number) {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
}

function startReach(x: number, y: number, z: number, dur: number) {
  world.reach.x = x;
  world.reach.y = y;
  world.reach.z = z;
  world.reach.t = 0;
  world.reach.dur = dur;
}

function stepReach(dt: number) {
  const r = world.reach;
  if (r.dur <= 0) return;
  r.t += dt;
  const k = r.t / r.dur;
  // Up to the handle over the first half, hold, then let go.
  r.w = k < 0.5 ? smooth01(k / 0.5) : 1 - smooth01((k - 0.75) / 0.25);
  if (world.entering >= 0 && k >= 0.62) {
    const car = world.entering;
    world.entering = -1;
    r.dur = 0;
    r.w = 0;
    playSfx("sfx-poke", 0.5);
    takeCar(car);
    return;
  }
  if (k >= 1) {
    r.dur = 0;
    r.w = 0;
  }
}

function takeCar(index: number) {
  if (index > 0) {
    const held = { ...fleet[0] };
    fleet[0].x = fleet[index].x;
    fleet[0].z = fleet[index].z;
    fleet[0].yaw = fleet[index].yaw;
    fleet[0].color = fleet[index].color;
    fleet[0].kind = fleet[index].kind;
    fleet[index].x = held.x;
    fleet[index].z = held.z;
    fleet[index].yaw = held.yaw;
    fleet[index].color = held.color;
    fleet[index].kind = held.kind;
  }
  world.carX = fleet[0].x;
  world.carZ = fleet[0].z;
  world.carYaw = fleet[0].yaw;
  world.carSpeed = 0;
  world.driving = true;
  world.px = world.carX;
  world.pz = world.carZ;
  world.py = 0;
  world.camYaw = world.carYaw;
  world.barkT = 4.5;
  caption.who = "Narrator";
  caption.text = "Company car. Hold the up arrow to drive. Left and right steer. It won't slide off the dock.";
  caption.note = "";
  caption.t = 5;
  useHarbor.getState().setBark({ who: "Narrator", text: caption.text });
  blip(160);
}

function tryInteract() {
  const store = useHarbor.getState();
  const action = world.use;
  if (action.startsWith("ah:")) {
    afterHoursUse(action);
    return;
  }
  if (action.startsWith("toy:") || action.startsWith("find:")) {
    mondayUse(action);
    return;
  }
  if (action === "out") {
    fleet[0].x = world.carX;
    fleet[0].z = world.carZ;
    fleet[0].yaw = world.carYaw;
    world.driving = false;
    world.carSpeed = 0;
    // Step out beside the driver's door, wherever the car is parked; if that's blocked (a wall, a
    // bollard), try the other side, behind, in front, then further out.
    const out = exitSpot(world.carX, world.carZ, world.carYaw);
    world.px = out.x;
    world.pz = out.z;
    world.py = 0;
    blip(190);
    return;
  }
  if (action === "car") {
    const car = nearestFleet(world.px, world.pz, 8);
    if (car < 0) return;
    // Close enough to the driver's door: reach for the handle first, then get in.
    const h = carHandle(car);
    if (Math.hypot(world.px - h.x, world.pz - h.z) < 2.6) {
      world.entering = car;
      world.face = Math.atan2(h.z - world.pz, h.x - world.px);
      startReach(h.x, h.y, h.z, 0.6);
    } else takeCar(car);
    return;
  }
  if (action.startsWith("gate-")) {
    const lane = Number(action.slice(5)) - 1;
    if (lane >= 0 && lane < 4) {
      if (world.laneT[lane] < 0.02) world.laneDir[lane] = 1;
      world.laneOpen[lane] = 1;
      world.laneHold[lane] = 2.5;
      blip(720);
    }
    return;
  }
  if (action === "door") {
    // v2: talk to the courier at the door (docs/MONDAY_V2.md). v1 panel is the fallback.
    if (showApp("door")) {
      useHarbor.setState({ beat: "door" });
      sayNext("door");
      world.badgeOut = 1;
      world.reader = "red";
      world.doorOpen = 0;
      blip(420);
      return;
    }
    useHarbor.setState({
      beat: "door",
      talk: {
        who: "Courier",
        role: "At the tower door · he has no badge",
        text: "Hey, can you grab the door? My badge is back in the van. I'm double-parked out there. Two seconds, I swear.",
        choices: [
          { id: "door-hold", label: "Hold it open for him" },
          { id: "door-shut", label: "Let the door close" },
        ],
      },
    });
    sayNext("door");
    world.badgeOut = 1;
    world.reader = "red";
    world.doorOpen = 0;
    blip(420);
    return;
  }
  if (action === "badge") {
    // Hand on the door's pull as it swings open.
    startReach(world.px < DOOR.x ? DOOR.x - 0.32 : DOOR.x + 0.32, 1.05, DOOR.z + 0.12, 0.9);
    world.doorOpen = 1;
    world.reader = "green";
    blip(720);
    store.setBark({ who: "Reader", text: "Green. That's your badge. His card never did that." });
    world.barkT = 4.5;
    return;
  }
  if (action === "up" || action === "down") {
    if (world.ride === "idle") beginRide(action === "up");
    return;
  }
  if (action === "cab-go") {
    if (world.ride === "board") {
      blip(640);
      boardCab(world.rideDir === "up");
    }
    return;
  }
  if (action === "updates") {
    // v2 beats open as apps; the v1 panel stays as the fallback.
    if (showApp("updates")) {
      sayNext("updates");
      blip(420);
      return;
    }
    store.openPanel("updates");
    sayNext("updates");
    blip(420);
    return;
  }
  if (action === "cleandesk") {
    if (showApp("cleandesk")) {
      blip(420);
      return;
    }
    store.openPanel("cleandesk");
    blip(420);
    return;
  }
  if (action === "mail") {
    // v2: glide onto the monitor and open the real inbox (see docs/MONDAY_V2.md).
    // Falls back to the v1 choice panel if the desk screen isn't registered.
    if (enterFocus("desk", "mail")) {
      world.barkT = 6;
      store.setBark({ who: "Narrator", text: "Your inbox. Work it like you would at work. Anything off, report it." });
      blip(480);
      return;
    }
    store.openPanel("mail");
    say("mail");
    blip(480);
    return;
  }
  if (action === "phone") {
    // v2: the call is a conversation (docs/MONDAY_V2.md). v1 panel is the fallback.
    if (showApp("phone")) {
      setRing(false);
      sayNext("phone"); // the v1 opening line is the same as the call's first line
      return;
    }
    store.openPanel("phone");
    sayNext("phone");
    blip(520);
    return;
  }
  if (action === "usb") {
    // v2: look at it, call IT, decide (docs/MONDAY_V2.md). v1 panel is the fallback.
    if (showApp("usb")) {
      sayNext("usb");
      blip(360);
      return;
    }
    store.openPanel("usb");
    sayNext("usb");
    blip(360);
    return;
  }
  if (action === "maya") {
    if (showApp("wire")) {
      sayNext("maya");
      blip(420);
      return;
    }
    store.openPanel("maya");
    sayNext("maya");
    blip(420);
    return;
  }
  if (action === "reception") {
    useHarbor.setState({
      talk: {
        who: "June Park",
        role: "Reception · she is at the lobby desk",
        text: "Hi, you must be the new hire. You're on my list for fourteen. Elevator's straight back, gold doors. Badge yourself up.",
        choices: [{ id: "reception-ok", label: "I'll badge myself. Where's the elevator?" }],
      },
    });
    sayNext("reception");
    blip(300);
  }
}


function computePrompt(): string | null {
  const store = useHarbor.getState();
  world.use = "";
  // After Hours (bonus, after the report): only its own things are in reach. Monday's beats and finds stay sealed.
  if (afterHoursActive()) {
    if (store.paused || afterHoursLocked()) return null;
    const near = afterHoursNearby();
    if (!near) return null;
    world.use = near.use;
    return near.prompt;
  }
  if (store.talk || store.paused || store.boot || store.report) return null;
  if (world.driving) {
    if (Math.abs(world.carSpeed) < 1.6) {
      world.use = "out";
      return "E  ·  Get out";
    }
    return "↑ drives  ·  ← → steers";
  }
  if (world.ride === "board" && atCabDoor()) {
    world.use = "cab-go";
    return world.rideDir === "up" ? "E  ·  Floor 14" : "E  ·  Lobby";
  }
  if (world.ride === "out" && inCab()) return "Step out of the elevator";
  if (world.ride !== "idle" && world.ride !== "board") return null;
  const x = world.px;
  const z = world.pz;
  if (world.py < 2 && !insideTower(x, z) && nearestFleet(x, z, 7.5) >= 0) {
    world.use = "car";
    return "E  ·  Get in the car";
  }
  if ((store.beat === "tower" || store.beat === "door") && !store.flags.door && world.py < 2 && dist(x, z, DOOR) < 3.8) {
    world.use = "door";
    world.badgeOut = 1;
    world.reader = "red";
    return "E  ·  Courier at the door";
  }
  if (store.flags.door && world.doorOpen < 0.4 && world.py < 2 && !insideTower(x, z) && dist(x, z, DOOR) < 4) {
    world.use = "badge";
    return "E  ·  Badge in";
  }
  if (world.py < 3 && z > GATE_Z && z < GATE_Z + 1.6) {
    // The lane you're lined up with, not whichever reader is nearest: each reader sits on the cabinet between two
    // lanes, so standing in lane 2 used to badge (and open) lane 1, the left one.
    let lane = laneAt(x);
    if (lane < 0 && world.gatePoints.some((p) => dist(x, z, p) < 1.15)) {
      let best = Infinity;
      GATE_LANES.forEach(([minX, maxX], index) => {
        const d = Math.abs(x - (minX + maxX) / 2);
        if (d < best) {
          best = d;
          lane = index;
        }
      });
    }
    if (lane >= 0 && world.laneT[lane] < 0.2) {
      world.use = `gate-${lane + 1}`;
      return "E  ·  Badge the gate";
    }
  }
  if (world.ride === "idle" && store.beat === "lobby" && world.py < 2 && dist(x, z, { x: world.callX, z: world.callZ }) < 1.8 && insideTower(x, z)) {
    world.use = "up";
    return "E  ·  Badge the elevator";
  }
  if (world.ride === "idle" && store.beat === "down" && world.py > 10 && dist(x, z, ELEVATOR) < 2.8) {
    world.use = "down";
    return "E  ·  Elevator down";
  }
  if (store.beat === "desk" && world.py > 10 && dist(x, z, DESK) < 2.6) {
    world.use = "mail";
    return "E  ·  Email on your desk";
  }
  if (store.beat === "phone" && world.py > 10 && dist(x, z, DESK) < 2.8) {
    world.use = "phone";
    return "E  ·  Answer the phone";
  }
  if (store.beat === "usb" && world.py > 10 && dist(x, z, USB) < 2.6) {
    world.use = "usb";
    return "E  ·  USB on the counter";
  }
  if (store.beat === "updates" && !store.flags.updates && world.py > 10 && dist(x, z, LAPTOP) < 1.4) {
    world.use = "updates";
    return "E  ·  Loaner laptop";
  }
  if (store.beat === "maya" && world.py > 10 && dist(x, z, MAYA) < 2.8) {
    world.use = "maya";
    return "E  ·  Maya Ruiz, finance";
  }
  if (store.beat === "cleandesk" && !store.flags.cleandesk && world.py > 10 && dist(x, z, PRINTER) < 1.6) {
    world.use = "cleandesk";
    return "E  ·  Printouts on the printer";
  }
  // Optional toys and finds, only when no beat above was in reach.
  const level = world.py > 10 ? "f14" : world.py < 2 && insideTower(x, z) ? "lobby" : null;
  if (level) {
    const near = mondayNearby(x, z, level, world.face);
    if (near) {
      world.use = near.use;
      return near.prompt;
    }
  }
  if (store.beat === "leave" && world.py < 2) return "Walk out the front door";
  if (world.py < 2 && insideTower(x, z)) {
    world.use = "reception";
    return "E  ·  June Park, reception";
  }
  return null;
}

/**
 * Where the thing the Space prompt is about sits right now (world metres, plus a rough size), so it can glow (see
 * pokeglow.tsx). Null when nothing is in reach or the prompt isn't about an object.
 */
export function useSpot(): { x: number; y: number; z: number; s: number } | null {
  const use = world.use;
  if (!use || use === "out") return null;
  const base = world.py > 10 ? OFFICE_Y : 0;
  if (use.startsWith("ah:")) return afterHoursSpot(use);
  if (use.startsWith("toy:") || use.startsWith("find:")) {
    const id = use.slice(use.indexOf(":") + 1);
    const t = use.startsWith("toy:") ? MONDAY_TOYS.find((x) => x.id === id) : MONDAY_FINDS.find((x) => x.id === id);
    return t ? { x: t.x, y: t.y, z: t.z, s: 0.8 } : null;
  }
  if (use.startsWith("gate-")) {
    const lane = Number(use.slice(5));
    const g = world.gatePoints.find((p) => p.lane === lane);
    return g ? { x: g.x, y: 1.05, z: g.z, s: 0.7 } : null;
  }
  switch (use) {
    case "car": {
      const i = nearestFleet(world.px, world.pz, 8);
      return i >= 0 ? { x: fleet[i].x, y: 0.9, z: fleet[i].z, s: 2.2 } : null;
    }
    case "door":
    case "badge":
      return { x: DOOR.x + 0.9, y: 1.2, z: DOOR.z, s: 0.9 };
    case "up":
      return { x: world.callX, y: 1.15, z: world.callZ, s: 0.7 };
    case "down":
      return { x: ELEVATOR.x, y: OFFICE_Y + 1.2, z: ELEVATOR.z, s: 1 };
    case "cab-go":
      return { x: 1.5 + 0.79, y: world.cabY + 1.3, z: world.cabZ - 0.42, s: 0.6 };
    case "mail":
    case "phone":
      return { x: DESK.x, y: base + 1.0, z: DESK.z, s: 1 };
    case "usb":
      return { x: USB.x, y: base + 1.0, z: USB.z, s: 0.7 };
    case "updates":
      return { x: LAPTOP.x, y: base + 0.95, z: LAPTOP.z, s: 0.8 };
    case "maya":
      return { x: MAYA.x, y: base + 1.1, z: MAYA.z, s: 1.3 };
    case "cleandesk":
      return { x: PRINTER.x, y: base + 1.0, z: PRINTER.z, s: 0.9 };
    case "reception":
      // The reception prompt stands in for "nothing else here" anywhere in the lobby: only glow when she's close.
      return Math.hypot(world.px + 4.4, world.pz + 8.35) < 4.5 ? { x: -4.4, y: 1.15, z: -8.35, s: 1.3 } : null;
    default:
      return null;
  }
}

export function markerNow(): { x: number; y: number; z: number } | null {
  const store = useHarbor.getState();
  if (store.report || store.boot) return null;
  // Nothing to point at while the cab is moving.
  if (world.ride === "hold" || world.ride === "shut" || world.ride === "ride") return null;
  const beat = store.beat;
  const outside = world.py < 2 && world.pz < 2.2;
  const inLobby = world.py < 2 && insideTower(world.px, world.pz);
  const inOffice = world.py > 10;
  if (beat === "tower" || beat === "door") return { x: DOOR.x, y: 0, z: DOOR.z };
  if (beat === "lobby") {
    if (outside) return { x: DOOR.x, y: 0, z: 0.2 };
    return { x: ELEVATOR.x, y: 0, z: ELEVATOR.z };
  }
  if (beat === "desk" || beat === "phone" || beat === "misdirect" || beat === "signin") {
    if (inOffice) return { x: DESK.x, y: OFFICE_Y, z: DESK.z };
    if (inLobby) return { x: ELEVATOR.x, y: 0, z: ELEVATOR.z };
    return { x: DOOR.x, y: 0, z: 0.2 };
  }
  if (beat === "usb") {
    if (inOffice) return { x: USB.x, y: OFFICE_Y, z: USB.z };
    if (inLobby) return { x: ELEVATOR.x, y: 0, z: ELEVATOR.z };
    return { x: DOOR.x, y: 0, z: 0.2 };
  }
  if (beat === "updates") {
    if (inOffice) return { x: LAPTOP.x, y: OFFICE_Y, z: LAPTOP.z };
    if (inLobby) return { x: ELEVATOR.x, y: 0, z: ELEVATOR.z };
    return { x: DOOR.x, y: 0, z: 0.2 };
  }
  if (beat === "maya" || beat === "down") {
    if (inOffice) return { x: beat === "maya" ? MAYA.x : ELEVATOR.x, y: OFFICE_Y, z: beat === "maya" ? MAYA.z : ELEVATOR.z };
    if (inLobby) return { x: ELEVATOR.x, y: 0, z: ELEVATOR.z };
    return { x: DOOR.x, y: 0, z: 0.2 };
  }
  if (beat === "cleandesk") {
    if (inOffice) return { x: PRINTER.x, y: OFFICE_Y, z: PRINTER.z };
    if (inLobby) return { x: ELEVATOR.x, y: 0, z: ELEVATOR.z };
    return { x: DOOR.x, y: 0, z: 0.2 };
  }
  if (beat === "leave") return { x: DOOR.x, y: 0, z: 0.2 };
  return null;
}

let probe: Record<string, unknown> | null = null;

/** The test hook. Built once: rebuilding ~40 closures every frame was pure garbage for the collector. */
function publishProbe() {
  if (typeof window === "undefined") return;
  const win = window as unknown as { __controlsTest?: Record<string, unknown> };
  if (probe && win.__controlsTest === probe) return;
  win.__controlsTest = probe = {
    getYaw: () => (world.driving ? world.carYaw : world.face),
    getSpeed: () => (world.driving ? world.carSpeed : world.speed),
    getPitch: () => world.camPitch,
    getX: () => (world.driving ? world.carX : world.px),
    getZ: () => (world.driving ? world.carZ : world.pz),
    driving: () => world.driving,
    setKeys: (codes: string[]) => {
      const held = new Set(codes);
      keys.w = held.has("KeyW") || held.has("ArrowUp") || held.has("Numpad8");
      keys.a = held.has("KeyA") || held.has("ArrowLeft") || held.has("Numpad4");
      keys.s = held.has("KeyS") || held.has("ArrowDown") || held.has("Numpad2");
      keys.d = held.has("KeyD") || held.has("ArrowRight") || held.has("Numpad6");
      keys.left = held.has("KeyJ") || held.has("KeyQ");
      keys.right = held.has("KeyL");
      keys.up = held.has("KeyI");
      keys.down = held.has("KeyK");
      keys.run = held.has("ShiftLeft") || held.has("ShiftRight");
    },
    setStick: (x: number, y: number) => {
      world.stickX = x;
      world.stickY = y;
    },
    enterCar: () => {
      world.py = 0;
      world.px = fleet[0].x;
      world.pz = fleet[0].z;
      takeCar(0);
    },
    dismiss: () => useHarbor.getState().setBoot(false),
    resume: () => useHarbor.getState().setPaused(false),
    teleport: (x: number, y: number, z: number) => {
      world.px = x;
      world.py = y;
      world.pz = z;
      world.driving = false;
    },
    interact: () => {
      world.wantInteract = true;
    },
    talkWho: () => useHarbor.getState().talk?.who ?? "",
    // For automated runs: make a decision by id, or jump the story to a beat.
    choose: (id: string) => useHarbor.getState().choose(id),
    setBeat: (beat: string) => useHarbor.setState({ beat: beat as never, objective: objectiveFor(beat as never), talk: null }),
    beat: () => useHarbor.getState().beat,
    boot: () => useHarbor.getState().boot,
    tick: (n: number) => {
      for (let i = 0; i < n; i += 1) step(1 / 60);
    },
    setView: (yaw: number, pitch: number) => {
      world.camYaw = yaw;
      world.camPitch = pitch;
      world.snap = true;
    },
    setFace: (face: number) => {
      world.face = face;
    },
    prompt: () => world.use,
    faceCamera: () => {
      world.face = world.camYaw + Math.PI;
    },
    setPitch: (pitch: number) => {
      world.camPitch = pitch;
    },
    ride: (up: boolean) => beginRide(up),
    // Door, gate and toy hooks for automated runs: read the moving parts' state, set a field, poke a toy.
    doors: () => ({ doorOpen: world.doorOpen, doorT: world.doorT, doorDir: world.doorDir, laneOpen: [...world.laneOpen], laneT: [...world.laneT], laneDir: [...world.laneDir], use: world.use }),
    setWorld: (k: string, v: unknown) => {
      (world as unknown as Record<string, unknown>)[k] = v;
    },
    use: (action: string) => mondayUse(action),
    skip: () => skipWalk(),
    skipTarget: () => skipTarget(),
    state: () => ({
      camYaw: world.camYaw,
      ride: world.ride,
      indicator: world.indicator,
      py: world.py,
      pz: world.pz,
      door: world.elevDoor,
      lanes: [...world.laneT],
      guy: [world.guyX, world.guyZ, world.guyVisible],
      car: { ...fleet[0] },
      driving: world.driving,
      reach: { ...world.reach },
      // Camera distance from the head pivot, for measuring zoom pumping in automated runs.
      camDist: Math.hypot(world.camX - world.px, world.camY - (world.py + 1.38), world.camZ - world.pz),
      cam: [world.camX, world.camY, world.camZ],
      face: world.face,
      cabY: world.cabY,
      elevDoor: world.elevDoor,
    }),
  };
}
