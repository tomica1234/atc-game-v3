import * as THREE from 'three';
import type { AirportData } from '../../core/airport/airport-data';
import {
  isGroundPhase,
  isTerminalPhase,
  type AircraftState,
} from '../../core/domain/aircraft-types';
import type { ScreenPosition } from '../../core/math/coordinate-transform';
import type { WorldPosition } from '../../core/math/vector2d';
import type { RenderFrame } from '../renderer-interface';
import { airlineAccent } from '../2d/draw-aircraft';
import { buildAircraftModel, buildAirportScene, pavementBetween, point3 } from './airport-scene';

interface AircraftVisual {
  readonly model: THREE.Group;
  readonly label: HTMLElement;
  readonly marker: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  readonly heightLine: THREE.Line<THREE.BufferGeometry, THREE.LineBasicMaterial>;
  screen: ScreenPosition;
}

function disposeGeometry(root: THREE.Object3D): void {
  const geometry = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  root.traverse((object) => {
    if (object instanceof THREE.InstancedMesh) object.dispose();
    if (object instanceof THREE.Mesh || object instanceof THREE.Line) {
      geometry.add(object.geometry as THREE.BufferGeometry);
      const meshMaterials = object.material as THREE.Material | THREE.Material[];
      for (const material of [meshMaterials].flat()) materials.add(material);
    }
  });
  for (const item of geometry) item.dispose();
  for (const material of materials) material.dispose();
}

export class AirportRenderer {
  private readonly scene = new THREE.Scene();
  private readonly overview = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 100000);
  private readonly lens = new THREE.PerspectiveCamera(46, 1, 1, 60000);
  private readonly haze = new THREE.FogExp2('#bedbea', 0.00022);
  private shot = 'overview';
  private orbit = 0.55;
  private elevation = 0.27;

  setShot(name: string): void {
    this.shot = name;
    const skyline = this.scene.getObjectByName('skyline');
    if (skyline) skyline.visible = name !== 'overview';
    this.scene.fog = name === 'overview' ? null : this.haze;
    this.scene.background = this.scene.fog?.color ?? new THREE.Color('#56745e');
    this.lens.fov = 46;
    this.orbit = 0.55;
    this.elevation = 0.27;
    if (name === 'overview') this.zoomToAirport();
  }

  private placeLens(frame: RenderFrame): void {
    const lens = this.lens;
    lens.aspect = this.width / this.height;
    if (this.shot === 'chase') {
      const id = frame.highlights?.find((h) => h.kind === 'SELECTED')?.aircraftId;
      const plane = frame.aircraft.find((a) => a.id === id);
      if (!plane) return;
      const height = isGroundPhase(plane.phase)
        ? 0
        : Math.max(0, (plane.altitude - this.airport.elevationFT) * 0.3048);
      const target = point3(plane.position, height + 6);
      const bearing = THREE.MathUtils.degToRad(plane.heading) + this.orbit;
      const distance = Math.max(96, 73 / lens.aspect);
      lens.position
        .setFromSphericalCoords(distance, Math.PI / 2 - this.elevation, -bearing)
        .add(target);
      lens.lookAt(target);
    } else {
      const runway = this.airport.runways.find((r) => r.designation === this.shot);
      if (!runway) return;
      const start = point3(runway.thresholdPosition);
      const along = point3(runway.departureEndPosition).sub(start).normalize();
      const side = new THREE.Vector3(-along.z, 0, along.x);
      lens.position.copy(start).addScaledVector(along, 420).addScaledVector(side, 95);
      lens.position.y = 32;
      lens.lookAt(start.addScaledVector(along, 125));
    }
    lens.updateProjectionMatrix();
    lens.updateMatrixWorld();
  }

  private get camera(): THREE.Camera {
    return this.shot === 'overview' ? this.overview : this.lens;
  }
  private readonly center = new THREE.Vector3();
  private readonly viewOffset = new THREE.Vector3(750, 3400, 3650);
  private readonly projectedPoint = new THREE.Vector3();
  private readonly ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly raycaster = new THREE.Raycaster();
  private readonly staticLabels: {
    readonly element: HTMLElement;
    readonly position: THREE.Vector3;
    readonly kind: string;
    readonly text: string;
  }[];
  private readonly aircraftVisuals = new Map<string, AircraftVisual>();
  private readonly fieldBounds: THREE.Box3;
  private readonly routeGroup = new THREE.Group();
  private routeSignature = '';
  private width = 1;
  private height = 1;
  private halfHeight = 1600;

  static create(
    airport: AirportData,
    canvas: HTMLCanvasElement,
    labels: HTMLElement,
  ): AirportRenderer | null {
    const context = canvas.getContext('webgl2', { antialias: true, alpha: false });
    if (!context) return null;
    let webgl: THREE.WebGLRenderer | undefined;
    try {
      webgl = new THREE.WebGLRenderer({ canvas, context, antialias: true });
      return new AirportRenderer(airport, webgl, labels);
    } catch (error) {
      webgl?.dispose();
      labels.replaceChildren();
      console.warn('3D airport view unavailable', error);
      return null;
    }
  }

  private constructor(
    private readonly airport: AirportData,
    private readonly webgl: THREE.WebGLRenderer,
    private readonly labels: HTMLElement,
  ) {
    const ambient = new THREE.HemisphereLight('#e5ecff', '#778779', 2.4);
    const sun = new THREE.DirectionalLight('#fff2dc', 2.25);
    sun.position.set(-1800, 3200, 1700);
    this.scene.add(ambient, sun, this.routeGroup);
    this.scene.background = new THREE.Color('#56745e');
    const { labels: fieldLabels, bounds } = buildAirportScene(this.scene, airport);
    this.fieldBounds = bounds;
    this.setShot('overview');
    this.staticLabels = fieldLabels.map(({ text, position, kind }) => {
      const element = document.createElement('span');
      element.className = `map-label map-label--${kind}`;
      element.textContent = text;
      this.labels.append(element);
      return { element, position, kind, text };
    });
    this.zoomToAirport();
  }

  resize(width: number, height: number): void {
    if (width < 1 || height < 1 || (width === this.width && height === this.height)) return;
    this.width = width;
    this.height = height;
    this.webgl.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.webgl.setSize(width, height, false);
    this.updateCamera();
  }

  zoomToAirport(): void {
    this.fieldBounds.getCenter(this.center);
    this.center.y = 0;
    this.updateCamera();
    const right = new THREE.Vector3().setFromMatrixColumn(this.overview.matrixWorld, 0);
    const up = new THREE.Vector3().setFromMatrixColumn(this.overview.matrixWorld, 1);
    let halfWidth = 0;
    let halfHeight = 0;
    for (const x of [this.fieldBounds.min.x, this.fieldBounds.max.x]) {
      for (const z of [this.fieldBounds.min.z, this.fieldBounds.max.z]) {
        const delta = new THREE.Vector3(x, 0, z).sub(this.center);
        halfWidth = Math.max(halfWidth, Math.abs(delta.dot(right)));
        halfHeight = Math.max(halfHeight, Math.abs(delta.dot(up)));
      }
    }
    this.halfHeight = Math.max(
      650,
      halfHeight * 1.24,
      (halfWidth * 1.18 * this.height) / this.width,
    );
    this.updateCamera();
  }

  focusOn(x: number, y: number, altitudeFeet?: number): void {
    const altitude =
      altitudeFeet === undefined
        ? 0
        : Math.max(0, (altitudeFeet - this.airport.elevationFT) * 0.3048);
    this.center.set(x, altitude, -y);
    this.updateCamera();
  }

  pan(from: ScreenPosition, to: ScreenPosition): void {
    if (this.shot !== 'overview') {
      if (this.shot === 'chase') {
        this.orbit += (to.x - from.x) * 0.009;
        this.elevation = THREE.MathUtils.clamp(
          this.elevation + (to.y - from.y) * 0.006,
          0.06,
          1.35,
        );
      }
      return;
    }
    const a = this.groundPoint(from);
    const b = this.groundPoint(to);
    if (!a || !b) return;
    this.center.add(a.sub(b));
    this.updateCamera();
  }

  zoomAt(anchor: ScreenPosition, _width: number, _height: number, factor: number): void {
    if (this.shot !== 'overview') {
      this.lens.fov = THREE.MathUtils.clamp(this.lens.fov / factor, 15, 75);
      return;
    }
    const before = this.groundPoint(anchor);
    this.halfHeight = THREE.MathUtils.clamp(this.halfHeight / factor, 150, 25000);
    this.updateCamera();
    const after = this.groundPoint(anchor);
    if (before && after) {
      this.center.add(before.sub(after));
      this.updateCamera();
    }
  }

  private groundPoint(point: ScreenPosition): THREE.Vector3 | null {
    this.raycaster.setFromCamera(
      new THREE.Vector2((point.x * 2) / this.width - 1, 1 - (point.y * 2) / this.height),
      this.overview,
    );
    return this.raycaster.ray.intersectPlane(this.ground, new THREE.Vector3());
  }

  private updateCamera(): void {
    const halfWidth = (this.halfHeight * this.width) / this.height;
    this.overview.left = -halfWidth;
    this.overview.right = halfWidth;
    this.overview.top = this.halfHeight;
    this.overview.bottom = -this.halfHeight;
    this.overview.position.copy(this.center).add(this.viewOffset);
    this.overview.lookAt(this.center);
    this.overview.updateProjectionMatrix();
    this.overview.updateMatrixWorld();
  }

  private positionLabel(
    element: HTMLElement,
    position: THREE.Vector3,
    visible = true,
  ): ScreenPosition {
    const projection = this.projectedPoint.copy(position).project(this.camera);
    const x = ((projection.x + 1) * this.width) / 2;
    const y = ((1 - projection.y) * this.height) / 2;
    element.hidden =
      !visible ||
      x < -24 ||
      x > this.width + 24 ||
      y < -24 ||
      y > this.height + 24 ||
      Math.abs(projection.z) > 1;
    if (!element.hidden) {
      element.style.setProperty('--map-x', `${Math.round(x)}px`);
      element.style.setProperty('--map-y', `${Math.round(y)}px`);
    }
    return { x, y };
  }

  render(frame: RenderFrame): void {
    const cinematic = this.shot !== 'overview';
    if (cinematic) this.placeLens(frame);
    this.updateRoutes(frame.taxiRoutes, frame.candidateRoutes);
    const metersPerPixel = (2 * this.halfHeight) / this.height;

    for (const mark of this.staticLabels) {
      const maxScale = mark.kind === 'stand' ? 4.2 : mark.kind === 'taxiway' ? 8 : 18;
      this.positionLabel(
        mark.element,
        mark.position,
        cinematic ? false : metersPerPixel < maxScale,
      );
      if (mark.kind === 'runway')
        mark.element.classList.toggle('active-runway', frame.activeRunway === mark.text);
    }

    const visible = new Set<string>();
    const selected = frame.highlights?.find((item) => item.kind === 'SELECTED')?.aircraftId;
    for (const state of frame.aircraft) {
      if (isTerminalPhase(state.phase)) continue;
      visible.add(state.id);
      const craft = this.aircraftVisuals.get(state.id) ?? this.addAircraft(state);
      const airborne = !isGroundPhase(state.phase);
      const scale = cinematic ? 1 : Math.max(1, metersPerPixel * 0.57);
      const altitude = airborne
        ? Math.max(0, (state.altitude - this.airport.elevationFT) * 0.3048)
        : 0;
      craft.model.getObjectByName('gear')!.visible = !airborne && scale === 1;
      craft.model.position.copy(point3(state.position, altitude + 4.3 * scale));
      craft.model.rotation.y = -THREE.MathUtils.degToRad(state.heading);
      craft.model.scale.setScalar(scale);
      craft.marker.position.copy(point3(state.position, 1.3));
      craft.marker.scale.setScalar(scale);
      craft.marker.visible = !cinematic && (state.id === selected || airborne);
      craft.marker.material.opacity = state.id === selected ? 0.95 : 0.38;
      craft.heightLine.visible = !cinematic && state.id === selected && airborne;
      craft.heightLine.position.copy(craft.marker.position);
      craft.heightLine.scale.y = altitude + 4.3 * scale;
      craft.label.classList.toggle('selected', state.id === selected);
      craft.label.classList.toggle('pending', state.hasPendingRequest);
      const text = `${state.callsign}  ${airborne ? ` ${Math.round(state.altitude).toLocaleString('en-US')} ft` : ` ${Math.round(state.speed)} kt`}`;
      if (craft.label.textContent !== text) craft.label.textContent = text;
      craft.screen = this.positionLabel(
        craft.label,
        craft.model.position,
        !cinematic ||
          (craft.model.position.distanceTo(this.lens.position) < 3500 &&
            !(this.shot === 'chase' && state.id === selected)),
      );
    }

    for (const [id, craft] of this.aircraftVisuals) {
      if (!visible.has(id)) {
        this.removeAircraft(craft);
        this.aircraftVisuals.delete(id);
      }
    }
    this.webgl.render(this.scene, this.camera);
  }

  private addAircraft(state: AircraftState): AircraftVisual {
    const arrival = state.operation === 'ARRIVAL';
    const color = arrival ? '#60c7ff' : '#a0f0b1';
    const model = buildAircraftModel(airlineAccent(state.callsign) ?? color);
    const marker = new THREE.Mesh(
      new THREE.RingGeometry(14.2, 16, 32),
      new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false }),
    );
    marker.rotation.x = -Math.PI / 2;
    const heightGeometry = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(),
      new THREE.Vector3(0, 1, 0),
    ]);
    const heightLine = new THREE.Line(heightGeometry, new THREE.LineBasicMaterial({ color }));
    this.scene.add(model, marker, heightLine);

    const label = document.createElement('span');
    label.className = `map-label map-label--aircraft ${arrival ? 'arrival' : 'departure'}`;
    this.labels.append(label);
    const visual = { model, label, marker, heightLine, screen: { x: 0, y: 0 } };
    this.aircraftVisuals.set(state.id, visual);
    return visual;
  }

  private removeAircraft(visual: AircraftVisual): void {
    visual.label.remove();
    for (const item of [visual.model, visual.marker, visual.heightLine]) {
      this.scene.remove(item);
      disposeGeometry(item);
    }
  }

  pickAircraft(point: ScreenPosition, aircraft: readonly AircraftState[]): AircraftState | null {
    let hit: AircraftState | null = null;
    let closest = 23;
    for (const state of aircraft) {
      const visual = this.aircraftVisuals.get(state.id);
      if (!visual || visual.label.hidden) continue;
      const distance = Math.hypot(point.x - visual.screen.x, point.y - visual.screen.y);
      const tag = visual.label.getBoundingClientRect();
      const canvas = this.webgl.domElement.getBoundingClientRect();
      const tagHit =
        point.x >= tag.left - canvas.left &&
        point.x <= tag.right - canvas.left &&
        point.y >= tag.top - canvas.top &&
        point.y <= tag.bottom - canvas.top;
      if (tagHit || distance < closest) {
        closest = tagHit ? 0 : distance;
        hit = state;
      }
    }
    return hit;
  }

  private updateRoutes(
    routes?: ReadonlyMap<string, readonly WorldPosition[]>,
    choices?: ReadonlyMap<string, readonly WorldPosition[]>,
  ): void {
    const groups = [
      [routes, '#64f2df'],
      [choices, '#fac867'],
    ] as const;
    const signature = JSON.stringify(groups.map(([group]) => (group ? [...group.values()] : [])));
    if (signature === this.routeSignature) return;
    this.routeSignature = signature;
    disposeGeometry(this.routeGroup);
    this.routeGroup.clear();
    for (const [group, color] of groups) {
      if (!group?.size) continue;
      const material = new THREE.MeshBasicMaterial({ color });
      for (const route of group.values()) {
        for (const [index, from] of route.slice(0, -1).entries()) {
          this.routeGroup.add(pavementBetween(from, route[index + 1]!, 6, 1.1, material));
        }
      }
    }
  }

  dispose(): void {
    disposeGeometry(this.scene);
    this.scene.clear();
    this.webgl.dispose();
    this.webgl.forceContextLoss();
    this.labels.replaceChildren();
  }
}
