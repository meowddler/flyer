import './style.css';
import { type Material, Mesh, type Object3D, type PerspectiveCamera, Quaternion, Scene, Texture, Vector3, WebGLRenderer } from 'three';
import { AIRCRAFT } from './data/aircraft';
import { CARDS } from './data/aircraft/cards';
import { HOME_BASE } from './data/airfields';
import { FLARE, MISSILE } from './data/weapons';
import { Boot } from './hud/boot';
import { Chooser } from './hud/chooser';
import { ControlsList } from './hud/controls-list';
import { Clicks } from './audio/clicks';
import { BarrelSpin } from './audio/barrels';
import { Sound } from './audio/sound';
import { bearingTo, groundWarning, Hud, type HudFrame, KNOTS } from './hud/hud';
import { HUD_STYLES } from './hud/hud-styles';
import { KeySettings } from './hud/key-settings';
import { MapPage, type Mark } from './hud/map';
import { MAP_SIZE } from './render/map-picture';
import { useChart } from './render/page-parts';
import { planOf } from './hud/base-plan';
import { BASE_NAMES, element, Menu } from './hud/menu';
import { type MenuPage, onEscape } from './hud/pages';
import { keyName } from './input/bindings';
import { type Command, InputController } from './input/controller';
import { Logbook } from './input/logbook';
import { type BaseName, BASES, type DayTime, loadSettings, type Mode, placeOf, saveSettings } from './input/settings';
import { CameraRig, NECK, PLAIN_VIEW } from './render/cameras';
import { addDaylight, Environment } from './render/environment';
import { Apron } from './render/apron';
import { buildDelta, disposeJet, type JetModel, type JetPose, loadJetModel, showInside } from './render/models';
import { runLoop } from './render/pace';
import { Sight } from './hud/sight';
import { Seeker } from './hud/seeker';
import { JetVapour } from './render/vapour';
import { Missiles } from './render/missiles';
import { lookAt } from './render/crew';
import { Dive, DIVES } from './render/dive';
import { Patrol } from './render/patrol';
import { Jacks } from './render/surfaces';
import { roofOver, SunShade } from './render/sunshade';
import { Glide, SHOTS, SWING_TIME, TitleView } from './render/title';
import type { AircraftSpec } from './sim/aircraft';
import { middleOf, type Outpost, placeInArena, startAtBase, surfaceAt, timeToImpact } from './sim/airfield';
import { indicatedAirspeed } from './sim/atmosphere';
import { type Contact, readInstruments } from './render/readings';
import { type Cockpit, takeSeat } from './render/cockpits';
import { CombatEffects } from './render/combat';
import { Film, isWeak } from './render/film';
import { aimPoint, Combat, MOST_ROUNDS } from './sim/combat';
import { FixedClock } from './sim/clock';
import type { FlightInputs, FlightState, Spawn } from './sim/flight';
import { parkedHeight, steerAngle, tooFastForGear, wheelsBraked } from './sim/gear';
import { clamp, DEG, lerp, nlerpQuat } from './sim/math';
import { Simulation, STEP } from './sim/simulation';

const MAX_PIXEL_RATIO = 1.5;
/** Nearest thing drawn from the seat, m. */
const SEAT_NEAR = 0.03;
/** The pilot looks this far below the nose, so that the instruments are in sight, rad. */
const HEAD_BOW = 0.15;
/** The aiming circle shows when the enemy is this near, m. */
const GUN_REACH = 1400;
/** The barrels are driven until this long after the last round, s: several times the gap between two. */
const TRIGGER_GAP = 0.05;
/** Standing on its wheels, as on the apron. */
const PARKED: JetPose = {
  pitch: 0, roll: 0, yaw: 0, throttle: 0, afterburner: 0, speedBrake: 0, gear: 1, flaps: 0, compression: [0.05, 0.11, 0.11], steer: 0, rolled: 0, time: 0,
};

/** The longest step the main screen takes from one picture to the next, s. */
const SMOOTH_STEP = 1 / 30;
/** The main screen looks at the jet from one side for this long, s, before it cuts to another. */
const SHOT_TIME = 14;
/** Somebody who wants no motion sees the dive at this moment, s. */
const DIVE_STILL = 6;
/** Well above the land round each base, m. */
const HIGH_START: Record<BaseName, number> = { home: HOME_BASE.starts.air.position.y, mountain: 4000 };

const shuffled = <T>(things: readonly T[]): T[] => things.map((thing) => ({ thing, at: Math.random() })).sort((a, b) => a.at - b.at).map(({ thing }) => thing);

interface Rival {
  spec: AircraftSpec;
  model: JetModel;
}

function startGame(): void {
  const settings = loadSettings();
  const jetBy = (id: string): AircraftSpec => AIRCRAFT.find((a) => a.id === id) ?? AIRCRAFT[0]!;
  /** The jet being flown, or about to be. */
  let spec = jetBy(settings.jet);
  /** The chosen base when it is not the first one, and the middle of either. */
  const outpost = (): Outpost | null => (settings.base === 'mountain' ? HOME_BASE.others?.[0] ?? null : null);
  const baseMiddle = (): { x: number; z: number } => outpost() ?? middleOf(HOME_BASE.runways[0]);
  /** The starts that are in a shelter: there the canopy is open. The settings may say something else by the time of a respawn. */
  const sheltered = new WeakSet<Spawn>();
  /** Where a flight in this jet begins: with its squadron, or in the air. */
  const spawnFor = (jet: AircraftSpec): Spawn => {
    const place = placeOf(settings);
    if (place !== 'air') {
      const spawn = startAtBase(HOME_BASE, outpost(), jet.id, place);
      if (place === 'shelter') sheltered.add(spawn);
      return spawn;
    }
    const { x, z } = baseMiddle();
    return { ...HOME_BASE.starts.air, position: { x, y: HIGH_START[settings.base], z } };
  };
  let simulation = new Simulation(spec, spawnFor(spec), HOME_BASE);
  let standing = parkedHeight(spec);
  const clock = new FixedClock(STEP);

  const view = element<HTMLCanvasElement>('view');
  const renderer = new WebGLRenderer({
    canvas: view, antialias: false, reversedDepthBuffer: true, powerPreference: 'high-performance',
  });
  // One frame can take two passes.
  renderer.info.autoReset = false;
  settings.graphics ??= isWeak(renderer.getContext()) ? 'low' : 'high';
  const film = new Film(renderer, settings.graphics);
  const scene = new Scene();
  const environment = new Environment(renderer, scene, HOME_BASE);
  environment.graphics = settings.graphics;
  const apron = new Apron(scene);
  const title = new TitleView();
  /** From the seat, the jet is drawn over the world in a pass of its own, so that things near the eye are not cut off. */
  const seatScene = new Scene();
  const lightSeat = addDaylight(seatScene, true);
  seatScene.environmentIntensity = 0;
  let lit: DayTime | null = null;
  const setTime = (): void => {
    lit = settings.time;
    environment.setTime(settings.time);
    lightSeat(settings.time);
    seatScene.environment = scene.environment;
  };
  setTime();
  const rig = new CameraRig();
  rig.bow = HEAD_BOW;
  rig.ground = (x, z) => surfaceAt(HOME_BASE, x, z);
  const hud = new Hud(element<HTMLCanvasElement>('hud'));

  const controlsList = new ControlsList();
  const showKeys = (): void => {
    controlsList.fill(settings.keys);
    element('steer-key').textContent = keyName(settings.keys.mouseSteer[0]!).toLowerCase();
  };
  showKeys();
  controlsList.show(settings.showControls);
  /** The track key goes from the enemy to the runway to nothing. */
  const others = HOME_BASE.others ?? [];
  const landmarks = [...HOME_BASE.runways.map((r) => new Vector3(middleOf(r).x, 0, middleOf(r).z)), ...others.map((o) => new Vector3(o.x, o.height, o.z))];
  /** The runway being tracked: whichever was nearest when the key was pressed. */
  let landmark = landmarks[0]!;
  /** What the cockpit's screens can show: the runways, and the enemy while there is one. */
  const contacts: Contact[] = [...HOME_BASE.runways.map((runway) => ({ runway, turn: 0 })), ...others.map((o) => ({ runway: o.field.runways[0], turn: o.turn * DEG }))]
    .map(({ runway, turn }, i) => ({ kind: 'runway', position: landmarks[i]!, heading: turn, length: runway.maxZ - runway.minZ }));
  const sound = new Sound();
  const setVolume = (): void => sound.setVolume(settings.muted ? 0 : settings.volume);
  setVolume();
  let soundNote = -Infinity;
  let tracking: 'enemy' | 'runway' | null = null;
  /** The gun and the enemy. There is none until that jet has loaded. */
  let combat: Combat | null = null;
  let rival: Rival | null = null;
  const rivalPosition = new Vector3();
  /** How fast the barrels of both sides' guns turn, for the sound. */
  const [barrels, rivalBarrels] = [new BarrelSpin(), new BarrelSpin()];
  const effects = new CombatEffects(scene, environment.palette, (x, z) => surfaceAt(HOME_BASE, x, z), MOST_ROUNDS, MISSILE, 2 * FLARE.perBurst * (Math.ceil(FLARE.life / FLARE.wait) + 1), FLARE.life);
  const vapours = { me: new JetVapour(scene, environment.palette), foe: new JetVapour(scene, environment.palette) };
  const sunShade = new SunShade(renderer, (x, z) => surfaceAt(HOME_BASE, x, z), environment.scenery);
  const sunSpot = new Vector3();
  /** Draw the shade of the player's jet, and the enemy's, and the clouds, for a picture from this camera. */
  const castShade = (own: { spec: AircraftSpec; model: JetModel } | null, camera: PerspectiveCamera, enemy: Rival | null = null): void => {
    sunShade.update([own, enemy].map((jet) => {
      if (!jet) return null;
      const { position: at, quaternion: orientation } = jet.model.root;
      return { root: jet.model.root, position: at, orientation, span: jet.spec.wingSpan, covered: roofOver(HOME_BASE, at, new Vector3(0, 0, -1).applyQuaternion(orientation)) };
    }), environment.palette.uSun.value, camera, window.innerHeight);
    environment.drawClouds(camera);
    // The seat asks for the same shaders, but shows no reflections.
    seatScene.environment = scene.environment;
    // Under a roof less of the sky shows in the paint.
    scene.environmentIntensity = own ? 1 - 0.75 * roofOver(HOME_BASE, own.model.root.position, sunSpot.set(0, 0, -1).applyQuaternion(own.model.root.quaternion)) : 1;
    film.horizon(camera);
    film.sun = sunSpot.copy(camera.position).addScaledVector(environment.palette.uSun.value, 1000).applyMatrix4(camera.matrixWorldInverse).z < 0
      ? sunSpot.applyMatrix4(camera.projectionMatrix).multiplyScalar(0.5).addScalar(0.5).clone() : null;
  };
  const missiles = new Missiles(scene, MISSILE.count);
  void missiles.load();
  const seeker = new Seeker();
  const sight = new Sight();
  let paused = true;
  let started = false;
  /** The camera's way from the main screen to the flight, 0 to 1, or null. */
  let opening: number | null = null;
  /** The screen is going dark between two places. */
  let fading = false;
  let gearNote = { text: '', at: -Infinity };
  /** What moves the surfaces, the canopy and the wheels: of the player's jet, of the enemy's, and of the one behind the menu. */
  const jacks = new Jacks();
  const rivalJacks = new Jacks();
  const shownJacks = new Jacks();
  /** How long the crew on the main screen have been looking about, s. */
  let crewTime = 0;
  /** The place chosen on the map, or null. */
  let drop: Spawn | null = null;
  /** Where the next flight begins: on the map, with the squadron, or anywhere in the circle round the base. */
  const newSpawn = (jet = spec): Spawn => settings.mode === 'free' && settings.start === 'map' && drop ? drop : placeOf(settings) !== 'air' ? spawnFor(jet)
    : { ...HOME_BASE.starts.air, ...placeInArena(baseMiddle(), Math.random, HOME_BASE) };
  /** The base the flight began at. */
  let flownFrom = settings.base;
  const respawn = (): void => {
    if (settings.base !== flownFrom) {
      // To the other base, across half the map.
      startAt(newSpawn());
      return;
    }
    simulation.spawn = newSpawn();
    simulation.respawn();
  };
  const logbook = Logbook.load();
  const clicks = new Clicks(() => (settings.muted ? 0 : settings.volume));
  let showStats = false;
  const pause = (): void => {
    if (paused) return;
    paused = true;
    input.setActive(false);
    logbook.save();
    menu.show('pause');
  };
  const resume = (): void => {
    paused = false;
    started = true;
    sound.wake();
    menu.hide();
    input.setActive(true);
    // The player went to another window while the jet was loading or the screen was changing.
    if (!document.hasFocus()) pause();
  };

  interface Jet { spec: AircraftSpec; model: JetModel; whole: boolean }
  /** The jet in the flight, and the one on the apron. They can be the same one. */
  let flown: Jet | null = null;
  let shown: Jet | null = null;
  /** Counts choices, so that a slow load can tell it is no longer wanted. */
  let choices = 0;
  /** The jet picked for the apron, loaded or still loading. */
  let wanted: AircraftSpec | null = null;
  let flyWhenLoaded = false;
  const putAway = (): void => {
    apron.show(null);
    if (shown && shown !== flown) {
      shown.model.root.removeFromParent();
      disposeJet(shown.model);
    }
    shown = null;
  };
  /** Draw all of it once, so that it is on the graphics card. The next frame covers it before it can be seen. */
  const drawOnce = (thing: Object3D): void => {
    const cull = (on: boolean): void => thing.traverse((object) => { object.frustumCulled = on; });
    cull(false);
    seatScene.add(thing);
    renderer.render(seatScene, rig.camera);
    thing.removeFromParent();
    cull(true);
  };
  /** The same for a whole jet while the game goes on: a few parts at a time, a moment apart. */
  const drawSlowly = async (thing: Object3D): Promise<void> => {
    const parts: Object3D[] = [];
    thing.traverse((object) => { if (object instanceof Mesh) parts.push(object); });
    const masks = parts.map(({ layers }) => layers.mask);
    for (const { layers } of parts) layers.mask = 0;
    for (let i = 0; i < parts.length; i += 5) {
      const some = parts.slice(i, i + 5);
      some.forEach((part, k) => { part.layers.mask = masks[i + k]!; });
      drawOnce(thing);
      for (const { layers } of some) layers.mask = 0;
      await new Promise((done) => { setTimeout(done, 12); });
    }
    parts.forEach((part, i) => { part.layers.mask = masks[i]!; });
  };
  /** Send a jet's pictures to the graphics card one at a time, a frame apart, so that a flight going on does not stutter. */
  const sendSlowly = async (thing: Object3D): Promise<void> => {
    const pictures = new Set<Texture>();
    thing.traverse((object) => {
      if (!(object instanceof Mesh)) return;
      for (const material of [object.material].flat() as Material[]) {
        for (const value of Object.values(material)) if (value instanceof Texture) pictures.add(value);
      }
    });
    for (const picture of pictures) {
      renderer.initTexture(picture);
      await new Promise((done) => { setTimeout(done, 30); });
    }
  };
  /** Send a cockpit to the graphics card early, so that the first look inside does not stutter. */
  const prepare = async ({ view, inside, instruments }: Cockpit): Promise<void> => {
    if (inside) inside.visible = true;
    instruments?.draw(readInstruments(simulation.flight, { throttle: 0, maxG: spec.limits.maxG, parkedHeight: standing, contacts }), 0);
    await renderer.compileAsync(view, rig.camera, seatScene);
    drawOnce(view);
    if (inside) inside.visible = false;
  };
  /**
   * The jet on the main screen stands exactly where a flight from the ground starts, so the camera can go straight on into it.
   * For a start in the air it circles the first base, or dives between the peaks round the other, and the flight starts wherever that has taken it.
   */
  const ramp = { position: new Vector3(0, 2, 0), orientation: new Quaternion(), heading: 0 };
  const patrol = new Patrol(landmarks[0]!, HOME_BASE.starts.air.position.y, HOME_BASE.starts.air.airspeed);
  const dive = new Dive(spec);
  // Somewhere else on its circle each time.
  patrol.heading = Math.random() * 2 * Math.PI;
  patrol.step(0, 0);
  let parked = placeOf(settings);
  let base = settings.base;
  let aloft = parked === 'air';
  /** The jet on show is in a dive, and which one of them, or which comes next. */
  let [diving, run] = [false, Math.floor(Math.random() * DIVES.length)];
  const beginDive = (next: AircraftSpec): void => {
    diving = true;
    vapours.me.clear();
    dive.begin(next, DIVES[run]!, stillness.matches ? DIVE_STILL : 0);
  };
  /** Which way the main screen looks at the jet, and for how long it has. */
  let [shot, shotAge] = [0, 0];
  /** The place the main screen shows, or is about to. */
  const titleSpot = (): Vector3 => {
    if (placeOf(settings) === 'air') {
      if (settings.base === 'home') return patrol.position.clone();
      const { x, y, z } = DIVES[run]!;
      return new Vector3(x, y, z);
    }
    const { x, y, z } = spawnFor((shown ?? { spec }).spec).position;
    return new Vector3(x, y + 3, z);
  };
  /** The land round the first airbase, where the jets are chosen, worked out before the first picture, and round the other if a flight begins there. */
  const landReady = environment.begin(new Vector3(0, 30, -1500)).then(() => (settings.base === 'home' ? undefined : environment.prepare(titleSpot())));
  /** Made while the jet is still on its way, so that nobody waits longer for it. */
  const shadeReady = landReady.then(() => sunShade.prepare(() => renderer.compileAsync(scene, rig.camera)));
  const boot = new Boot(landReady);
  const setScene = (): void => {
    parked = placeOf(settings);
    if (base !== settings.base) shot = shotAge = 0;
    base = settings.base;
    aloft = parked === 'air';
    if (!aloft || base === 'home') diving = false;
    if (!shown) return;
    apron.show(null);
    const squadron = (outpost()?.field ?? HOME_BASE).squadrons.find((q) => q.jets.includes(shown!.spec.id))?.name;
    menu.stand(`${squadron ? `${squadron}, ` : ''}${BASE_NAMES[base].toLowerCase()}`);
    const { flight, spawn } = new Simulation(shown.spec, spawnFor(shown.spec), HOME_BASE);
    if (aloft) {
      patrol.alpha = flight.alpha;
      patrol.step(0, 0);
      // Asked again when the player flies: then the dive goes on.
      if (base === 'mountain' && !diving) beginDive(shown.spec);
    } else {
      ramp.position.copy(flight.position);
      ramp.orientation.copy(flight.orientation);
      ramp.heading = spawn.heading;
    }
    const { root } = shown.model;
    // A jet in its shelter waits with its canopy open, as the flight then starts.
    shownJacks.reset(parked === 'shelter');
    const [nose, left, right] = flight.wheels;
    shown.model.update({
      ...PARKED, throttle: spawn.throttle, gear: flight.gear, flaps: flight.flaps, compression: [nose!.compression, left!.compression, right!.compression],
      moving: shownJacks.moving,
    });
    const { position: at, orientation: facing } = diving ? dive : aloft ? patrol : ramp;
    root.position.copy(at);
    root.quaternion.copy(facing);
    scene.add(root);
  };
  /** From one starting place to another on the main screen: only the picture changes, and the menu stays in use. */
  const moveScene = (): void => {
    if (flown || chooser.open || (parked === placeOf(settings) && base === settings.base)) return;
    dim(setScene);
  };
  /** What to change as soon as the picture as it is has been kept. The kept one lies over the new one and melts away. */
  let changes: (() => void)[] = [];
  /** The kept picture stays whole until this is false: the next one is not ready. */
  let holding = false;
  const last = element<HTMLCanvasElement>('last');
  let melting = 0;
  const melt = (): void => {
    holding = false;
    last.classList.add('going');
    clearTimeout(melting);
    melting = window.setTimeout(() => { last.hidden = true; }, 700);
  };
  const dissolve = (change: () => void): void => { changes.push(change); };
  /** After each picture. Only then can it be copied. */
  const drawn = (): void => {
    if (!changes.length) return;
    const now = changes;
    changes = [];
    clearTimeout(melting);
    [last.width, last.height] = [view.width, view.height];
    last.getContext('2d')!.drawImage(view, 0, 0);
    last.classList.remove('going');
    last.hidden = holding = false;
    for (const change of now) change();
    // The first new picture is under it before it goes.
    if (!holding) requestAnimationFrame(() => requestAnimationFrame(() => { if (!holding) melt(); }));
  };
  /** Wait for the land where the main screen's picture goes next, and let it melt into the new one. The old one goes on until then. The last call wins. */
  let dims = 0;
  /** The picture is on its way to another place, and the player has asked to fly from there. */
  let [dimmed, flyAfter] = [false, false];
  const dim = (change: () => void): void => {
    const turn = ++dims;
    dimmed = true;
    void (async () => {
      if (!flown) await environment.prepare(titleSpot());
      if (turn !== dims) return;
      const go = (): void => {
        if (turn !== dims) return;
        if (!flown && !chooser.open && opening === null) change();
        dimmed = false;
        if (flyAfter && !chooser.open && !map.open) fly();
        flyAfter = false;
      };
      if (!holding) return dissolve(go);
      go();
      requestAnimationFrame(() => requestAnimationFrame(melt));
    })();
  };
  /** Look at the jet from another side. */
  const cutTo = (next: number): void => {
    shotAge = 0;
    if (diving) run = (run + 1) % DIVES.length;
    dim(() => {
      shot = next;
      if (diving && shown) beginDive(shown.spec);
    });
  };
  let warmed = false;
  /** Do behind the loading bar what would stop the picture for a moment later: open the sound device, and build the shaders of everything out of view. */
  const warm = async (): Promise<void> => {
    if (warmed) return;
    warmed = true;
    await renderer.compileAsync(scene, rig.camera);
    await shadeReady;
    for (const program of renderer.info.programs ?? []) {
      // The browser finishes each only when it is first asked about it.
      program.getUniforms();
      await new Promise((done) => { setTimeout(done, 0); });
    }
    clicks.prepare();
    sound.prepare();
  };
  const present = (next: Jet): void => {
    shown = next;
    boot.finish();
    shot = shotAge = 0;
    diving = false;
    next.model.update(PARKED);
    takeSeat(next.model.cockpit, false);
    if (chooser.open) apron.show(next.model.root, parkedHeight(next.spec));
    else {
      setScene();
      if (settings.mode !== 'free') void readyRival();
    }
    if (next.whole) {
      chooser.ready();
      menu.ready(next.spec.name);
    } else {
      chooser.failed();
      menu.failed(next.spec.name);
    }
  };
  const loading = (done: number | null): void => {
    chooser.loading(done, flyWhenLoaded);
    menu.loading((wanted ?? spec).name, done, flyWhenLoaded);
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
    loading(0);
    const wheels = next.gear.wheels.map((w) => w.position);
    let model: JetModel;
    let whole = true;
    try {
      model = await loadJetModel(next.model, wheels, next.hudGlass, (done) => {
        if (choice === choices) loading(done);
        boot.reach(0.1 + 0.5 * (done ?? 0));
      });
      // Ready its shaders first, so that neither the apron nor the take-off stutters.
      if (choice === choices) await renderer.compileAsync(model.root, apron.camera, scene);
      boot.reach(0.7);
      if (choice === choices) await prepare(model.cockpit);
      boot.reach(0.78);
      await landReady;
      boot.reach(0.85);
      await warm();
      drawMap();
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
    dissolve(() => {
      flown?.model.root.removeFromParent();
      chooser.show((wanted ?? spec).id);
      if (!wanted) void pick(spec.id);
      else if (shown) present(shown);
    });
  };
  /** Go dark, change place, and come back. */
  const fade = (change: () => void, before?: () => Promise<void>): void => {
    const veil = element('fade');
    fading = document.body.inert = true;
    veil.classList.add('dark');
    setTimeout(async () => {
      await before?.();
      fading = document.body.inert = false;
      change();
      veil.classList.remove('dark');
    }, 240);
  };
  const endCombat = (): void => {
    combat = null;
    effects.clear();
    rival?.model.root.removeFromParent();
    // The next flight meets another jet.
    rival = anotherRival();
  };
  /** The enemies' jets, each loaded once and kept: together they take about 160 MB on the graphics card, and no fight waits for one. */
  const hangar: Rival[] = [];
  let filling: Promise<void> | null = null;
  const loadRival = async (next: AircraftSpec): Promise<void> => {
    const wheels = next.gear.wheels.map((w) => w.position);
    let model: JetModel;
    try {
      model = await loadJetModel(next.model, wheels, next.hudGlass, () => undefined, 12);
      takeSeat(model.cockpit, false);
      // Nobody ever sits in it. The picture of its panel alone is 13 MB, and sending it held up the game for 50 ms.
      model.cockpit.inside?.removeFromParent();
      await sendSlowly(model.root);
      await renderer.compileAsync(model.root, rig.camera, scene);
      await drawSlowly(model.root);
    } catch (error) {
      console.warn(`Could not load the enemy's jet.`, error);
      model = buildDelta(wheels);
    }
    hangar.push({ spec: next, model });
  };
  /**
   * Have the enemies' jets ready, in any order, the player's own type too. This begins on the main screen, so that neither the way into the flight
   * nor its start stutters. Done when the first one is there.
   */
  const readyRival = (): Promise<void> => filling ??= (() => {
    const [first, ...others] = shuffled(AIRCRAFT);
    const ready = loadRival(first!).then(() => { rival ??= hangar[0]!; });
    void others.reduce((before, next) => before.then(() => loadRival(next)), ready);
    return ready;
  })();
  /** Any jet that is ready but the one just met. The choice is made here, because the simulation itself holds no chance. */
  const anotherRival = (): Rival | null => shuffled(hangar.filter((r) => r !== rival))[0] ?? rival;
  /** When the fight has brought in a fresh enemy, show its jet and choose the one after it. */
  const changeRival = (): void => {
    if (!combat || !rival) return;
    const { spec: type } = combat.enemy;
    if (type !== rival.spec) {
      rival.model.root.removeFromParent();
      rival = hangar.find((r) => r.spec === type)!;
      combat.next = null;
    }
    combat.next ??= shuffled(hangar.filter((r) => r !== rival))[0]?.spec ?? null;
  };
  /** Bring in the enemy, unless this is a free flight. The player never waits for it. */
  const meetRival = async (): Promise<void> => {
    if (settings.mode === 'free') return;
    const own = simulation;
    await readyRival();
    // The player has gone back to the main screen meanwhile, flies another jet or has changed the mode, or this was asked for twice.
    if (simulation !== own || !flown || !rival || combat || modeNow() === 'free') return;
    combat = new Combat(simulation, rival.spec, settings.enemy, MISSILE, Math.random() * 2 ** 32, FLARE);
  };
  const modeNow = (): Mode => settings.mode;
  /** The player has picked a mode, on the main screen or in the middle of a flight. */
  const setMode = (): void => {
    if (settings.mode === 'free') {
      if (combat) endCombat();
      if (tracking === 'enemy') tracking = null;
    } else if (flown) {
      if (!combat) void meetRival();
    } else if (shown) void readyRival();
  };
  /** Make the jet on show the one being flown. */
  const launch = (next: Jet, spawn = spawnFor(next.spec)): void => {
    apron.show(null);
    shown = wanted = null;
    chooser.hide();
    menu.hide();
    if (next !== flown) {
      flownFrom = settings.base;
      if (flown) {
        flown.model.root.removeFromParent();
        flown.model.cockpit.view.removeFromParent();
        disposeJet(flown.model);
      }
      flown = next;
      spec = next.spec;
      standing = parkedHeight(spec);
      simulation = new Simulation(spec, spawn, HOME_BASE);
      lastSpawn = 0;
      settings.jet = spec.id;
      saveSettings(settings);
      endCombat();
      void meetRival();
    }
    rig.eye.copy(next.model.cockpit.eye);
    scene.add(next.model.root);
  };
  /** Fly the jet on show, now or as soon as it has loaded. */
  const fly = (): void => {
    if (!shown) {
      flyWhenLoaded = true;
      loading(null);
      return;
    }
    if (dimmed && !flown && !chooser.open) {
      flyAfter = true;
      return;
    }
    const next = shown;
    if (next === flown) {
      launch(next);
      resume();
    } else if (settings.mode === 'free' && settings.start === 'map' && drop) {
      startAt(drop);
    } else if (!flown && !chooser.open && rig.mode === 'chase' && !stillness.matches) {
      setScene();
      sound.wake();
      launch(next);
      opening = 0;
      document.body.classList.add('opening');
    } else {
      const spawn = newSpawn(next.spec);
      const { x, y, z } = spawn.position;
      fade(() => {
        launch(next, spawn);
        resume();
      }, () => environment.prepare(new Vector3(x, y, z)));
    }
  };
  /** Begin at a place on the map, once the land there is ready to be seen. */
  const startAt = (spawn: Spawn): void => {
    const { x, y, z } = spawn.position;
    fade(() => {
      if (shown) launch(shown, spawn);
      menu.hide();
      flownFrom = settings.base;
      simulation.spawn = spawn;
      simulation.respawn();
      resume();
    }, () => environment.prepare(new Vector3(x, y, z)));
  };
  /** What the Rafale's middle screen shows. */
  let screenPicture: 'map' | 'radar' = 'map';
  let mapAsked = false;
  const drawMap = (): void => {
    if (mapAsked) return;
    mapAsked = true;
    useChart(map.picture);
    environment.drawMap(MAP_SIZE, (from, pixels) => map.fill(from, pixels));
  };
  /** The map was opened from a flight, with its key, and not from the menu. */
  let fromFlight = false;
  let mapFrom: MenuPage = 'main';
  const openMap = (): void => {
    drawMap();
    fromFlight = !paused;
    mapFrom = menu.page ?? 'main';
    paused = true;
    input.setActive(false);
    menu.hide();
    const marks: Mark[] = [];
    if (flown) {
      const nose = new Vector3(0, 0, -1).applyQuaternion(flown.model.root.quaternion);
      const mark = (kind: Mark['kind'], { position: { x, z }, velocity }: FlightState): Mark => ({ kind, x, z, heading: Math.atan2(velocity.x, -velocity.z) });
      if (combat && !combat.enemy.flight.crashed) marks.push(mark('enemy', combat.enemy.flight));
      marks.push(simulation.flight.airspeed > 1 ? mark('me', simulation.flight) : { ...mark('me', simulation.flight), heading: Math.atan2(nose.x, -nose.z) });
    }
    map.show(marks, settings.mode === 'free');
  };
  const closeMap = (): void => {
    map.hide();
    if (settings.start === 'map' && !drop) settings.start = 'air';
    if (fromFlight) resume();
    else menu.show(started ? 'pause' : 'title', mapFrom);
  };
  const map = new MapPage(HOME_BASE, {
    back: closeMap,
    drop: ({ spawn }) => {
      drop = spawn;
      settings.start = 'map';
      map.hide();
      menu.show(started ? 'pause' : 'title');
      if (flown) startAt(spawn);
      else fly();
    },
  });
  // Its own key closes it too. This comes before the game's own keys, which would open it again.
  window.addEventListener('keydown', (e) => {
    if (!map.open || e.repeat || !settings.keys.map.includes(e.code)) return;
    e.stopImmediatePropagation();
    closeMap();
  });
  const stillness = window.matchMedia('(prefers-reduced-motion: reduce)');
  const endOpening = (): void => {
    opening = null;
    document.body.classList.remove('opening');
    if (aloft) {
      const { position: { x, y, z }, heading, airspeed } = diving ? dive : patrol;
      simulation.spawn = { ...HOME_BASE.starts.air, position: { x, y, z }, heading, airspeed };
      simulation.respawn();
    }
    resume();
  };
  const skip = (e: Event): void => {
    if (opening === null || (e instanceof KeyboardEvent && e.repeat)) return;
    e.preventDefault();
    e.stopPropagation();
    opening = 1;
  };
  window.addEventListener('keydown', skip, true);
  window.addEventListener('mousedown', skip, true);
  /** Leave the choosing page. A flight stays as it was; on the main screen, the picked jet is the one to fly. */
  const back = (): void => dissolve(() => {
    chooser.hide();
    if (flown) {
      choices++;
      wanted = null;
      flyWhenLoaded = false;
      putAway();
      scene.add(flown.model.root);
    } else {
      flyWhenLoaded = false;
      const next = shown;
      if (next) {
        // The hangars stay in the picture until the land at the start is there.
        holding = true;
        dim(() => present(next));
      }
    }
    menu.show(started ? 'pause' : 'title');
  });
  /** Give up the flight for the main screen. */
  const leave = (): void => fade(() => {
    const jet = flown!;
    logbook.save();
    flown = null;
    endCombat();
    started = false;
    wanted = jet.spec;
    jet.model.cockpit.view.removeFromParent();
    menu.show('title');
    present(jet);
  }, () => environment.prepare(titleSpot()));
  /** The gear's limit as the display would show it at this height: thin air lets it go faster. */
  const gearKnots = (): number => {
    const { airspeed, position } = simulation.flight;
    return Math.round((spec.gear.maxSpeed * KNOTS * airspeed) / Math.max(1, indicatedAirspeed(airspeed, position.y)) / 10) * 10;
  };
  const commands: Record<Command, () => void> = {
    camera: () => rig.toggle(),
    track: () => {
      tracking = tracking === null && combat ? 'enemy' : tracking === 'runway' ? null : 'runway';
      const { x, z } = simulation.flight.position;
      const far = (m: Vector3): number => Math.hypot(m.x - x, m.z - z);
      landmark = landmarks.reduce((best, m) => (far(m) < far(best) ? m : best));
    },
    map: openMap,
    screen: () => { screenPicture = screenPicture === 'map' ? 'radar' : 'map'; },
    recentre: () => input.mouse.recentre(),
    respawn,
    gear: () => {
      // Like the real handle, it locks with weight on the wheels.
      const { flight } = simulation;
      if (flight.onGround) gearNote = { text: 'GEAR LOCKED ON THE GROUND', at: flight.time };
      else if (!input.gear && tooFastForGear(flight, spec)) gearNote = { text: `TOO FAST FOR GEAR: SLOW TO ${gearKnots()} KNOTS`, at: flight.time };
      else input.gear = !input.gear;
    },
    controls: () => {
      settings.showControls = !settings.showControls;
      controlsList.show(settings.showControls);
      saveSettings(settings);
    },
    sound: () => {
      settings.muted = !settings.muted;
      soundNote = simulation.flight.time;
      setVolume();
      saveSettings(settings);
    },
    stats: () => { showStats = !showStats; },
    pause: () => {
      const step = onEscape({ opening: opening !== null || fading, choosing: chooser.open, map: map.open, page: menu.page, started });
      if (step === 'leave-map') closeMap();
      if (step === 'leave-chooser') back();
      else if (step === 'main-page') menu.turnTo('main');
      else if (step === 'pause') pause();
      else if (step === 'resume') resume();
    },
    mouse: () => {
      settings.mouseStick = !settings.mouseStick;
      input.mouse.release();
      input.syncCapture();
      saveSettings(settings);
    },
  };
  const input = new InputController(view, settings, (command) => commands[command](), pause);
  const menu = new Menu(settings, {
    go: () => (started ? resume() : fly()),
    restart: () => {
      const far = settings.base !== flownFrom;
      respawn();
      if (!far) resume();
    },
    choose,
    map: openMap,
    leave,
    retry: () => void pick((wanted ?? spec).id),
    change: () => {
      // Another way to start forgets the place on the map; choosing the map opens it.
      if (settings.start !== 'map') drop = null;
      else if (!drop && !map.open) openMap();
      moveScene();
      if (settings.time !== lit) dissolve(setTime);
      if (settings.graphics && settings.graphics !== film.graphics) film.graphics = environment.graphics = settings.graphics;
      setVolume();
      setMode();
      // Practice begins in the air, also after a crash in a flight that began on the ground.
      if (flown && settings.base === flownFrom) simulation.spawn = newSpawn();
      combat?.setLevel(settings.enemy);
      saveSettings(settings);
    },
    turned: (page) => {
      if (page === 'keys') keySettings.open();
      else keySettings.close();
      if (page === 'log') writeLog();
    },
    clearLog: () => {
      logbook.clear();
      menu.turnTo('log');
    },
    sound: (kind) => clicks.play(kind),
  });
  const writeLog = (): void => menu.writeLog(logbook.log, CARDS.map(({ id }) => ({ id, name: jetBy(id).name })));
  // The plan of each base on its card, from the base's own file.
  [HOME_BASE, ...others.map((o) => o.field)].forEach((field, i) => element('bases').querySelector(`[value="${BASES[i]}"] + .face`)?.prepend(planOf(field)));
  const chooser = new Chooser(
    CARDS.map((card) => ({ card, spec: jetBy(card.id) })), {
      pick: (id) => void pick(id), fly, back, drag: (across, down) => apron.drag(across, down), scroll: (direction) => apron.scroll(direction),
    },
  );
  const keySettings = new KeySettings(settings, () => {
    showKeys();
    saveSettings(settings);
  }, () => {
    clicks.play('back');
    menu.turnTo('settings');
  });
  // Only when another window is really in front: the browser sends this for less.
  window.addEventListener('blur', () => setTimeout(() => { if (!document.hasFocus()) pause(); }, 0));
  window.addEventListener('pagehide', () => logbook.save());
  menu.show('title');
  // The last choice starts loading behind the menu.
  void pick(spec.id);

  const resize = (): void => {
    const ratio = Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO);
    renderer.setPixelRatio(ratio);
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    film.resize();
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
  let flights = 0;
  let [turning, lastCourse] = [0, 0];
  let smoothedFrame = 1 / 60;
  /** Where the menu's panel ends, in pixels. */
  const stage = new Glide();

  /** The nearest of the enemy's missiles that is after the player, or null. */
  const nearestMissile = ({ missiles: flying }: Combat['theirs'], from: Vector3): { position: { x: number; y: number; z: number }; distance: number } | null =>
    flying.filter((m) => m.live && m.homing).map(({ position }) => ({ position, distance: from.distanceTo(position as Vector3) })).sort((a, b) => a.distance - b.distance)[0] ?? null;

  /** What the display needs to know about the fight. */
  const gunFrame = ({ enemy, me, foe, kills, chased, warning, theirs, lock, missilesLeft, sinceRefused, myFlares }: Combat, from: Vector3, facing: Quaternion): HudFrame['gun'] => {
    const { crashed, crashReason } = enemy.flight;
    const distance = rivalPosition.distanceTo(from);
    const drawn = (point: { x: number; y: number; z: number }): { circle: Vector3; nose: Vector3 } => {
      const circle = new Vector3(point.x, point.y, point.z).sub(simulation.flight.position).add(from);
      return { circle, nose: new Vector3(0, 0, -circle.distanceTo(from)).applyQuaternion(facing).add(from) };
    };
    const near = nearestMissile(theirs, from);
    const aim = !crashed && distance < GUN_REACH ? drawn(aimPoint(simulation.flight, enemy.flight).point) : null;
    return {
      ammo: me.ammo, sinceShot: me.sinceShot, sinceHit: foe.sinceHurt, sinceHurt: me.sinceHurt, health: me.health, chased, kills, aim, warning,
      incoming: near?.distance ?? Infinity, from: near ? bearingTo(from, facing, near.position) : 0,
      missiles: { left: missilesLeft, locked: lock.locked, square: seeker.shown ? seeker.at : null, key: keyName(settings.keys.missile[0]!).toUpperCase(), sinceRefused },
      flares: { left: myFlares?.left ?? 0, key: keyName(settings.keys.flares[0]!).toUpperCase(), sinceBurst: myFlares?.sinceBurst ?? Infinity, sinceRefused: myFlares?.sinceRefused ?? Infinity },
      down: crashed && crashReason === 'SHOT DOWN',
      enemy: crashed ? null : { name: enemy.spec.name, position: rivalPosition, distance, health: foe.health },
    };
  };

  /** Where a jet's gun opens, as the jet is drawn. */
  const muzzleOf = ({ gunPort }: AircraftSpec, at: Vector3, facing: Quaternion): Vector3 => new Vector3(...gunPort).applyQuaternion(facing).add(at);

  const draw = (now: number): void => {
    const elapsed = Math.max(0, (now - lastTime) / 1000);
    lastTime = now;
    smoothedFrame += (elapsed - smoothedFrame) * 0.05;
    const dt = paused ? 0 : Math.min(elapsed, 0.1);
    if (paused) sound.hush();

    if (!paused) {
      // A new flight must not begin with the last one's throttle and gear.
      if (simulation.spawnCount !== lastSpawn) input.reset(simulation.spawn.throttle, simulation.flight.gear > 0);
      controls = input.read(dt);
      simulation.body.on = settings.gEffects;
      for (let n = clock.advance(elapsed); n > 0; n--) {
        simulation.step(controls);
        combat?.step(input.firing, input.homing, input.flaring);
      }
      // The simulation has begun to raise it, so the handle goes up too: it must not come down again by itself.
      if (simulation.spawnCount === lastSpawn && input.gear && tooFastForGear(simulation.flight, spec)) {
        input.gear = false;
        gearNote = { text: `GEAR RAISED: ABOVE ${gearKnots()} KNOTS`, at: simulation.flight.time };
      }
    }
    for (const vapour of Object.values(vapours)) vapour.hide();
    const { innerWidth: width, innerHeight: height } = window;
    if (chooser.open) {
      apron.update(chooser.stage.getBoundingClientRect(), width, height);
      environment.update(apron.camera.position);
      renderer.info.reset();
      castShade(shown, apron.camera);
      renderer.render(scene, apron.camera);
      film.show();
      drawn();
      return;
    }
    // A late picture moves the main screen's jet and camera on by no more than a short step: better a little slower than a jerk.
    const step = Math.min(elapsed, SMOOTH_STEP);
    if (opening !== null) {
      opening += step / SWING_TIME[diving ? 'dive' : parked === 'shelter' && base === 'mountain' ? 'shelter' : 'open'];
      if (aloft) (diving ? dive : patrol).step(step, opening);
      if (opening >= 1) endOpening();
    }
    if (!flown || opening !== null) {
      const swing = opening ?? 0;
      const still = stillness.matches ? 0 : step;
      if (aloft && opening === null) (diving ? dive : patrol).step(still, 0);
      const { position: at, orientation: facing } = diving ? dive : aloft ? patrol : ramp;
      const next = flown ?? shown;
      const root = next?.model.root;
      missiles.hang(root && settings.mode !== 'free' ? root : null, next?.spec ?? spec, MISSILE.count);
      root?.position.copy(at);
      root?.quaternion.copy(facing);
      rig.snap(facing);
      rig.update({
        position: at, orientation: facing, velocity: { x: 0, y: 0, z: 0 }, buffet: 0,
        ...(aloft ? { airspeed: (diving ? dive : patrol).airspeed, alpha: (diving ? dive : patrol).alpha, gear: 0 } : { airspeed: 0, alpha: 0, gear: 1 }),
      }, PLAIN_VIEW, 0);
      const shots = SHOTS[aloft ? 'air' : parked === 'shelter' ? 'shelter' : 'runway'];
      shotAge += still;
      // Not while the player is on another page, looking at what they have changed.
      if (diving ? dive.done && !dimmed && opening === null : shotAge > SHOT_TIME && opening === null && menu.page === 'main' && shown) cutTo((shot + 1) % shots.length);
      // The jet stands clear of the tiles, and glides over when another page opens.
      if (opening === null && menu.page) stage.to(menu.stage, step);
      title.update(still, at, rig.camera, swing, stage.now, width, height, diving ? dive.heading : aloft ? patrol.heading : ramp.heading, {
        shot: diving ? dive.shot : shots[shot % shots.length]!, ground: aloft ? 0 : surfaceAt(HOME_BASE, at.x, at.z), aloft, walled: parked === 'shelter' && base === 'mountain',
      });
      if (next && !diving && step > 0) {
        crewTime += step;
        next.model.cockpit.moveCrew?.({ ...PARKED, throttle: aloft ? 0.6 : 0, time: crewTime, crew: { look: null, g: 1, roll: 0, dt: still } });
      }
      if (diving && next) {
        const { g, effort, time, mach, airspeed, alpha } = dive;
        const pitch = clamp((g - 1) / 9, 0, 1);
        const moving = shownJacks.step({ pitch, roll: 0, yaw: 0, throttle: 1 }, { airspeed, mach, alpha, onGround: false, gear: 0, position: at }, step);
        next.model.update({ ...PARKED, throttle: 1, afterburner: effort, pitch, gear: 0, compression: [0, 0, 0], time, moving, crew: { look: null, g, roll: 0, dt: step } });
        // Real cloud, as in the flight: from the G, the speed and the air of this dive.
        vapours.me.update(next.spec, { g, mach, airspeed, alpha, time, crashed: false, position: at }, at, facing, scene, title.camera.position, step);
      }
      environment.update(title.camera.position);
      renderer.info.reset();
      castShade(next ?? null, title.camera);
      renderer.render(scene, title.camera);
      film.show();
      drawn();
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
      gearNote.at = soundNote = -Infinity;
      rig.snap(orientation);
      jacks.reset(sheltered.has(simulation.spawn));
      // After being shot down, somewhere else. Another base waits for a restart, which has its land ready.
      if (settings.base === flownFrom) simulation.spawn = newSpawn();
      flights++;
    }
    if (!paused) {
      logbook.step(dt, {
        jet: spec.id, flight: flights, onGround: flight.onGround, crashed: flight.crashed, shotDown: flight.crashReason === 'SHOT DOWN',
        airspeed: flight.airspeed, mach: flight.mach, g: flight.g, height: flight.position.y, kills: combat?.kills ?? 0,
      });
    }

    const events = combat?.events.splice(0) ?? [];
    changeRival();
    const foe = combat && rival && combat.enemy.flight;
    if (!paused) {
      barrels.update(!flight.crashed && (combat?.me.sinceShot ?? Infinity) < TRIGGER_GAP, dt);
      rivalBarrels.update(!!foe && !foe.crashed && combat!.foe.sinceShot < TRIGGER_GAP, dt);
    }
    if (combat && rival && foe) {
      const { enemy } = combat;
      const { root } = rival.model;
      const [a, b] = [enemy.previousPosition, foe.position];
      rivalPosition.set(lerp(a.x, b.x, t), lerp(a.y, b.y, t), lerp(a.z, b.z, t));
      root.position.copy(rivalPosition);
      nlerpQuat(root.quaternion, enemy.previousOrientation, foe.orientation, t);
      root.visible = !foe.crashed;
      showInside(rival.model, rig.camera.position.distanceTo(rivalPosition));
      if (root.parent !== scene) scene.add(root);
      rival.model.update({
        ...PARKED, ...(enemy.hands ?? {}), afterburner: foe.afterburner, gear: 0, compression: [0, 0, 0], time: foe.time,
        speedBrake: foe.speedBrake, flaps: foe.flaps, moving: rivalJacks.step(enemy.hands ?? PARKED, foe, paused || foe.crashed ? 0 : dt),
        // It keeps its eyes on the player.
        crew: { look: lookAt(rivalPosition, root.quaternion, position), g: foe.g, roll: -foe.rates.z, dt },
      });
      const nose = new Vector3(0, 0, -1).applyQuaternion(root.quaternion);
      contacts.length = landmarks.length;
      if (!foe.crashed) contacts.push({ kind: 'enemy', position: rivalPosition, heading: Math.atan2(nose.x, -nose.z) });
      for (const m of combat.theirs.missiles) if (m.live && m.homing) contacts.push({ kind: 'missile', position: m.position, heading: 0 });
      effects.update(combat, events, (1 - t) * STEP, dt, [
        ...(!foe.crashed && combat.foe.health <= 50 ? [{ from: foe, position: rivalPosition, velocity: foe.velocity }] : []), ...(!flight.crashed && combat.me.health <= 50 ? [{ from: flight, position, velocity: flight.velocity }] : []),
      ], [
        { position: muzzleOf(spec, position, orientation), facing: orientation, sinceShot: flight.crashed ? Infinity : combat.me.sinceShot },
        { position: muzzleOf(enemy.spec, rivalPosition, root.quaternion), facing: root.quaternion, sinceShot: foe.crashed ? Infinity : combat.foe.sinceShot },
      ], rig.camera.quaternion, environment.palette.uNight.value);
    } else contacts.length = landmarks.length;
    const target = tracking === 'runway' ? landmark : tracking === 'enemy' && foe ? rivalPosition : null;

    const alphaDeg = Math.abs(flight.alpha) / DEG;
    const buffet = flight.crashed ? 0
      : clamp((alphaDeg - spec.limits.relaxedAlpha) / (spec.limits.maxAlpha - spec.limits.relaxedAlpha), 0, 1);
    const { look } = input;
    look.reach = rig.mode === 'cockpit' ? NECK : Infinity;
    rig.update({
      position, orientation, velocity: flight.velocity, airspeed: flight.airspeed, alpha: flight.alpha, gear: flight.gear, buffet: paused ? 0 : buffet,
    }, { yaw: look.yaw, pitch: look.pitch, zoom: look.zoom, behind: input.lookBehind, target }, dt);
    if (combat && rival && foe) vapours.foe.update(rival.spec, foe, rivalPosition, rival.model.root.quaternion, scene, rig.camera.position, dt);
    environment.update(rig.camera.position);
    const land = surfaceAt(HOME_BASE, position.x, position.z);
    // How fast the path is turning to the right, smoothed over a moment.
    const course = Math.atan2(flight.velocity.x, -flight.velocity.z);
    if (!paused && dt > 0) turning += (clamp(Math.atan2(Math.sin(course - lastCourse), Math.cos(course - lastCourse)) / dt, -0.8, 0.8) - turning) * Math.min(1, dt * 6);
    lastCourse = course;
    const impact = flight.crashed || flight.onGround ? Infinity : timeToImpact(HOME_BASE, flight, turning);
    const seated = rig.mode === 'cockpit';
    // The fly-by camera stands still, the others fly along.
    const riding = rig.mode !== 'flyby';
    if (!paused) {
      sound.update({
        jet: spec.id, flight, shaking: buffet, seated, events,
        ear: { position: rig.camera.position, facing: rig.camera.quaternion }, riding, ammo: combat?.me.ammo ?? 0, struck: combat?.me.struck ?? 0,
        sinceHit: combat?.foe.sinceHurt ?? Infinity, warning: combat?.warning ?? null,
        missiles: { mine: combat?.mine.missiles ?? [], theirs: combat?.theirs.missiles ?? [] },
        flares: { mine: combat?.myFlares?.flares ?? [], theirs: combat?.theirFlares?.flares ?? [] }, lock: combat && combat.missilesLeft > 0 ? combat.lock.progress : 0,
        enemy: combat && foe && !foe.crashed ? { jet: combat.enemy.spec.id, position: rivalPosition, velocity: foe.velocity, mach: foe.mach, power: foe.power, afterburner: foe.afterburner, ammo: combat.foe.ammo, barrels: rivalBarrels.speed } : null,
        awake: simulation.body.out === 0, muzzle: muzzleOf(spec, position, orientation), barrels: barrels.speed,
        ground: groundWarning(flight, { parkedHeight: standing, maxSinkRate: spec.gear.maxSinkRate, gearDown: controls.gear, land, impact }),
      });
    }
    const body = seated ? jet.cockpit.view : jet.root;
    const place = seated ? seatScene : scene;
    if (body !== jet.root) jet.root.removeFromParent();
    if (body.parent !== place) place.add(body);
    takeSeat(jet.cockpit, seated);
    missiles.hang(settings.mode === 'free' ? null : body, spec, combat?.missilesLeft ?? MISSILE.count);
    missiles.fly(combat, (1 - t) * STEP);
    body.position.copy(position);
    body.quaternion.copy(orientation);
    vapours.me.update(spec, flight, position, orientation, place, rig.camera.position, dt);
    jet.update({
      ...(simulation.hands ?? controls), afterburner: flight.afterburner, speedBrake: flight.speedBrake, time: flight.time,
      // The pilot looks where the player does: behind, to a side, or at what is being tracked.
      crew: {
        look: input.lookBehind ? { yaw: 2.6, pitch: 0.1 } : Math.abs(look.yaw) + Math.abs(look.pitch) > 0.02 ? { yaw: look.yaw, pitch: look.pitch } : target && lookAt(position, orientation, target),
        g: flight.g, roll: -flight.rates.z, dt,
      },
      gear: flight.gear, flaps: flight.flaps, steer: steerAngle(spec, controls.yaw, flight.airspeed),
      moving: jacks.step(simulation.hands ?? controls, flight, paused || flight.crashed ? 0 : dt), rolled: jacks.rolled,
      compression: [flight.wheels[0]!.compression, flight.wheels[1]!.compression, flight.wheels[2]!.compression],
    });
    if (seated) {
      jet.cockpit.instruments?.draw(readInstruments(flight, {
        throttle: controls.throttle, maxG: spec.limits.maxG, parkedHeight: standing, contacts, warning: combat?.warning ?? null, picture: screenPicture,
        stores: combat && { rounds: combat.me.ammo, missiles: combat.missilesLeft, flares: combat.myFlares?.left ?? 0 },
      }), now / 1000);
    }
    renderer.info.reset();
    castShade(flight.crashed ? null : flown, rig.camera, foe && !foe.crashed ? rival : null);
    if (seated) film.keep(() => renderer.render(scene, rig.camera));
    else renderer.render(scene, rig.camera);
    if (seated) {
      sunShade.inSeat(true);
      // The whole cockpit is in the sun or out of it.
      lightSeat(settings.time, environment.sunlight.reaches(position));
      environment.sunlight.hold(true);
      const { camera } = rig;
      const { near } = camera;
      camera.near = SEAT_NEAR;
      camera.updateProjectionMatrix();
      renderer.autoClear = false;
      renderer.clearDepth();
      renderer.render(seatScene, camera);
      environment.sunlight.hold(false);
      renderer.autoClear = true;
      camera.near = near;
      camera.updateProjectionMatrix();
    }
    film.show();
    drawn();

    const { onGround, crashed: lost } = flight;
    seeker.update(position, orientation, foe && !foe.crashed ? rivalPosition : null, {
      hold: combat?.lock.progress ?? 0, left: combat?.missilesLeft ?? 0, lockRange: MISSILE.lockRange, ready: !onGround && !lost,
    }, dt);
    sight.update(simulation.body);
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
      parkedHeight: standing, land, impact,
      maxSinkRate: spec.gear.maxSinkRate,
      gearDown: controls.gear,
      wheelsBraked: wheelsBraked(flight, controls),
      gearNote: Math.abs(flight.time - soundNote) < 1.5 ? (settings.muted ? 'SOUND OFF' : 'SOUND ON') : flight.time - gearNote.at < 2.5 ? gearNote.text : null,
      withJet: rig.mode !== 'flyby',
      glass: seated && jet.cockpit.panel ? spec.hudGlass : null,
      style: jet.cockpit.panel && HUD_STYLES[jet.cockpit.panel.look],
      paused,
      seated,
      steerKey: keyName(settings.keys.mouseSteer[0]!),
      target: target && !(target === rivalPosition && foe?.crashed)
        ? { name: target === landmark ? 'RUNWAY' : 'ENEMY', position: target, distance: target.distanceTo(position) } : null,
      gun: combat && foe ? gunFrame(combat, position, orientation) : null,
      cameraName: { chase: 'CHASE', cockpit: 'COCKPIT', flyby: 'FLY-BY' }[rig.mode],
      stats: showStats
        ? `${Math.round(1 / smoothedFrame)} FPS  ${(smoothedFrame * 1000).toFixed(1)} MS  ${renderer.info.render.calls} DRAWS  ${Math.round(renderer.info.render.triangles / 1000)}K TRIS  ${input.mouse.filter.jumps} MOUSE JUMPS`
        : null,
    });
  };
  // A window that nobody sees must not keep the graphics card busy.
  runLoop(renderer.getContext() as WebGL2RenderingContext, draw, () => flown !== null && !paused && opening === null && !chooser.open && !document.hidden);

  // A handle for browser tests. Left out of production builds.
  if (import.meta.env.DEV) {
    Object.assign(window, {
      flyer: { get simulation() { return simulation; }, get jet() { return flown?.spec.id; }, get combat() { return combat; }, get rival() { return rival?.spec.id; }, get hangar() { return hangar.map((r) => r.spec.id); }, get shown() { return shown?.spec.id; }, get opening() { return opening; }, get model() { return (flown ?? shown)?.model; }, jetRoot: () => (flown ?? shown)?.model.root, poseGear: (gear: number) => shown?.model.update({ ...PARKED, gear }), get shot() { return shot; }, get run() { return run; }, set run(next: number) { run = next; beginDive(shown!.spec); }, set shot(next: number) { [shot, shotAge] = [next, 0]; }, get log() { return logbook.log; }, patrol, dive, title, apron, sunShade, sound, renderer, rig, environment, input, settings, scene, vapours, film, effects },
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
