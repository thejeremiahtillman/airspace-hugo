import { useMemo } from 'react';
import { feature } from 'topojson-client';
import type { Topology } from 'topojson-specification';
import land from 'world-atlas/land-110m.json';

export interface Stop {
  label: string;
  lat: number;
  lon: number;
}

const W = 720;
const TOP = 84; // latitude at the top edge
const BOTTOM = -58;
const H = (W / 360) * (TOP - BOTTOM);
const x = (lon: number) => ((lon + 180) / 360) * W;
const y = (lat: number) => ((TOP - lat) / (TOP - BOTTOM)) * H;

/** The world's coastlines as one flat path, on a plain latitude and longitude grid. */
function landPath(): string {
  const geo = feature(land as unknown as Topology, (land as unknown as Topology).objects.land!) as unknown as { features?: { geometry: { coordinates: number[][][][] } }[]; geometry?: { coordinates: number[][][][] } };
  const polys = geo.features ? geo.features.flatMap((f) => f.geometry.coordinates) : geo.geometry!.coordinates;
  return polys
    .flat()
    .map((ring) => `M${ring.map(([lon, lat]) => `${x(lon!).toFixed(1)} ${y(lat!).toFixed(1)}`).join('L')}Z`)
    .join('');
}

/** Hops plotted on a flat world chart. Stops in the same city share one mark. */
export function RouteMap({ stops, caption }: { stops: Stop[]; caption: string }) {
  const d = useMemo(landPath, []);
  if (!stops.length) return null;
  const marks: { x: number; y: number; labels: string[] }[] = [];
  for (const s of stops) {
    const px = x(s.lon);
    const py = y(s.lat);
    const near = marks.find((m) => Math.hypot(m.x - px, m.y - py) < 7);
    if (near) near.labels.push(s.label);
    else marks.push({ x: px, y: py, labels: [s.label] });
  }
  // Break the line where the short way round crosses the edge of the sheet.
  const route = marks.map((m, i) => `${i > 0 && Math.abs(m.x - marks[i - 1]!.x) < W / 2 ? 'L' : 'M'}${m.x.toFixed(1)} ${m.y.toFixed(1)}`).join('');
  const span = (l: string[]) => (l.length > 1 ? `${l[0]} to ${l[l.length - 1]}` : l[0]);
  return (
    <figure className="profile">
      <svg viewBox={`0 0 ${W} ${H.toFixed(0)}`} role="img" aria-label={caption}>
        <path d={d} className="m-land" />
        <path d={route} className="m-route" />
        {marks.map((m, i) => (
          <g key={i}>
            <rect x={m.x - 3} y={m.y - 3} width={6} height={6} className={i === marks.length - 1 ? 'p-weight p-deep' : 'p-weight'} />
            <text x={m.x + (m.x > W - 60 ? -7 : 7)} y={m.y + (i % 2 ? 13 : -6)} textAnchor={m.x > W - 60 ? 'end' : 'start'} className="m-label">{span(m.labels)}</text>
          </g>
        ))}
      </svg>
      <figcaption>{caption} Numbers are hops.</figcaption>
    </figure>
  );
}
