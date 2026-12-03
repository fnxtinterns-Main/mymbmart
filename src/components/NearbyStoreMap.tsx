'use client';

import React, { useEffect, useRef, useState } from 'react';
import type { NearbyStoreItem } from './ShopByStoreModal';

interface NearbyStoreMapProps {
  stores: NearbyStoreItem[];
  userCoords: { latitude: number; longitude: number };
  selectedStoreId: string | null;
  activeOrderStoreId: string | null;
  showPlacesFallback: boolean;
  onSelectMarker: (store: NearbyStoreItem) => void;
  onChooseStore: (store: NearbyStoreItem) => void;
  onOrderFromHere: (store: NearbyStoreItem) => void;
  onPlaceSelected: (coords: { latitude: number; longitude: number; address: string; pincode: string }) => void;
}

// Remember to restrict NEXT_PUBLIC_GOOGLE_MAPS_API_KEY by HTTP referrer in Google Cloud Console.
let mapsLoaderPromise: Promise<any> | null = null;
let leafletLoaderPromise: Promise<any> | null = null;

function loadGoogleMapsApi(apiKey: string): Promise<any> {
  if (typeof window === 'undefined') return Promise.reject(new Error('No window'));
  if ((window as any).google?.maps) return Promise.resolve((window as any).google.maps);
  if (mapsLoaderPromise) return mapsLoaderPromise;

  mapsLoaderPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}&libraries=places`;
    script.async = true;
    script.defer = true;
    script.onload = () => {
      if ((window as any).google?.maps) resolve((window as any).google.maps);
      else reject(new Error('Google Maps failed to initialize'));
    };
    script.onerror = () => reject(new Error('Failed to load Google Maps script'));
    document.head.appendChild(script);
  });

  return mapsLoaderPromise;
}

function loadLeafletApi(): Promise<any> {
  if (typeof window === 'undefined') return Promise.reject(new Error('No window'));
  if ((window as any).L) return Promise.resolve((window as any).L);
  if (leafletLoaderPromise) return leafletLoaderPromise;

  leafletLoaderPromise = new Promise((resolve, reject) => {
    if (!document.querySelector('link[href*="leaflet.css"]')) {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
      document.head.appendChild(link);
    }

    const script = document.createElement('script');
    script.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
    script.async = true;
    script.defer = true;
    script.onload = () => {
      if ((window as any).L) resolve((window as any).L);
      else reject(new Error('Leaflet failed to initialize'));
    };
    script.onerror = () => reject(new Error('Failed to load map library'));
    document.head.appendChild(script);
  });

  return leafletLoaderPromise;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildInfoWindowHtml(store: NearbyStoreItem, isSelected: boolean): string {
  return `
    <div style="color:#0f172a;background:#ffffff;padding:4px 2px;max-width:230px;font-family:system-ui,sans-serif;">
      <div style="font-weight:800;font-size:13px;margin-bottom:3px;color:#064e3b;">${escapeHtml(store.shopName)}</div>
      <div style="font-size:11px;color:#334155;margin-bottom:4px;">${escapeHtml(store.address)}</div>
      <div style="font-size:11px;color:#475569;margin-bottom:6px;">
        ${store.distanceKm} km away${store.phone ? ` • ${escapeHtml(store.phone)}` : ''}
        ${store.openingHours ? `<br/>Hours: ${escapeHtml(store.openingHours)}` : ''}
      </div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;">
        <button id="mbm-iw-select-${escapeHtml(store.shopId)}" style="background:${isSelected ? '#059669' : '#064e3b'};color:#ffffff;border:none;border-radius:6px;padding:5px 9px;font-size:11px;font-weight:700;cursor:pointer;">
          ${isSelected ? 'Selected ✓' : 'Select this store'}
        </button>
        <button id="mbm-iw-order-${escapeHtml(store.shopId)}" style="background:#f59e0b;color:#0f172a;border:none;border-radius:6px;padding:5px 9px;font-size:11px;font-weight:700;cursor:pointer;">
          Order from here
        </button>
      </div>
    </div>
  `;
}

export const NearbyStoreMap: React.FC<NearbyStoreMapProps> = ({
  stores,
  userCoords,
  selectedStoreId,
  activeOrderStoreId,
  showPlacesFallback,
  onSelectMarker,
  onChooseStore,
  onOrderFromHere,
  onPlaceSelected,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapElRef = useRef<HTMLDivElement | null>(null);
  const autocompleteInputRef = useRef<HTMLInputElement | null>(null);
  const mapInstanceRef = useRef<any>(null);
  const infoWindowRef = useRef<any>(null);
  const markersRef = useRef<Map<string, any>>(new Map());
  const clusterMarkersRef = useRef<any[]>([]);
  const [isInView, setIsInView] = useState(false);
  const [mapsReady, setMapsReady] = useState(false);
  const [mapMode, setMapMode] = useState<'google' | 'leaflet'>('google');
  const [mapsError, setMapsError] = useState<string | null>(null);
  const [fallbackQuery, setFallbackQuery] = useState('');

  const apiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || '';

  // Lazy-load map only when container enters the viewport
  useEffect(() => {
    const el = containerRef.current;
    if (!el || isInView) return;
    if (typeof IntersectionObserver === 'undefined') {
      setIsInView(true);
      return;
    }
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setIsInView(true);
          obs.disconnect();
        }
      },
      { threshold: 0.05 }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [isInView]);

  // Initialize Google Maps if API key is set, otherwise Leaflet/OpenStreetMap
  useEffect(() => {
    if (!isInView || !mapElRef.current) return;
    let cancelled = false;

    if (apiKey) {
      loadGoogleMapsApi(apiKey)
        .then((maps) => {
          if (cancelled || !mapElRef.current) return;
          if (!mapInstanceRef.current) {
            mapInstanceRef.current = new maps.Map(mapElRef.current, {
              center: { lat: userCoords.latitude, lng: userCoords.longitude },
              zoom: 12,
              mapTypeControl: false,
              streetViewControl: false,
              fullscreenControl: true,
            });
            infoWindowRef.current = new maps.InfoWindow();
          }
          setMapMode('google');
          setMapsReady(true);
          setMapsError(null);
        })
        .catch((err) => {
          if (!cancelled) setMapsError(err.message || 'Unable to load Google Maps.');
        });
    } else {
      loadLeafletApi()
        .then((L) => {
          if (cancelled || !mapElRef.current) return;
          if (!mapInstanceRef.current) {
            const map = L.map(mapElRef.current, { attributionControl: false }).setView(
              [userCoords.latitude, userCoords.longitude],
              12
            );
            L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
              attribution: '&copy; OpenStreetMap contributors',
              maxZoom: 19,
            }).addTo(map);
            mapInstanceRef.current = map;
          }
          setMapMode('leaflet');
          setMapsReady(true);
          setMapsError(null);
        })
        .catch((err) => {
          if (!cancelled) setMapsError(err.message || 'Unable to load interactive map.');
        });
    }

    return () => {
      cancelled = true;
    };
  }, [isInView, apiKey, userCoords.latitude, userCoords.longitude]);

  // Wire Google Places Autocomplete fallback when Google Maps is active and geolocation is denied
  useEffect(() => {
    if (!mapsReady || mapMode !== 'google' || !showPlacesFallback || !autocompleteInputRef.current) return;
    const maps = (window as any).google?.maps;
    if (!maps?.places) return;

    const ac = new maps.places.Autocomplete(autocompleteInputRef.current, {
      componentRestrictions: { country: 'in' },
      fields: ['geometry', 'formatted_address', 'address_components'],
    });

    const listener = ac.addListener('place_changed', () => {
      const place = ac.getPlace();
      const loc = place?.geometry?.location;
      if (!loc) return;
      const pinComp = place.address_components?.find((c: any) => c.types?.includes('postal_code'));
      onPlaceSelected({
        latitude: loc.lat(),
        longitude: loc.lng(),
        address: place.formatted_address || autocompleteInputRef.current?.value || '',
        pincode: pinComp?.short_name || '',
      });
    });

    return () => {
      if (listener?.remove) listener.remove();
    };
  }, [mapsReady, mapMode, showPlacesFallback, onPlaceSelected]);

  // Render markers for Google Maps or Leaflet
  useEffect(() => {
    if (!mapsReady || !mapInstanceRef.current) return;

    if (mapMode === 'leaflet') {
      const L = (window as any).L;
      const map = mapInstanceRef.current;

      markersRef.current.forEach((m) => m.remove());
      markersRef.current.clear();

      // User location pin
      const userMarker = L.circleMarker([userCoords.latitude, userCoords.longitude], {
        radius: 7,
        color: '#064e3b',
        fillColor: '#10b981',
        fillOpacity: 0.9,
        weight: 2,
      })
        .addTo(map)
        .bindTooltip('Your Location');
      clusterMarkersRef.current = [userMarker];

      stores.forEach((store) => {
        const marker = L.marker([store.latitude, store.longitude]).addTo(map);
        const bindPopupEvents = () => {
          setTimeout(() => {
            document.getElementById(`mbm-iw-select-${store.shopId}`)?.addEventListener('click', () => onChooseStore(store));
            document.getElementById(`mbm-iw-order-${store.shopId}`)?.addEventListener('click', () => onOrderFromHere(store));
          }, 0);
        };
        marker.bindPopup(buildInfoWindowHtml(store, activeOrderStoreId === store.shopId));
        marker.on('click', () => {
          onSelectMarker(store);
          bindPopupEvents();
        });
        marker.on('popupopen', bindPopupEvents);
        markersRef.current.set(store.shopId, marker);
      });

      if (stores.length > 0) {
        const bounds = L.latLngBounds([
          [userCoords.latitude, userCoords.longitude],
          ...stores.map((s) => [s.latitude, s.longitude]),
        ]);
        map.fitBounds(bounds, { padding: [30, 30], maxZoom: 13 });
      }

      return () => {
        clusterMarkersRef.current.forEach((m) => m.remove?.());
        clusterMarkersRef.current = [];
      };
    }

    const maps = (window as any).google.maps;
    const map = mapInstanceRef.current;

    const openStoreInfoWindow = (store: NearbyStoreItem, anchor: any) => {
      if (!infoWindowRef.current) return;
      infoWindowRef.current.setContent(buildInfoWindowHtml(store, activeOrderStoreId === store.shopId));
      infoWindowRef.current.open(map, anchor);
      maps.event.addListenerOnce(infoWindowRef.current, 'domready', () => {
        document.getElementById(`mbm-iw-select-${store.shopId}`)?.addEventListener('click', () => onChooseStore(store));
        document.getElementById(`mbm-iw-order-${store.shopId}`)?.addEventListener('click', () => onOrderFromHere(store));
      });
    };

    const renderMarkers = () => {
      markersRef.current.forEach((m) => m.setMap(null));
      markersRef.current.clear();
      clusterMarkersRef.current.forEach((m) => m.setMap(null));
      clusterMarkersRef.current = [];

      const zoom = map.getZoom() ?? 12;
      if (zoom <= 10 && stores.length > 3) {
        const grid = new Map<string, NearbyStoreItem[]>();
        for (const s of stores) {
          const key = `${Math.round(s.latitude * 10)}:${Math.round(s.longitude * 10)}`;
          const arr = grid.get(key) || [];
          arr.push(s);
          grid.set(key, arr);
        }
        grid.forEach((group) => {
          const avgLat = group.reduce((a, b) => a + b.latitude, 0) / group.length;
          const avgLng = group.reduce((a, b) => a + b.longitude, 0) / group.length;
          if (group.length === 1) {
            const s = group[0];
            const marker = new maps.Marker({ position: { lat: s.latitude, lng: s.longitude }, map, title: s.shopName });
            marker.addListener('click', () => {
              onSelectMarker(s);
              openStoreInfoWindow(s, marker);
            });
            markersRef.current.set(s.shopId, marker);
          } else {
            const clusterMarker = new maps.Marker({
              position: { lat: avgLat, lng: avgLng },
              map,
              label: { text: String(group.length), color: '#ffffff', fontWeight: 'bold' },
              title: `${group.length} stores in this area`,
            });
            clusterMarker.addListener('click', () => {
              map.setCenter({ lat: avgLat, lng: avgLng });
              map.setZoom(13);
            });
            clusterMarkersRef.current.push(clusterMarker);
          }
        });
        return;
      }

      stores.forEach((store) => {
        const marker = new maps.Marker({
          position: { lat: store.latitude, lng: store.longitude },
          map,
          title: store.shopName,
        });
        marker.addListener('click', () => {
          onSelectMarker(store);
          openStoreInfoWindow(store, marker);
        });
        markersRef.current.set(store.shopId, marker);
      });
    };

    renderMarkers();
    const zoomListener = map.addListener('zoom_changed', renderMarkers);

    return () => {
      if (zoomListener?.remove) zoomListener.remove();
    };
  }, [mapsReady, mapMode, stores, userCoords.latitude, userCoords.longitude, activeOrderStoreId, onSelectMarker, onChooseStore, onOrderFromHere]);

  // Pan map & open InfoWindow when user clicks a store card
  useEffect(() => {
    if (!mapsReady || !selectedStoreId || !mapInstanceRef.current) return;
    const store = stores.find((s) => s.shopId === selectedStoreId);
    const marker = markersRef.current.get(selectedStoreId);
    if (!store) return;

    if (mapMode === 'leaflet') {
      mapInstanceRef.current.setView([store.latitude, store.longitude], 14, { animate: true });
      marker?.openPopup?.();
      return;
    }

    mapInstanceRef.current.panTo({ lat: store.latitude, lng: store.longitude });
    if ((mapInstanceRef.current.getZoom() ?? 12) < 13) {
      mapInstanceRef.current.setZoom(13);
    }
    if (marker) {
      (window as any).google?.maps?.event?.trigger(marker, 'click');
    }
  }, [mapsReady, mapMode, selectedStoreId, stores]);

  const handleFallbackSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fallbackQuery.trim()) return;
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=in&q=${encodeURIComponent(fallbackQuery.trim())}`
      );
      const rows = await res.json();
      if (Array.isArray(rows) && rows[0]?.lat && rows[0]?.lon) {
        onPlaceSelected({
          latitude: parseFloat(rows[0].lat),
          longitude: parseFloat(rows[0].lon),
          address: rows[0].display_name || fallbackQuery.trim(),
          pincode: '',
        });
      }
    } catch {}
  };

  return (
    <div ref={containerRef} className="w-full space-y-2">
      {showPlacesFallback &&
        (mapMode === 'google' ? (
          <div>
            <label htmlFor="mbm-places-autocomplete" className="sr-only">
              Search your delivery address
            </label>
            <input
              id="mbm-places-autocomplete"
              ref={autocompleteInputRef}
              type="text"
              placeholder="Location denied — search your street, area, or pincode..."
              aria-label="Search delivery address"
              className="w-full px-3.5 py-2.5 rounded-xl border border-amber-300 bg-amber-50/40 text-xs font-semibold text-slate-900 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>
        ) : (
          <form onSubmit={handleFallbackSearch} className="flex gap-2">
            <input
              type="text"
              value={fallbackQuery}
              onChange={(e) => setFallbackQuery(e.target.value)}
              placeholder="Location denied — search your street, area, or pincode..."
              aria-label="Search delivery address"
              className="flex-1 px-3.5 py-2 rounded-xl border border-amber-300 bg-amber-50/40 text-xs font-semibold text-slate-900 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
            <button
              type="submit"
              className="px-3 py-2 rounded-xl bg-[#064E3B] text-white text-xs font-bold cursor-pointer"
            >
              Search
            </button>
          </form>
        ))}

      {mapsError ? (
        <div className="h-[40vh] lg:h-[420px] rounded-2xl border border-slate-200 bg-slate-100 flex flex-col items-center justify-center p-4 text-center">
          <p className="text-xs font-bold text-slate-700 mb-1">Interactive Map Unavailable</p>
          <p className="text-[11px] text-slate-500 max-w-sm">{mapsError}</p>
        </div>
      ) : (
        <div
          ref={mapElRef}
          role="region"
          aria-label="Nearby MegaBachatMart stores map"
          className="w-full h-[40vh] lg:h-[420px] rounded-2xl border border-slate-200 bg-slate-100 overflow-hidden z-0"
        />
      )}
    </div>
  );
};
