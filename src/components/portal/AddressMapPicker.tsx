"use client";

import { useEffect, useRef } from "react";
import { ensureMaps } from "@/lib/maps";

/**
 * A small map with a single draggable pin, so the customer can visually confirm — and
 * fine-tune — exactly where they want the delivery. Dragging updates the coordinates.
 */
export default function AddressMapPicker({
  lat,
  lng,
  onChange,
}: {
  lat: number;
  lng: number;
  onChange: (lat: number, lng: number) => void;
}) {
  const divRef = useRef<HTMLDivElement>(null);
  const map = useRef<google.maps.Map | null>(null);
  const marker = useRef<google.maps.Marker | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  // Init once.
  useEffect(() => {
    if (!divRef.current) return;
    let cancelled = false;
    ensureMaps().then((g) => {
      if (!g || cancelled || !divRef.current) return;
      map.current = new g.maps.Map(divRef.current, {
        center: { lat, lng },
        zoom: 16,
        disableDefaultUI: true,
        zoomControl: true,
        clickableIcons: false,
      });
      marker.current = new g.maps.Marker({
        position: { lat, lng },
        map: map.current,
        draggable: true,
        title: "Arrastra para ajustar",
      });
      marker.current.addListener("dragend", () => {
        const p = marker.current!.getPosition();
        if (p) onChangeRef.current(p.lat(), p.lng());
      });
      // Clicking the map also moves the pin.
      map.current.addListener("click", (e: google.maps.MapMouseEvent) => {
        if (e.latLng) {
          marker.current!.setPosition(e.latLng);
          onChangeRef.current(e.latLng.lat(), e.latLng.lng());
        }
      });
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Recenter/move the pin when coordinates change from autocomplete/geocoding.
  useEffect(() => {
    if (!map.current || !marker.current) return;
    const pos = { lat, lng };
    marker.current.setPosition(pos);
    map.current.panTo(pos);
  }, [lat, lng]);

  return (
    <div
      ref={divRef}
      style={{ width: "100%", height: 170, borderRadius: 14, overflow: "hidden", background: "rgb(var(--ink-rgb) / .06)" }}
    />
  );
}
