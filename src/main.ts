import './style.css';
import { Group, Quaternion, Scene, Vector3, WebGLRenderer } from 'three';
import { AIRCRAFT } from './data/aircraft';
import { Hud } from './hud/hud';
import { element, Menu } from './hud/menu';
import { type Command, InputController } from './input/controller';
import { loadSettings, saveSettings } from './input/settings';
import { CameraRig, EYE } from './render/cameras';
import { Environment } from './render/environment';
import { createCockpit, createJetModel } from './render/models';
import { FixedClock } from './sim/clock';
import type { FlightInputs } from './sim/flight';
import { clamp, DEG, lerp, nlerpQuat } from './sim/math';
import { Simulation, STEP } from './sim/simulation';

const MAX_PIXEL_RATIO = 1.5;

function startGame(): void {
  const spec = AIRCRAFT[0]!;
  const simulation = new Simulation(spec, {
    position: { x: 0, y: 1500, z: 0 }, heading: 0, airspeed: 230, throttle: 0.7,
  });
  const clock = new FixedClock(STEP);

  const view = element<HTMLCanvasElement>('view');
  const renderer = new WebGLRenderer({
    canvas: view, antialias: true, reversedDepthBuffer: true, powerPreference: 'high-performance',
  });
  const scene = new Scene();
  const environment = new Environment(scene);
  const jet = createJetModel(spec.model);
  const cockpit = createCockpit(EYE);
  // The cockpit is offset to the pilot's eye inside a group that moves with the jet.
  const cockpitFrame = new Group().add(cockpit);
  scene.add(jet.root, cockpitFrame);
  const rig = new CameraRig();
  const hud = new Hud(element<HTMLCanvasElement>('hud'));

  const settings = loadSettings();
  let paused = true;
  let started = false;
  let showStats = false;
  const pause = (): void => {
    if (paused) return;
    paused = true;
    input.setActive(false);
    menu.show('Resume');
  };
  const resume = (): void => {
    paused = false;
    started = true;
    menu.hide();
    input.setActive(true);
  };
  const commands: Record<Command, () => void> = {
    camera: () => rig.toggle(),
    recentre: () => input.mouse.recentre(),
    respawn: () => simulation.respawn(),
    stats: () => { showStats = !showStats; },
    pause: () => (paused ? started && resume() : pause()),
    mouse: () => {
      settings.mouseStick = !settings.mouseStick;
      input.mouse.release();
      input.syncCapture();
      saveSettings(settings);
    },
  };
  const input = new InputController(view, settings, (command) => commands[command](), pause);
  const menu = new Menu(settings, resume, () => saveSettings(settings));
  window.addEventListener('blur', pause);
  menu.show('Fly');

  const resize = (): void => {
    const ratio = Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO);
    renderer.setPixelRatio(ratio);
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    rig.camera.aspect = window.innerWidth / window.innerHeight;
    rig.camera.updateProjectionMatrix();
    hud.resize(window.innerWidth, window.innerHeight, ratio);
  };
  window.addEventListener('resize', resize);
  resize();

  const position = new Vector3();
  const orientation = new Quaternion();
  let controls: FlightInputs = { pitch: 0, roll: 0, yaw: 0, throttle: simulation.spawn.throttle, speedBrake: false };
  let lastTime = performance.now();
  let lastSpawn = 0;
  let smoothedFrame = 1 / 60;

  renderer.setAnimationLoop((now: number) => {
    const elapsed = Math.max(0, (now - lastTime) / 1000);
    lastTime = now;
    smoothedFrame += (elapsed - smoothedFrame) * 0.05;
    const dt = paused ? 0 : Math.min(elapsed, 0.1);

    if (!paused) {
      controls = input.read(dt);
      for (let n = clock.advance(elapsed); n > 0; n--) simulation.step(controls);
    }
    const flight = simulation.flight;
    const t = clock.alpha;
    const from = simulation.previousPosition;
    position.set(lerp(from.x, flight.position.x, t), lerp(from.y, flight.position.y, t), lerp(from.z, flight.position.z, t));
    nlerpQuat(orientation, simulation.previousOrientation, flight.orientation, t);
    if (simulation.spawnCount !== lastSpawn) {
      lastSpawn = simulation.spawnCount;
      input.reset(simulation.spawn.throttle);
      rig.snap(orientation);
    }

    const alphaDeg = Math.abs(flight.alpha) / DEG;
    const buffet = flight.crashed ? 0
      : clamp((alphaDeg - spec.limits.relaxedAlpha) / (spec.limits.maxAlpha - spec.limits.relaxedAlpha), 0, 1);
    rig.update({ position, orientation, airspeed: flight.airspeed, buffet: paused ? 0 : buffet }, dt);
    environment.update(rig.camera.position);
    for (const model of [jet.root, cockpitFrame]) {
      model.position.copy(position);
      model.quaternion.copy(orientation);
    }
    jet.root.visible = rig.mode === 'chase';
    cockpit.visible = rig.mode === 'cockpit';
    jet.update({ ...controls, afterburner: flight.afterburner, speedBrake: flight.speedBrake, time: flight.time });
    renderer.render(scene, rig.camera);

    hud.draw({
      flight,
      orientation,
      camera: rig.camera,
      throttle: controls.throttle,
      afterburnerThreshold: spec.engine.afterburnerThreshold,
      relaxedAlphaDeg: spec.limits.relaxedAlpha,
      maxG: spec.limits.maxG,
      mouse: settings.mouseStick && !paused ? { x: input.mouse.x, y: input.mouse.y, held: input.mouse.held } : null,
      cameraName: rig.mode === 'chase' ? 'CHASE' : 'COCKPIT',
      stats: showStats
        ? `${Math.round(1 / smoothedFrame)} FPS  ${(smoothedFrame * 1000).toFixed(1)} MS  ${renderer.info.render.calls} DRAWS  ${Math.round(renderer.info.render.triangles / 1000)}K TRIS`
        : null,
    });
  });

  // A handle for browser tests. Left out of production builds.
  if (import.meta.env.DEV) Object.assign(window, { flyer: { simulation, renderer, rig, input, settings, scene } });
}

try {
  startGame();
} catch (error) {
  console.error(error);
  const message = document.createElement('p');
  message.className = 'fatal';
  message.textContent = `Flyer could not start: ${error instanceof Error ? error.message : String(error)}. It needs a browser with WebGL 2.`;
  document.body.replaceChildren(message);
}
