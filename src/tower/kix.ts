import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { applyViewerLivery, loadViewerAircraft } from './real-aircraft';
import { getAircraftDefinition } from '../content/aircraft/catalog';

const el = (id: string): HTMLElement => document.getElementById(id)!;
const host = el('field'),
  mode = el('mode') as HTMLSelectElement,
  play = el('play') as HTMLButtonElement;
const scene = new T.Scene(),
  camera = new T.PerspectiveCamera(42, 1, 2, 40000);
const renderer = new T.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
host.prepend(renderer.domElement);
scene.background = new T.Color(0x96c6df);
scene.fog = new T.FogExp2(0xadd4e5, 0.000046);
scene.add(new T.HemisphereLight(0xfffaff, 0x8397aa, 2));
const sun = new T.DirectionalLight(0xffefce, 2.3);
sun.position.set(-5, 9, 4);
scene.add(sun);
const controls = new OrbitControls(camera, renderer.domElement);
controls.maxPolarAngle = 1.51;
controls.minDistance = 75;
controls.maxDistance = 12500;
new ResizeObserver(() => {
  renderer.setSize(host.clientWidth, host.clientHeight);
  camera.aspect = host.clientWidth / host.clientHeight;
  camera.updateProjectionMatrix();
}).observe(host);
const cube = new T.BoxGeometry();
function box(
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  color: number,
): void {
  const obj = new T.Mesh(cube, new T.MeshStandardMaterial({ color }));
  obj.scale.set(w, h, d);
  obj.position.set(x, y, z);
  scene.add(obj);
}
box(0, -12, 0, 50000, 10, 50000, 0x186383);
for (const [z, len] of [
  [-1150, 4000],
  [1150, 3500],
] as const) {
  const inward = -Math.sign(z);
  box(0, -4, z + inward * 390, len + 590, 8, 1450, 0x8a9978);
  box(0, 0.4, z, len, 1, 60, 0x36404a);
  box(0, 0.4, z + inward * 180, len, 1, 35, 0x616b71);
  for (let x = -len / 2 + 60; x < len / 2; x += 100) {
    box(x, 1, z, 45, 0.2, 4, 0xffffff);
    for (const edge of [-29, 29]) box(x, 1, z + edge, 5, 0.5, 3, 0xfff2b8);
  }
  for (const x of [-len / 2 + 100, -600, 600, len / 2 - 100])
    box(x, 0.45, z + inward * 90, 36, 1, 180, 0x687076);
  for (let i = -5; i <= 5; i++) box(-len / 2 + 40, 1, z + i * 5, 36, 0.2, 3, 0xffffff);
  box(0, 0.3, z + inward * 400, 2200, 1, 435, 0x89949b);
  for (let i = -9; i <= 9; i++) {
    const x = i * 100;
    box(x, 14, z + inward * 560, 99, 28, 85, 0xcbd3da);
    box(x, 14, z + inward * 516, 98, 13, 4, 0x29465d);
    box(x, 9, z + inward * 475, 12, 10, 80, 0xb5c1ca);
    box(x, 1, z + inward * 380, 2, 0.2, 95, 0xffcc55);
  }
  box(0, 24, z + inward * 650, 450, 48, 166, 0xe1e9f0);
}
box(0, 7, 0, 800, 5, 220, 0x676f76);
box(1300, 8, 3400, 65, 9, 5400, 0x9caab1);
for (let i = 0; i < 16; i++) box(1300, 0, 1800 + i * 250, 35, 20, 20, 0x536578);
box(570, 50, 390, 27, 100, 27, 0xc3c9ce);
box(570, 106, 390, 53, 16, 53, 0x183146);
box(570, 117, 390, 58, 6, 58, 0xeef2ed);

type Slot = [string, string, number, boolean];
const morning: Slot[] = [
  ['GK230', '成田', 5, false],
  ['MM701', '仁川', 10, false],
  ['NU121', '宮古島', 10, false],
  ['MM307', '成田', 15, false],
  ['VJ938', 'ハノイ', 20, true],
  ['JL728', 'バンコク', 25, true],
  ['MM211', '那覇', 25, false],
];
const cities = ['台北', 'ソウル', '香港', '新千歳', '上海', '那覇', '福岡', 'バンコク'];
function schedule(index: number): Slot[] {
  if (!index) return morning;
  return Array.from({ length: index === 1 ? 16 : 10 }, (_, i): Slot => {
    const arrival = i % 3 !== 1;
    return [(i % 2 ? 'NH' : 'JL') + (401 + i), cities[i % 8]!, 5 + i * 2, arrival];
  });
}
const phases = [
  '待機',
  '進入中',
  '着陸',
  '地上走行',
  '離陸待機',
  '離陸',
  '完了',
  '運航中止',
] as const;
interface Flight {
  id: string;
  city: string;
  eta: number;
  arr: boolean;
  urgent: boolean;
  phase: number;
  start: number;
  gate: number;
  model: T.Group;
  tag: HTMLElement;
  ground: number;
  fuel: number;
}
let flights: Flight[] = [],
  focus: Flight | undefined,
  time = 0,
  running = false,
  finished = false,
  rate = 5,
  points = 0,
  signature = '';
const clock = (sec: number): string =>
  [Math.floor((27000 + sec) / 3600) % 24, Math.floor(sec / 60 + 30) % 60, Math.floor(sec) % 60]
    .map((n) => String(n).padStart(2, '0'))
    .join(':');
function view(z: number): void {
  focus = undefined;
  camera.position.set(z ? -2050 : 0, z ? 480 : 4450, z + (z ? 680 : 3350));
  controls.target.set(z ? -1440 : 0, 0, z);
  controls.update();
}
el('all').onclick = () => view(0);
el('north').onclick = () => view(-1150);
el('south').onclick = () => view(1150);
const active = (f: Flight): boolean => time >= f.eta - 300 && f.phase < 6;
const busy = (arr: boolean): boolean =>
  flights.some((f) => (arr ? f.phase === 1 || f.phase === 2 : f.phase === 5));
function change(f: Flight, phase: number): void {
  f.phase = phase;
  f.start = time;
}
function command(f: Flight): void {
  if (!running || !active(f)) return;
  if ((f.phase === 0 && f.arr && busy(true)) || (f.phase === 4 && busy(false))) {
    el('log').textContent = '先行機が滑走路を離れるまで待機';
    return;
  }
  if (
    !f.arr &&
    f.phase === 0 &&
    flights.some((q) => q.phase === 3 || q.phase === 4 || (q.phase === 5 && time - q.start < 15))
  ) {
    el('log').textContent = '先行機の滑走路進入を待ってください';
    return;
  }
  if (f.phase === 0) change(f, f.arr ? 1 : 3);
  else if (f.phase === 1) f.phase = 2;
  else if (f.phase === 4) change(f, 5);
  el('log').textContent = f.id + '　' + phases[f.phase] + 'を許可';
}
function tick(f: Flight): void {
  const dt = time - f.start;
  if (f.arr && f.phase === 0 && time >= f.fuel) {
    change(f, 7);
    return;
  }
  if (!active(f)) return;
  if (!f.arr && f.phase === 0 && time > f.eta + 900) {
    change(f, 7);
    el('log').textContent = f.id + ' 出発取り消し';
    return;
  }
  if (f.arr && time >= f.fuel && (f.phase < 2 || (f.phase === 2 && f.start + 105 > f.fuel))) {
    change(f, 7);
    el('log').textContent = f.id + ' は燃料のため未完了';
    return;
  }
  if (f.phase === 1 && dt >= 105) {
    change(f, 0);
    f.eta = time + 420;
    el('log').textContent = f.id + ' 復行・再進入待機';
    points -= 30;
  }
  if ((f.phase === 2 && dt >= 165) || (f.phase === 5 && dt >= 85)) {
    change(f, 6);
    points += Math.max(20, 100 - Math.floor(Math.max(0, time - f.eta - (f.arr ? 60 : 180)) / 6));
  }
  if (f.phase === 3 && dt >= 100) change(f, 4);
}
function renderPlane(f: Flight): void {
  const dt = time - f.start,
    m = f.model;
  m.visible = active(f) && (!f.arr || f.phase !== 0);
  f.tag.hidden = true;
  if (!m.visible) {
    if (f === focus) view(f.arr ? -1150 : 1150);
    return;
  }
  let x = f.gate,
    z = 745,
    y = 0,
    yaw = Math.PI,
    pitch = 0;
  if (f.arr) {
    const final = Math.min(0, dt - 105),
      roll = Math.max(0, dt - 105);
    x = -1700 + final * 69 + roll * (70 - roll * 0.55);
    z = -1150;
    y = -final * 3.6;
    yaw = -Math.PI / 2;
    pitch = final < 0 ? 0.055 : 0;
  } else if (f.phase === 3 || f.phase === 4) {
    const t = Math.min(dt, 100);
    if (f.phase === 4 || t > 88) {
      x = -1650;
      z = 970;
      yaw = Math.PI;
    } else if (t < 18) {
      z += t * 12.5;
      yaw = Math.PI + (((t / 18) * Math.PI) / 2) * -1;
    } else {
      x += ((-1650 - x) * (t - 18)) / 70;
      z = 970;
      yaw = Math.PI / 2;
    }
  } else if (f.phase === 5) {
    const t = Math.max(0, dt - 12);
    x = -1650 + Math.min(t, 42) ** 2 * 0.94 + Math.max(0, t - 42) * 79;
    z = 970 + Math.min(1, dt / 12) * 180;
    y = Math.max(0, t - 42) * 10;
    yaw = Math.PI + (Math.min(1, dt / 12) * Math.PI) / 2;
    pitch = Math.min(0.14, Math.max(0, t - 38) * 0.035);
  }
  m.position.set(x, y + f.ground + 1, z);
  m.rotation.set(pitch, yaw, 0, 'YXZ');
  if (f === focus) {
    camera.position.add(m.position.clone().sub(controls.target));
    controls.target.copy(m.position);
  }
  const v = m.position.clone().project(camera);
  if (Math.abs(v.x) < 1 && Math.abs(v.y) < 1 && Math.abs(v.z) < 1) {
    f.tag.hidden = false;
    f.tag.style.left = (v.x + 1) * 50 + '%';
    f.tag.style.top = (1 - v.y) * 50 + '%';
  }
}
function panel(): void {
  el('clock').textContent = clock(time);
  const done = flights.filter((f) => f.phase === 6).length;
  el('status').innerHTML =
    '06L　到着 ' +
    (busy(true) ? '使用中' : '空き') +
    '　06R　出発 ' +
    (busy(false) ? '使用中' : '空き') +
    '<br>完了 ' +
    done +
    ' / ' +
    flights.length +
    '　' +
    points +
    ' pt';
  if (!finished && flights.every((f) => f.phase >= 6)) {
    running = false;
    finished = true;
    play.disabled = true;
    play.textContent = '勤務終了';
    el('log').textContent =
      '完了 ' + done + '便　未完了 ' + (flights.length - done) + '便　' + points + ' pt';
    const key = 'kix.best.' + mode.value;
    localStorage.setItem(key, String(Math.max(points, Number(localStorage.getItem(key)))));
  }
  const key = [running, ...flights.map((f) => f.phase + ':' + active(f))].join();
  if (signature !== key) {
    signature = key;
    const list = el('list');
    list.replaceChildren();
    for (const f of [...flights].sort(
      (a, b) =>
        Number(active(b)) - Number(active(a)) ||
        Number(a.phase >= 6) - Number(b.phase >= 6) ||
        Number(b.urgent) - Number(a.urgent),
    )) {
      const card = document.createElement('article');
      card.className = f.arr ? '' : 'out';
      const show = active(f);
      card.innerHTML =
        '<button>' +
        f.id +
        '</button>　' +
        (f.arr ? '↘ ' : '↗ ') +
        f.city +
        '　' +
        clock(f.eta).slice(0, 5) +
        '<div class="row"><small>' +
        (f.arr ? '06L 到着' : '06R 出発') +
        ' ・ ' +
        (show || f.phase >= 6 ? phases[f.phase] : '予定') +
        '</small><b></b></div>';
      card.querySelector('button')!.onclick = () => {
        if (!f.model.visible) {
          view(f.arr ? -1150 : 1150);
          return;
        }
        focus = f;
        controls.target.copy(f.model.position);
        camera.position.copy(controls.target).add(new T.Vector3(90, 40, 110));
      };
      const action =
        f.phase === 0
          ? f.arr
            ? '進入許可'
            : '地上走行'
          : f.phase === 1
            ? '着陸許可'
            : f.phase === 4
              ? '離陸許可'
              : '';
      if (show && action) {
        const btn = document.createElement('button');
        btn.textContent = action;
        btn.disabled = !running;
        btn.onclick = () => command(f);
        card.lastElementChild!.append(btn);
      }
      card.id = 'card' + f.id;
      list.append(card);
    }
  }
  for (const f of flights)
    if (active(f)) {
      const b = el('card' + f.id).querySelector('b')!;
      b.textContent =
        f.arr && f.phase < 2
          ? (f.urgent ? '緊急 ' : '') + '燃料 ' + Math.ceil((f.fuel - time) / 60) + '分'
          : f.phase === 2 && time - f.start < 105
            ? '接地まで ' + Math.ceil(105 - time + f.start) + '秒'
            : '';
      if (f.phase === 1) b.textContent += ' 残り' + Math.ceil(105 - time + f.start) + '秒';
      b.style.color = f.urgent || f.phase === 1 ? '#ff937b' : '#a9c6e0';
    }
}
async function init(): Promise<void> {
  const models = await loadViewerAircraft();
  function reset(): void {
    for (const f of flights) {
      scene.remove(f.model);
      f.tag.remove();
    }
    time = 0;
    running = finished = false;
    points = 0;
    signature = '';
    view(0);
    play.disabled = false;
    play.textContent = '管制を開始';
    const index = mode.selectedIndex;
    el('brief').textContent = [
      '07:30開始。関空の公開発着表から7便を抜粋。定刻の5分前から指示可能。',
      '架空の16便。2分ごとに発着が続く。到着機を待たせすぎないよう注意。',
      '架空の10便。途中で燃料の少ない便が進入を要請。優先順位を判断しよう。',
    ][index]!;
    el('log').textContent =
      'ベスト ' + (localStorage.getItem('kix.best.' + mode.value) ?? '0') + ' pt';
    let gate = 0;
    flights = schedule(index).map(([id, city, min, arr], i) => {
      const type = id === 'JL728' || (index && i % 4 === 0) ? 'B788' : 'B738',
        model = models.get(type)!.clone();
      applyViewerLivery(
        model,
        type,
        id.startsWith('NH') ? 'ANA' : id.startsWith('JL') ? 'JAL' : undefined,
      );
      scene.add(model);
      const tag = document.createElement('span');
      tag.className = 'tag';
      tag.textContent = id;
      host.append(tag);
      const urgent = index === 2 && i === 5;
      return {
        id,
        city,
        eta: min * 60,
        arr,
        urgent,
        phase: 0,
        start: 0,
        gate: arr ? 0 : -600 + gate++ * 200,
        model,
        tag,
        ground: getAircraftDefinition(type).ground,
        fuel: min * 60 + (urgent ? 0 : 600),
      };
    });
    panel();
  }
  mode.onchange = reset;
  el('reset').onclick = reset;
  reset();
  play.onclick = () => {
    running = !running;
    play.textContent = running ? '一時停止' : '再開';
  };
  el('rate').onclick = () => {
    rate = rate === 5 ? 10 : rate === 10 ? 20 : rate === 20 ? 1 : 5;
    el('rate').textContent = '×' + rate;
  };
  let prev = performance.now();
  renderer.setAnimationLoop((now) => {
    if (running) {
      time += Math.max(0, Math.min(0.2, (now - prev) / 1000)) * rate;
      flights.forEach(tick);
    }
    prev = now;
    panel();
    controls.update();
    flights.forEach(renderPlane);
    renderer.render(scene, camera);
  });
}
void init().catch(() => {
  el('log').textContent = '機体の読み込みに失敗しました。再読み込みしてください。';
});
