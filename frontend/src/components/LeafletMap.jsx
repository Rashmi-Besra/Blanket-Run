import { useEffect, useRef } from 'react';
import L from 'leaflet';

// Fix default marker icon paths for Vite bundling
delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl:
    'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
  iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
  shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
});

function createPinIcon(color, label) {
  return L.divIcon({
    className: 'custom-pin',
    html: `<div style="background:${color};color:#fff;font-weight:700;font-size:11px;padding:3px 7px;border-radius:999px;border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.35);white-space:nowrap;">${label}</div>`,
    iconSize: [70, 24],
    iconAnchor: [35, 12],
  });
}

/**
 * Reusable Leaflet + OpenStreetMap component.
 * Supports:
 *  - markers: [{ lat, lng, label, color }]
 *  - onPickLocation: (lat, lng) => void (enables tap-to-drop-pin)
 */
export default function LeafletMap({
  center = [28.6139, 77.209],
  zoom = 12,
  markers = [],
  onPickLocation,
  height = 230,
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const layerRef = useRef(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center,
      zoom,
      zoomControl: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);

    layerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const handleClick = (e) => {
      if (onPickLocation) {
        onPickLocation(
          Number(e.latlng.lat.toFixed(5)),
          Number(e.latlng.lng.toFixed(5))
        );
      }
    };

    map.on('click', handleClick);
    return () => map.off('click', handleClick);
  }, [onPickLocation]);

  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer) return;

    layer.clearLayers();
    const validMarkers = markers.filter((m) => m.lat != null && m.lng != null);

    validMarkers.forEach((m) => {
      L.marker([m.lat, m.lng], {
        icon: createPinIcon(m.color || '#0284c7', m.label || 'Pin'),
      }).addTo(layer);
    });

    if (validMarkers.length > 1) {
      const bounds = L.latLngBounds(validMarkers.map((m) => [m.lat, m.lng]));
      map.fitBounds(bounds, { padding: [30, 30], maxZoom: 14 });
    } else if (validMarkers.length === 1) {
      map.setView([validMarkers[0].lat, validMarkers[0].lng], zoom);
    } else {
      map.setView(center, zoom);
    }
  }, [markers, center, zoom]);

  return (
    <div
      ref={containerRef}
      className="map-frame"
      style={{ height: `${height}px` }}
    />
  );
}
