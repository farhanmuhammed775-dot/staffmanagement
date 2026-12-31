import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import { MapPin, ExternalLink } from 'lucide-react';
import type { AttendanceRecord } from '../../types';
import { formatDate, formatTime } from '../../lib/format';

interface AttendanceMapProps {
  record: AttendanceRecord;
}

export const AttendanceMap: React.FC<AttendanceMapProps> = ({ record }) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);

  const hasIn = record.check_in_lat != null && record.check_in_lng != null;
  const hasOut = record.check_out_lat != null && record.check_out_lng != null;

  useEffect(() => {
    if (!containerRef.current || (!hasIn && !hasOut)) return;

    if (mapRef.current) {
      mapRef.current.remove();
      mapRef.current = null;
    }

    const startLat = hasIn ? record.check_in_lat! : record.check_out_lat!;
    const startLng = hasIn ? record.check_in_lng! : record.check_out_lng!;

    const map = L.map(containerRef.current, {
      center: [startLat, startLng],
      zoom: 15,
      scrollWheelZoom: false,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map);

    const bounds: L.LatLngExpression[] = [];

    if (hasIn) {
      const pt: L.LatLngExpression = [record.check_in_lat!, record.check_in_lng!];
      bounds.push(pt);
      const inIcon = L.divIcon({
        className: '',
        html: `<div style="width:26px;height:26px;border-radius:9999px;background:#059669;border:3px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,0.3);display:flex;align-items:center;justify-content:center;color:#fff;font-size:11px;font-weight:700;">IN</div>`,
        iconSize: [26, 26],
        iconAnchor: [13, 13],
      });
      L.marker(pt, { icon: inIcon })
        .addTo(map)
        .bindPopup(
          `<strong>Check-In</strong><br/>${formatTime(record.check_in_time)}<br/>Accuracy: ±${Math.round(record.check_in_accuracy || 0)}m`
        )
        .openPopup();
      if (record.check_in_accuracy) {
        L.circle(pt, {
          radius: Math.min(record.check_in_accuracy, 500),
          color: '#059669',
          fillColor: '#10B981',
          fillOpacity: 0.14,
          weight: 1,
        }).addTo(map);
      }
    }

    if (hasOut) {
      const pt: L.LatLngExpression = [record.check_out_lat!, record.check_out_lng!];
      bounds.push(pt);
      const outIcon = L.divIcon({
        className: '',
        html: `<div style="width:28px;height:28px;border-radius:9999px;background:#0B1F3A;border:3px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,0.3);display:flex;align-items:center;justify-content:center;color:#fff;font-size:10px;font-weight:700;">OUT</div>`,
        iconSize: [28, 28],
        iconAnchor: [14, 14],
      });
      L.marker(pt, { icon: outIcon })
        .addTo(map)
        .bindPopup(
          `<strong>Check-Out</strong><br/>${formatTime(record.check_out_time)}<br/>Accuracy: ±${Math.round(record.check_out_accuracy || 0)}m`
        );
    }

    if (bounds.length > 1) {
      map.fitBounds(L.latLngBounds(bounds), { padding: [50, 50], maxZoom: 16 });
    }

    mapRef.current = map;
    setTimeout(() => map.invalidateSize(), 150);

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, [record, hasIn, hasOut]);

  if (!hasIn && !hasOut) {
    return (
      <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-center text-sm text-slate-500">
        <MapPin className="h-6 w-6 mx-auto mb-2 text-slate-400" />
        No GPS coordinates were captured for this attendance record.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
        <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3">
          <div className="flex items-center justify-between font-bold text-emerald-800">
            <span>Check-In GPS</span>
            {hasIn && (
              <a
                href={`https://www.google.com/maps?q=${record.check_in_lat},${record.check_in_lng}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 underline"
              >
                Open <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>
          {hasIn ? (
            <p className="mt-1 text-emerald-900">
              {record.check_in_lat!.toFixed(5)}, {record.check_in_lng!.toFixed(5)} (±
              {Math.round(record.check_in_accuracy || 0)}m) • {formatDate(record.date)} {formatTime(record.check_in_time)}
            </p>
          ) : (
            <p className="mt-1 text-slate-500">Not recorded</p>
          )}
        </div>
        <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
          <div className="flex items-center justify-between font-bold text-[#0B1F3A]">
            <span>Check-Out GPS</span>
            {hasOut && (
              <a
                href={`https://www.google.com/maps?q=${record.check_out_lat},${record.check_out_lng}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 underline"
              >
                Open <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>
          {hasOut ? (
            <p className="mt-1 text-slate-700">
              {record.check_out_lat!.toFixed(5)}, {record.check_out_lng!.toFixed(5)} (±
              {Math.round(record.check_out_accuracy || 0)}m) • {formatTime(record.check_out_time)}
            </p>
          ) : (
            <p className="mt-1 text-slate-500">Pending / not recorded</p>
          )}
        </div>
      </div>
      <div
        ref={containerRef}
        className="w-full h-72 sm:h-80 rounded-xl border border-slate-200 overflow-hidden bg-slate-100"
      />
    </div>
  );
};
