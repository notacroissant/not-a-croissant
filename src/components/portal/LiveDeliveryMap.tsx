"use client";

import { useEffect, useRef, useState } from "react";
import { ensureMaps, mapsEnabled } from "@/lib/maps";

type LatLng = { lat: number; lng: number };

export default function LiveDeliveryMap({
  driver,
  destination,
}: {
  driver: LatLng | null;
  destination: LatLng | null;
}) {
  const divRef = useRef<HTMLDivElement>(null);
  const map = useRef<google.maps.Map | null>(null);
  const driverMarker = useRef<google.maps.Marker | null>(null);
  const destMarker = useRef<google.maps.Marker | null>(null);
  const [failed, setFailed] = useState(false);

  // Initialize the map once.
  useEffect(() => {
    if (!mapsEnabled() || !divRef.current) return;
    let cancelled = false;
    ensureMaps()
      .then((g) => {
        if (!g || cancelled || !divRef.current) return;
        const center = destination ?? driver ?? { lat: 40.7128, lng: -74.006 };
        map.current = new g.maps.Map(divRef.current, {
          center,
          zoom: 13,
          disableDefaultUI: true,
          zoomControl: true,
          clickableIcons: false,
        });
        if (destination) {
          destMarker.current = new g.maps.Marker({
            position: destination,
            map: map.current,
            title: "Tu dirección",
            label: { text: "🏠", fontSize: "18px" },
          });
        }
      })
      .catch(() => setFailed(true));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update the driver marker + viewport as the location streams in.
  useEffect(() => {
    if (!map.current || !driver) return;
    if (!driverMarker.current) {
      driverMarker.current = new google.maps.Marker({
        position: driver,
        map: map.current,
        title: "Repartidor",
        label: { text: "🚗", fontSize: "20px" },
        zIndex: 999,
      });
    } else {
      driverMarker.current.setPosition(driver);
    }
    // Keep both driver and destination in view.
    const bounds = new google.maps.LatLngBounds();
    bounds.extend(driver);
    if (destination) bounds.extend(destination);
    map.current.fitBounds(bounds, 64);
  }, [driver, destination]);

  if (!mapsEnabled() || failed) return null;

  return (
    <div
      ref={divRef}
      style={{ width: "100%", height: 200, borderRadius: 14, overflow: "hidden", marginTop: 10, background: "rgb(var(--ink-rgb) / .06)" }}
    />
  );
}
