import './style.css';
import { Quaternion, Scene, Vector3, WebGLRenderer } from 'three';
import { AIRCRAFT } from './data/aircraft';
import { CARDS } from './data/aircraft/cards';
import { HOME_BASE } from './data/airfields';
import { Chooser } from './hud/chooser';
import { ControlsList } from './hud/controls-list';
import { Hud } from './hud/hud';
import { KeySettings } from './hud/key-settings';
import { element, Menu } from './hud/menu';
import { keyName } from './input/bindings';
import { type Command, InputController } from './input/controller';
import { loadSettings, saveSettings, type StartPlace } from './input/settings';
import { CameraRig } from './render/cameras';
import { addDaylight, Environment } from './render/environment';
import { Hangar } from './render/hangar';
import { buildDelta, disposeJet, type JetModel, type JetPose, loadJetModel } from './render/models';
import type { AircraftSpec } from './sim/aircraft';
import { type Contact, readInstruments } from './render/readings';
import type { Cockpit } from './render/cockpits';
import { FixedClock } from './sim/clock';
import type { FlightInputs } from './sim/flight';
import { parkedHeight, steerAngle, wheelsBraked } from './sim/gear';
import { clamp, DEG, lerp, nlerpQuat } from './sim/math';
import { Simulation, STEP } from './sim/simulation';

const MAX_PIXEL_RATIO = 1.5;
/** Nearest thing drawn from the seat, m. */
const SEAT_NEAR = 0.03;
/** The pilot looks this far below the nose, so that the instruments are in sight, rad. */
const HEAD_BOW = 0.15;

/** Standing on its wheels, as in the hangar. */
const PARKED: JetPose = {
  pitch: 0, roll: 0, yaw: 0, throttle: 0, afterburner: 0, speedBrake: 0, gear: 1, flaps: 0, compression: [0.05, 0.11, 0.11], steer: 0, rolled: 0, time: 0,
};

function startGame(): void {
  const settings = loadSettings();
  const jetBy = (id: string): AircraftSpec => AIRCRAFT.find((a) => a.id === id) ?? AIRCRAFT[0]!;
  /** The jet being flown, or about to be. */
  let spec = jetBy(settings.jet);
  let simulation = new Simulation(spec, HOME_BASE.starts[settings.start], HOME_BASE);
  let standing = parkedHeight(spec);
  const clock = new FixedClock(STEP);

  const view = element<HTMLCanvasElement>('view');
  const renderer = new WebGLRenderer({
    canvas: view, antialias: true, reversedDepthBuffer: true, powerPreference: 'high-performance',
  });
  // One frame can take two passes.
  renderer.info.autoReset = false;
  const scene = new Scene();
  const environment = new Environment(scene, HOME_BASE);
  const hangar = new Hangar();
  /** From the seat, the jet is drawn over the world in a pass of its own, so that things near the eye are not cut off. */
  const seatScene = new Scene();
  addDaylight(seatScene);
  const rig = new CameraRig();
  rig.bow = HEAD_BOW;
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
  /** What the cockpit's screens can show. Enemies join the runway here once there is combat. */
  const contacts: readonly Contact[] = [{ kind: 'runway', position: landmark, heading: 0, length: runway.maxZ - runway.minZ }];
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
    changeJet.hidden = false;
    menu.hide();
    input.setActive(true);
  };

  interface Jet { spec: AircraftSpec; model: JetModel; whole: boolean }
  /** The jet in the flight, and the one in the hangar. They can be the same one. */
  let flown: Jet | null = null;
  let shown: Jet | null = null;
  /** Counts choices, so that a slow load can tell it is no longer wanted. */
  let choices = 0;
  /** The jet picked for the hangar, loaded or still loading. */
  let wanted: AircraftSpec | null = null;
  let flyWhenLoaded = false;
  const putAway = (): void => {
    hangar.show(null);
    if (shown && shown !== flown) disposeJet(shown.model);
    shown = null;
  };
  /** Send a cockpit to the graphics card early, so that the first look inside does not stutter. */
  const prepare = async ({ view, inside, instruments }: Cockpit): Promise<void> => {
    if (inside) inside.visible = true;
    instruments?.draw(readInstruments(simulation.flight, { throttle: 0, maxG: spec.limits.maxG, parkedHeight: standing, contacts }), 0);
    await renderer.compileAsync(view, rig.camera, seatScene);
    // Draw all of it once. The next frame covers it before it can be seen.
    const cull = (on: boolean): void => view.traverse((object) => { object.frustumCulled = on; });
    cull(false);
    seatScene.add(view);
    renderer.render(seatScene, rig.camera);
    view.removeFromParent();
    cull(true);
    if (inside) inside.visible = false;
  };
  const present = (next: Jet): void => {
    shown = next;
    next.model.update(PARKED);
    for (const pane of next.model.cockpit.glass) pane.visible = true;
    if (next.model.cockpit.inside) next.model.cockpit.inside.visible = false;
    hangar.show(next.model.root, parkedHeight(next.spec));
    if (next.whole) chooser.ready();
    else chooser.failed();
  };
  const pick = async (id: string): Promise<void> => {
    const choice = ++choices;
    const next = jetBy(id);
    wanted = next;
    flyWhenLoaded = false;
    putAway();
    if (flown?.spec === next && flown.whole) {
      present(flown);
      return;
    }
    chooser.loading(0, false);
    const wheels = next.gear.wheels.map((w) => w.position);
    let model: JetModel;
    let whole = true;
    try {
      model = await loadJetModel(next.model, wheels, (done) => { if (choice === choices) chooser.loading(done, flyWhenLoaded); });
      // Ready its shaders first, so that neither the hangar nor the take-off stutters.
      if (choice === choices) await renderer.compileAsync(model.root, hangar.camera, hangar.scene);
      if (choice === choices) await prepare(model.cockpit);
    } catch (error) {
      console.warn(`Could not load the model of the ${next.name}.`, error);
      model = buildDelta(wheels);
      whole = false;
    }
    if (choice !== choices) {
      disposeJet(model);
      return;
    }
    present({ spec: next, model, whole });
    if (flyWhenLoaded && whole) fly();
    flyWhenLoaded = false;
  };
  const choose = (): void => {
    menu.hide();
    chooser.show((wanted ?? spec).id);
    if (!wanted) void pick(spec.id);
  };
  /** Take the jet in the hangar out to fly. */
  const fly = (): void => {
    if (!shown) {
      flyWhenLoaded = true;
      chooser.loading(null, true);
      return;
    }
    const next = shown;
    hangar.show(null);
    shown = wanted = null;
    chooser.hide();
    if (next !== flown) {
      if (flown) disposeJet(flown.model);
      flown = next;
      spec = next.spec;
      standing = parkedHeight(spec);
      from = settings.start;
      simulation = new Simulation(spec, HOME_BASE.starts[from], HOME_BASE);
      lastSpawn = 0;
      rolled = 0;
      settings.jet = spec.id;
      saveSettings(settings);
    }
    rig.eye.copy(next.model.cockpit.eye);
    scene.add(next.model.root);
    resume();
  };
  /** Leave the choosing page without changing anything. */
  const back = (): void => {
    chooser.hide();
    if (flown) {
      choices++;
      wanted = null;
      flyWhenLoaded = false;
      putAway();
      scene.add(flown.model.root);
    }
    menu.show(started ? 'Resume' : 'Fly');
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
    pause: () => {
      if (chooser.open) back();
      else if (!paused) pause();
      else if (started) resume();
    },
    mouse: () => {
      settings.mouseStick = !settings.mouseStick;
      input.mouse.release();
      input.syncCapture();
      saveSettings(settings);
    },
  };
  const input = new InputController(view, settings, (command) => commands[command](), pause);
  const menu = new Menu(settings, () => (started ? from : null), () => (started ? resume() : choose()), () => saveSettings(settings));
  const chooser = new Chooser(
    CARDS.map((card) => ({ card, spec: jetBy(card.id) })), { pick: (id) => void pick(id), fly, back },
  );
  const changeJet = element('change-jet');
  changeJet.addEventListener('click', choose);
  const keySettings = new KeySettings(settings, () => {
    showKeys();
    saveSettings(settings);
  });
  window.addEventListener('blur', pause);
  menu.show('Fly');
  // The last choice starts loading behind the menu.
  void pick(spec.id);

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
    if (chooser.open || !flown) {
      const { innerWidth: width, innerHeight: height } = window;
      const side = Math.min(width * 0.45, 520);
      const stage = chooser.open ? chooser.stage.getBoundingClientRect() : { x: side, y: 0, width: width - side, height };
      hangar.update(Math.min(elapsed, 0.1), stage, width, height);
      renderer.info.reset();
      renderer.render(hangar.scene, hangar.camera);
      return;
    }
    const jet = flown.model;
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
    const seated = rig.mode === 'cockpit';
    const body = seated ? jet.cockpit.view : jet.root;
    const place = seated ? seatScene : scene;
    if (body !== jet.root) jet.root.removeFromParent();
    if (body.parent !== place) place.add(body);
    for (const pane of jet.cockpit.glass) pane.visible = !seated;
    if (jet.cockpit.inside) jet.cockpit.inside.visible = seated;
    body.position.copy(position);
    body.quaternion.copy(orientation);
    if (flight.onGround) rolled += flight.airspeed * dt;
    jet.update({
      ...controls, afterburner: flight.afterburner, speedBrake: flight.speedBrake, time: flight.time,
      gear: flight.gear, flaps: flight.flaps, steer: steerAngle(spec, controls.yaw, flight.airspeed), rolled,
      compression: [flight.wheels[0]!.compression, flight.wheels[1]!.compression, flight.wheels[2]!.compression],
    });
    if (seated) {
      jet.cockpit.instruments?.draw(readInstruments(flight, {
        throttle: controls.throttle, maxG: spec.limits.maxG, parkedHeight: standing, contacts,
      }), now / 1000);
    }
    renderer.info.reset();
    renderer.render(scene, rig.camera);
    if (seated) {
      const { camera } = rig;
      const { near } = camera;
      camera.near = SEAT_NEAR;
      camera.updateProjectionMatrix();
      renderer.autoClear = false;
      renderer.clearDepth();
      renderer.render(seatScene, camera);
      renderer.autoClear = true;
      camera.near = near;
      camera.updateProjectionMatrix();
    }

    hud.draw({
      flight,
      orientation,
      camera: rig.camera,
      throttle: controls.throttle,
      afterburnerThreshold: spec.engine.afterburnerThreshold,
      relaxedAlphaDeg: spec.limits.relaxedAlpha,
      maxG: spec.limits.maxG,
      // From the seat, the stick itself shows; the hint would cover the instruments.
      mouse: settings.mouseStick && !paused && (!seated || input.mouse.held) ? { x: input.mouse.x, y: input.mouse.y, held: input.mouse.held } : null,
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
  if (import.meta.env.DEV) {
    Object.assign(window, {
      flyer: { get simulation() { return simulation; }, get jet() { return flown?.spec.id; }, get shown() { return shown?.spec.id; }, renderer, rig, input, settings, scene },
    });
  }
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
