import './style.css';
import { Group, Quaternion, Scene, Vector3, WebGLRenderer } from 'three';
import { AIRCRAFT } from './data/aircraft';
import { HOME_BASE } from './data/airfields';
import { ControlsList } from './hud/controls-list';
import { Hud } from './hud/hud';
import { KeySettings } from './hud/key-settings';
import { element, Menu } from './hud/menu';
import { keyName } from './input/bindings';
import { type Command, InputController } from './input/controller';
import { loadSettings, saveSettings, type StartPlace } from './input/settings';
import { CameraRig, EYE } from './render/cameras';
import { Environment } from './render/environment';
import { createCockpit, createJetModel } from './render/models';
import { FixedClock } from './sim/clock';
import type { FlightInputs } from './sim/flight';
import { parkedHeight, steerAngle, wheelsBraked } from './sim/gear';
import { clamp, DEG, lerp, nlerpQuat } from './sim/math';
import { Simulation, STEP } from './sim/simulation';

const MAX_PIXEL_RATIO = 1.5;

function startGame(): void {
  const settings = loadSettings();
  const spec = AIRCRAFT.find((a) => a.id === settings.jet) ?? AIRCRAFT[0]!;
  // Until the choosing page exists: a plain list, and a fresh page for each jet.
  const jetList = element<HTMLSelectElement>('jet');
  for (const { id, name } of AIRCRAFT) jetList.add(new Option(name, id, false, id === spec.id));
  jetList.addEventListener('change', () => {
    settings.jet = jetList.value;
    saveSettings(settings);
    location.reload();
  });
  const simulation = new Simulation(spec, HOME_BASE.starts[settings.start], HOME_BASE);
  const standing = parkedHeight(spec);
  const clock = new FixedClock(STEP);

  const view = element<HTMLCanvasElement>('view');
  const renderer = new WebGLRenderer({
    canvas: view, antialias: true, reversedDepthBuffer: true, powerPreference: 'high-performance',
  });
  const scene = new Scene();
  const environment = new Environment(scene, HOME_BASE);
  const jet = createJetModel(spec.model, spec.gear.wheels.map((w) => w.position));
  const cockpit = createCockpit(EYE);
  // The cockpit is offset to the pilot's eye inside a group that moves with the jet.
  const cockpitFrame = new Group().add(cockpit);
  scene.add(jet.root, cockpitFrame);
  const rig = new CameraRig();
  const hud = new Hud(element<HTMLCanvasElement>('hud'));

  const controlsList = new ControlsList();
  const showKeys = (): void => {
    controlsList.fill(settings.keys);
    element('steer-key').textContent = keyName(settings.keys.mouseSteer[0]!).toLowerCase();
  };
  showKeys();
  controlsList.show(settings.showControls);
  /** Until there are enemies, the track camera follows the runway. */
  const { runway } = HOME_BASE;
  const landmark = new Vector3((runway.minX + runway.maxX) / 2, 0, (runway.minZ + runway.maxZ) / 2);
  let tracking = false;
  let paused = true;
  let started = false;
  /** Where the current flight began. */
  let from: StartPlace = settings.start;
  let gearRefusedAt = -Infinity;
  /** How far the wheels have rolled, m. */
  let rolled = 0;
  const respawn = (): void => {
    from = settings.start;
    simulation.spawn = HOME_BASE.starts[from];
    simulation.respawn();
  };
  let showStats = false;
  const pause = (): void => {
    if (paused) return;
    paused = true;
    input.setActive(false);
    keySettings.close();
    menu.show('Resume');
  };
  const resume = (): void => {
    if (from !== settings.start) respawn();
    paused = false;
    started = true;
    menu.hide();
    input.setActive(true);
  };
  const commands: Record<Command, () => void> = {
    camera: () => rig.toggle(),
    track: () => { tracking = !tracking; },
    recentre: () => input.mouse.recentre(),
    respawn,
    gear: () => {
      // Like the real handle, it locks with weight on the wheels.
      if (simulation.flight.onGround) gearRefusedAt = simulation.flight.time;
      else input.gear = !input.gear;
    },
    controls: () => {
      settings.showControls = !settings.showControls;
      controlsList.show(settings.showControls);
      saveSettings(settings);
    },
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
  const menu = new Menu(settings, () => (started ? from : null), resume, () => saveSettings(settings));
  const keySettings = new KeySettings(settings, () => {
    showKeys();
    saveSettings(settings);
  });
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
  let controls: FlightInputs = { pitch: 0, roll: 0, yaw: 0, throttle: simulation.spawn.throttle, speedBrake: false, gear: simulation.flight.gear > 0 };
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
    const previous = simulation.previousPosition;
    position.set(
      lerp(previous.x, flight.position.x, t), lerp(previous.y, flight.position.y, t), lerp(previous.z, flight.position.z, t),
    );
    nlerpQuat(orientation, simulation.previousOrientation, flight.orientation, t);
    if (simulation.spawnCount !== lastSpawn) {
      lastSpawn = simulation.spawnCount;
      input.reset(simulation.spawn.throttle, flight.gear > 0);
      gearRefusedAt = -Infinity;
      rig.snap(orientation);
    }

    const alphaDeg = Math.abs(flight.alpha) / DEG;
    const buffet = flight.crashed ? 0
      : clamp((alphaDeg - spec.limits.relaxedAlpha) / (spec.limits.maxAlpha - spec.limits.relaxedAlpha), 0, 1);
    const { look } = input;
    rig.update({
      position, orientation, velocity: flight.velocity, airspeed: flight.airspeed, alpha: flight.alpha, gear: flight.gear, buffet: paused ? 0 : buffet,
    }, { yaw: look.yaw, pitch: look.pitch, zoom: look.zoom, behind: input.lookBehind, target: tracking ? landmark : null }, dt);
    environment.update(rig.camera.position);
    for (const model of [jet.root, cockpitFrame]) {
      model.position.copy(position);
      model.quaternion.copy(orientation);
    }
    jet.root.visible = rig.mode !== 'cockpit';
    cockpit.visible = rig.mode === 'cockpit';
    if (flight.onGround) rolled += flight.airspeed * dt;
    jet.update({
      ...controls, afterburner: flight.afterburner, speedBrake: flight.speedBrake, time: flight.time,
      gear: flight.gear, flaps: flight.flaps, steer: steerAngle(spec, controls.yaw, flight.airspeed), rolled,
      compression: [flight.wheels[0]!.compression, flight.wheels[1]!.compression, flight.wheels[2]!.compression],
    });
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
      parkedHeight: standing,
      maxSinkRate: spec.gear.maxSinkRate,
      gearDown: controls.gear,
      wheelsBraked: wheelsBraked(flight, controls),
      gearRefused: flight.time - gearRefusedAt < 2,
      withJet: rig.mode !== 'flyby',
      steerKey: keyName(settings.keys.mouseSteer[0]!),
      target: tracking ? { name: 'RUNWAY', position: landmark, distance: landmark.distanceTo(position) } : null,
      cameraName: { chase: 'CHASE', cockpit: 'COCKPIT', flyby: 'FLY-BY' }[rig.mode],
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
