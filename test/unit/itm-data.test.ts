import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { test, expect } from 'vitest';
import type { Streets } from '../../src/tower/geography';
import { runways, type Airport } from '../../src/tower/itami';

const asset = (file: string) => readFileSync('public/itm/' + file);

test('Itami ground chart includes the taxi routes, crossing lanes and terminal', () => {
  const plan = JSON.parse(asset('airport.json').toString()) as Airport;
  const ids = new Set(plan.taxi.map(([name]) => name));
  for (const lane of ['C1', 'C2', 'C4', 'C6', 'C7', 'W1', 'W2', 'W9', 'E3', 'E4', 'E5']) {
    expect(ids.has(lane), lane).toBe(true);
  }
  expect(plan.terminal.length).toBeGreaterThan(2);
  expect(plan.parking.length).toBeGreaterThan(15);
  expect(plan.bridge.length).toBeGreaterThan(10);
  expect(plan.rail.length).toBeGreaterThan(10);
  // W9 ends where C4 begins, on the 32R centreline.
  const w9 = plan.taxi.find(([name]) => name === 'W9')![1];
  const c4 = plan.taxi.filter(([name]) => name === 'C4').flatMap(([, p]) => p);
  expect(w9.at(-1)![1]).toBeCloseTo(runways['32R'].z, 1);
  expect(c4).toContainEqual(w9.at(-1));
  expect(Math.max(...c4.map(([, z]) => z))).toBeGreaterThan(runways['32R'].z + 90);
});

for (const [file, version, minimum] of [
  ['urban', 1, 8000],
  ['skyline', 2, 10000],
] as const) {
  test(file + ' has complete PLATEAU sectors and triangle records', () => {
    const buf = gunzipSync(asset(file + '.bin'));
    let offset = 0;
    const next = () => {
      const n = buf.readUInt32LE(offset);
      offset += 4;
      return n;
    };
    expect(next()).toBe(version);
    const sectors = next();
    let buildings = 0,
      faces = 0;
    for (let i = 0; i < sectors; i++) {
      const n = next(),
        lod = next();
      expect(lod).toBeLessThanOrEqual(1);
      buildings += n;
      for (let j = 0; j < n; j++) {
        const triangles = next();
        faces += triangles;
        // centre and footprint use four short integers; each vertex uses three.
        offset += 8 + 18 * triangles;
      }
    }
    expect(offset).toBe(buf.length);
    expect(buildings).toBeGreaterThan(minimum);
    expect(faces).toBeGreaterThan(10 * buildings);
  });
}
for (const [file, zoom] of Object.entries({
  kansai: 12,
  osaka: 14,
  airfield: 15,
  approach: 16,
  downtown: 16,
  detail: 17,
  heights: 10,
})) {
  test(file + ' contains an unbroken square of map tiles', () => {
    const data = asset(file + '.bin');
    expect(data.readUInt32LE(0)).toBe(zoom);
    const side = data.readUInt32LE(12);
    expect(side).toBeGreaterThan(1);
    let i = 16;
    for (let tile = 0; tile < side * side; tile++) {
      const bytes = data.readUInt32LE(i);
      i += 4;
      expect(data.readUInt16BE(i)).toBe(file === 'heights' ? 0x8950 : 0xffd8);
      i += bytes;
    }
    expect(i).toBe(data.length);
  });
}

test('estimated taxi edges leave both runways and all charted intersections clear', () => {
  const plan = JSON.parse(asset('airport.json').toString()) as Airport;
  expect(plan.edges.length).toBeGreaterThan(35);
  const points = plan.edges.flat();
  expect(points.length).toBeGreaterThan(420);
  for (const r of Object.values(runways)) {
    expect(
      points.some(
        ([x, z]) =>
          x >= r.start && x <= r.start + r.length && Math.abs(z - r.z) < r.width / 2 + 1.5,
      ),
    ).toBe(false);
  }
  const waypoints = plan.taxi.flatMap(([, path]) => path);
  expect(points.some(([x, z]) => waypoints.some(([u, v]) => Math.hypot(x - u, z - v) < 5))).toBe(
    false,
  );
});

test('estimated trees stay outside runway strips, approach lights and the terminal', () => {
  const t = asset('trees.bin');
  expect(t.length % 6).toBe(0);
  expect(t.length / 6).toBeGreaterThan(3000);
  let inField = 0;
  for (let offset = 0; offset < t.length; offset += 6) {
    const x = t.readInt16LE(offset),
      z = t.readInt16LE(offset + 2);
    if (
      (x >= -156 && x <= 3160 && z >= -102 && z <= 260) ||
      (x >= 940 && x <= 3500 && z >= 190 && z <= 485) ||
      (x >= 1390 && x <= 3260 && z >= 452 && z <= 821) ||
      t[offset + 4]! < 35 ||
      t[offset + 4]! > 150
    )
      inField++;
  }
  expect(inField).toBe(0);
});

test('approach radar has a unit north / east transform and local landmarks on the right sides', () => {
  const { axis, places, coast, river } = JSON.parse(asset('radar.json').toString());
  expect(Math.hypot(...axis)).toBeCloseTo(1, 5);
  expect(axis[0]).toBeLessThan(0);
  expect(axis[1]).toBeGreaterThan(0);
  expect(places['大阪'][0]).toBeLessThan(places['新大阪'][0]);
  expect(places['豊中'][1]).toBeGreaterThan(0);
  expect(coast.length).toBeGreaterThan(5);
  expect(river.length).toBeGreaterThan(100);
});

for (const file of ['jet', 'prop', 'ramp', 'contact']) {
  test(file + ' is a complete PCM sample with non-silent audio', () => {
    const buf = asset(file + '.wav');
    expect(buf.toString('ascii', 0, 4)).toBe('RIFF');
    expect(buf.readUInt32LE(4)).toBe(buf.length - 8);
    expect(buf.toString('ascii', 8, 16)).toBe('WAVEfmt ');
    expect(buf.readUInt16LE(20)).toBe(1);
    expect(buf.readUInt16LE(22)).toBe(1);
    expect(buf.readUInt32LE(24)).toBe(24000);
    expect(buf.readUInt16LE(34)).toBe(16);
    const offset = buf.indexOf('data') + 8;
    expect(buf.readUInt32LE(offset - 4)).toBe(buf.length - offset);
    const samples = new Int16Array(buf.buffer, buf.byteOffset + offset, (buf.length - offset) / 2);
    expect(samples.length).toBeGreaterThan(24000);
    expect(samples.some((v) => Math.abs(v) > 800)).toBe(true);
  });
}

test('the Senri channel passes the observation point and the roads remain outside both runways', () => {
  const map = JSON.parse(asset('streets.json').toString()) as Streets;
  expect(map.park.length).toBeGreaterThan(10);
  expect(map.road.length).toBeGreaterThan(900);
  expect(map.river.some(([x, z]) => Math.abs(x + 184) < 6 && Math.abs(z) < 25)).toBe(true);
  for (const r of Object.values(runways)) {
    expect(
      map.road.some(([width, , path]) =>
        path.some(
          ([x, z]) =>
            x >= r.start && x <= r.start + r.length && Math.abs(z - r.z) < r.width / 2 + width / 2,
        ),
      ),
    ).toBe(false);
  }
});
