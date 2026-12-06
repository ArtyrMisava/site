import { useEffect, useState } from 'react';
import L from 'leaflet';
import { useMap } from 'react-leaflet';
import { COLOR_THEME_EVENT } from '../colorTheme';
import { MAP_HEIGHT } from '../data';
import { labelZoomForMode, type MapBaseLayer, type MapLayerMode } from '../mapLayers';
import {
  findSettlementsInBounds,
  loadMapGeography,
  type AreaLabel,
  type MapGeographyPayload,
  type PlaceLabel,
} from '../mapGeography';

type DrawLabel = {
  name: string;
  x: number;
  y: number;
  kind: 'place' | 'country' | 'region';
  capital?: boolean;
  population?: number;
  rank?: number;
};

type Box = { left: number; top: number; right: number; bottom: number };

const VIEW_PADDING = 140;
const GRID_SIZE = 60;
const MAX_VISIBLE_LABELS = 380;
const MAX_PLACE_CANDIDATES = 6000;

function placeIsVisible(place: PlaceLabel, zoom: number) {
  return zoom + 0.001 >= place.minZoom;
}

function areaIsVisible(area: AreaLabel, zoom: number) {
  // Названия стран нужны на общем обзоре, но на региональном масштабе
  // уступают место плотной сетке городов, посёлков и районных центров.
  if (area.kind === 'country') return zoom < 1.4;
  if (zoom < 1.2) return false;
  if (zoom < 1.8) return area.rank <= 3;
  if (zoom < 2.6) return area.rank <= 5;
  return true;
}

function buildLabels(
  payload: MapGeographyPayload,
  visiblePlaces: PlaceLabel[],
  zoom: number,
): DrawLabel[] {
  const areas = [...payload.countries, ...payload.regions]
    .filter((area) => areaIsVisible(area, zoom))
    .map<DrawLabel>((area) => ({
      name: area.name,
      x: area.x,
      y: area.y,
      kind: area.kind,
    }));

  const places: DrawLabel[] = [];
  for (const place of visiblePlaces) {
    if (!placeIsVisible(place, zoom)) continue;
    places.push({
      name: place.name,
      x: place.x,
      y: place.y,
      kind: 'place',
      capital: place.capital,
      population: place.population,
      rank: place.rank,
    });
    if (places.length >= MAX_PLACE_CANDIDATES) break;
  }

  return [...places, ...areas];
}

function boxCells(box: Box) {
  const cells: number[] = [];
  const firstX = Math.floor(box.left / GRID_SIZE);
  const lastX = Math.floor(box.right / GRID_SIZE);
  const firstY = Math.floor(box.top / GRID_SIZE);
  const lastY = Math.floor(box.bottom / GRID_SIZE);
  for (let x = firstX; x <= lastX; x += 1) {
    for (let y = firstY; y <= lastY; y += 1) cells.push(x * 10_000 + y);
  }
  return cells;
}

function boxesOverlap(left: Box, right: Box) {
  return left.left < right.right && left.right > right.left && left.top < right.bottom && left.bottom > right.top;
}

export function MapLabelsLayer({
  mode,
  baseLayer,
}: {
  mode: MapLayerMode;
  baseLayer: MapBaseLayer;
}) {
  const map = useMap();
  const [payload, setPayload] = useState<MapGeographyPayload | null>(null);

  useEffect(() => {
    let active = true;
    loadMapGeography()
      .then((data) => {
        if (active) setPayload(data);
      })
      .catch((error: unknown) => console.error(error));
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!payload) return undefined;

    const paneName = 'geographicLabelsPane';
    const pane = map.getPane(paneName) ?? map.createPane(paneName);
    pane.style.zIndex = '450';
    pane.style.pointerEvents = 'none';

    const canvas = L.DomUtil.create('canvas', 'map-geographic-labels', pane) as HTMLCanvasElement;
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.pointerEvents = 'none';
    const context = canvas.getContext('2d', { alpha: true, desynchronized: true });
    if (!context) {
      canvas.remove();
      return undefined;
    }

    let frame = 0;
    const render = () => {
      const startedAt = performance.now();
      frame = 0;
      const size = map.getSize();
      const width = size.x + VIEW_PADDING * 2;
      const height = size.y + VIEW_PADDING * 2;
      const ratio = Math.min(window.devicePixelRatio || 1, 2.5);
      const topLeft = map.containerPointToLayerPoint([-VIEW_PADDING, -VIEW_PADDING]);
      L.DomUtil.setPosition(canvas, topLeft);
      const pixelWidth = Math.round(width * ratio);
      const pixelHeight = Math.round(height * ratio);
      if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
        canvas.style.width = `${width}px`;
        canvas.style.height = `${height}px`;
        canvas.width = pixelWidth;
        canvas.height = pixelHeight;
      }

      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.clearRect(0, 0, width, height);
      context.lineJoin = 'round';
      context.textBaseline = 'middle';
      const darkTheme = document.documentElement.dataset.theme === 'dark';
      const palette = baseLayer === 'satellite'
        ? {
            capitalDot: '#ff8063',
            majorDot: '#8fd5dc',
            placeDot: '#d5dfd8',
            dotStroke: 'rgba(10,15,13,.96)',
            textStroke: 'rgba(8,13,11,.94)',
            capitalText: '#fff2eb',
            majorText: '#f3f8f5',
            placeText: '#e3ece6',
            countryStroke: 'rgba(8,13,11,.9)',
            regionStroke: 'rgba(8,13,11,.9)',
            countryText: 'rgba(245,249,246,.9)',
            regionText: 'rgba(226,237,230,.88)',
          }
        : darkTheme
          ? {
              capitalDot: '#ff8a72',
              majorDot: '#8bc2ca',
              placeDot: '#a5b7b9',
              dotStroke: 'rgba(18,25,24,.96)',
              textStroke: 'rgba(20,27,26,.96)',
              capitalText: '#fff2ea',
              majorText: '#e6f1f0',
              placeText: '#d2ddda',
              countryStroke: 'rgba(21,28,27,.9)',
              regionStroke: 'rgba(20,27,26,.9)',
              countryText: 'rgba(218,228,222,.84)',
              regionText: 'rgba(196,211,203,.82)',
            }
          : {
              capitalDot: '#b94d45',
              majorDot: '#496b76',
              placeDot: '#70858a',
              dotStroke: 'rgba(255,255,255,.98)',
              textStroke: 'rgba(255,255,255,.98)',
              capitalText: '#30393c',
              majorText: '#334b52',
              placeText: '#485c61',
              countryStroke: 'rgba(250,249,244,.94)',
              regionStroke: 'rgba(255,255,255,.92)',
              countryText: 'rgba(66,83,87,.84)',
              regionText: 'rgba(77,92,88,.82)',
            };

      const mapZoom = map.getZoom();
      const labelZoom = labelZoomForMode(mode, mapZoom);
      const visibleBounds = map.getBounds().pad(0.18);
      const visiblePlaces = findSettlementsInBounds(
        payload,
        visibleBounds.getWest(),
        MAP_HEIGHT - visibleBounds.getNorth(),
        visibleBounds.getEast(),
        MAP_HEIGHT - visibleBounds.getSouth(),
      );
      const queriedAt = performance.now();
      const labels = buildLabels(payload, visiblePlaces, labelZoom);
      const labelsBuiltAt = performance.now();
      const occupied = new Map<number, Box[]>();
      const accepted: Array<{
        label: DrawLabel;
        point: { x: number; y: number };
        box: Box;
        font: string;
      }> = [];
      const pixelOrigin = map.getPixelOrigin();
      const projectedOrigin = map.project([0, 0], mapZoom);
      const xScale = map.project([0, 1], mapZoom).x - projectedOrigin.x;
      const yScale = map.project([1, 0], mapZoom).y - projectedOrigin.y;

      for (const label of labels) {
        if (accepted.length >= MAX_VISIBLE_LABELS) break;
        const layerX = Math.round(projectedOrigin.x + label.x * xScale) - pixelOrigin.x;
        const layerY = Math.round(projectedOrigin.y + (MAP_HEIGHT - label.y) * yScale) - pixelOrigin.y;
        const point = { x: layerX - topLeft.x, y: layerY - topLeft.y };
        if (point.x < -80 || point.y < -30 || point.x > width + 80 || point.y > height + 30) continue;

        const majorPlace = label.kind === 'place'
          && (label.capital || (label.population ?? 0) >= 100_000 || (label.rank ?? 10) <= 3);
        const mediumPlace = label.kind === 'place'
          && ((label.population ?? 0) >= 10_000 || (label.rank ?? 10) <= 6);
        const font = label.kind === 'country'
          ? '600 11.5px "Segoe UI", Arial, sans-serif'
          : label.kind === 'region'
            ? '500 10px "Segoe UI", Arial, sans-serif'
            : majorPlace
              ? `${label.capital ? 650 : 600} ${label.capital ? 11.5 : 11}px "Segoe UI", Arial, sans-serif`
              : mediumPlace
                ? '550 10px "Segoe UI", Arial, sans-serif'
                : '450 9.5px "Segoe UI", Arial, sans-serif';
        const value = label.kind === 'country' ? label.name.toLocaleUpperCase('ru') : label.name;
        const averageCharacterWidth = label.kind === 'country'
          ? 6.5
          : label.kind === 'region'
            ? 5.5
            : majorPlace
              ? 5.9
              : mediumPlace ? 5.3 : 4.9;
        const textWidth = value.length * averageCharacterWidth;
        const dotOffset = label.kind === 'place' ? 6.5 : 0;
        const halfHeight = majorPlace || label.kind !== 'place' ? 8.5 : 7.5;
        const box: Box = {
          left: point.x - (label.kind === 'place' ? 3.5 : textWidth / 2 + 4),
          top: point.y - halfHeight,
          right: point.x + (label.kind === 'place' ? dotOffset + textWidth + 3.5 : textWidth / 2 + 4),
          bottom: point.y + halfHeight,
        };
        const cells = boxCells(box);
        const collision = cells.some((cell) => occupied.get(cell)?.some((other) => boxesOverlap(box, other)));
        if (collision) continue;
        for (const cell of cells) {
          const entries = occupied.get(cell);
          if (entries) entries.push(box);
          else occupied.set(cell, [box]);
        }
        accepted.push({ label: { ...label, name: value }, point, box, font });
      }
      const layoutFinishedAt = performance.now();

      for (const { label, point, font } of accepted) {
        context.font = font;
        if (label.kind === 'place') {
          const majorPlace = label.capital
            || (label.population ?? 0) >= 100_000
            || (label.rank ?? 10) <= 3;
          context.beginPath();
          context.arc(point.x, point.y, label.capital ? 3 : majorPlace ? 2.25 : 1.65, 0, Math.PI * 2);
          context.fillStyle = label.capital
            ? palette.capitalDot
            : majorPlace ? palette.majorDot : palette.placeDot;
          context.fill();
          context.lineWidth = majorPlace ? 1.25 : 1;
          context.strokeStyle = palette.dotStroke;
          context.stroke();
          context.textAlign = 'left';
          context.lineWidth = baseLayer === 'satellite'
            ? (majorPlace ? 3.2 : 2.8)
            : (majorPlace ? 3 : 2.6);
          context.strokeStyle = palette.textStroke;
          context.strokeText(label.name, point.x + 6.5, point.y);
          context.fillStyle = label.capital
            ? palette.capitalText
            : majorPlace ? palette.majorText : palette.placeText;
          context.fillText(label.name, point.x + 6.5, point.y);
        } else {
          context.textAlign = 'center';
          context.lineWidth = label.kind === 'country' ? 3.8 : 2.8;
          context.strokeStyle = label.kind === 'country' ? palette.countryStroke : palette.regionStroke;
          context.strokeText(label.name, point.x, point.y);
          context.fillStyle = label.kind === 'country' ? palette.countryText : palette.regionText;
          context.fillText(label.name, point.x, point.y);
        }
      }
      canvas.dataset.visibleLabels = String(accepted.length);
      canvas.dataset.visibleSettlements = String(accepted.filter(({ label }) => label.kind === 'place').length);
      canvas.dataset.candidateSettlements = String(visiblePlaces.length);
      canvas.dataset.totalSettlements = String(payload.places.length);
      canvas.dataset.zoom = mapZoom.toFixed(2);
      canvas.dataset.labelZoom = labelZoom.toFixed(2);
      canvas.dataset.layerMode = mode;
      canvas.dataset.baseLayer = baseLayer;
      canvas.dataset.queryMs = (queriedAt - startedAt).toFixed(1);
      canvas.dataset.buildMs = (labelsBuiltAt - queriedAt).toFixed(1);
      canvas.dataset.layoutMs = (layoutFinishedAt - labelsBuiltAt).toFixed(1);
      canvas.dataset.renderMs = (performance.now() - startedAt).toFixed(1);
    };

    const scheduleRender = () => {
      if (!frame) frame = window.requestAnimationFrame(render);
    };
    map.on('zoom zoomend moveend resize viewreset', scheduleRender);
    window.addEventListener(COLOR_THEME_EVENT, scheduleRender);
    render();

    return () => {
      map.off('zoom zoomend moveend resize viewreset', scheduleRender);
      window.removeEventListener(COLOR_THEME_EVENT, scheduleRender);
      if (frame) window.cancelAnimationFrame(frame);
      canvas.remove();
    };
  }, [baseLayer, map, mode, payload]);

  return null;
}
