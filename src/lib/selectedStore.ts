// Global selected store persistence + per-session distance cache

export interface SelectedStoreState {
  shopId: string;
  shopName: string;
  address?: string;
  city?: string;
  pincode?: string;
  phone?: string | null;
  openingHours?: string | null;
  distanceKm?: number;
}

const STORAGE_KEY = 'mbm_selected_store';
const DISTANCE_CACHE_KEY = 'mbm_store_distance_cache_v1';

export function getSelectedStore(): SelectedStoreState | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed?.shopId && parsed?.shopName ? parsed : null;
  } catch {
    return null;
  }
}

export function setSelectedStore(store: SelectedStoreState | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (store) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
    } else {
      localStorage.removeItem(STORAGE_KEY);
    }
    window.dispatchEvent(new CustomEvent('mbm_store_selected', { detail: store }));
  } catch {}
}

export function getCachedStoresForCoords<T>(lat: number, lng: number): T[] | null {
  if (typeof window === 'undefined') return null;
  try {
    const key = `${lat.toFixed(3)},${lng.toFixed(3)}`;
    const raw = sessionStorage.getItem(DISTANCE_CACHE_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw);
    return Array.isArray(map?.[key]) ? (map[key] as T[]) : null;
  } catch {
    return null;
  }
}

export function setCachedStoresForCoords<T>(lat: number, lng: number, stores: T[]): void {
  if (typeof window === 'undefined') return;
  try {
    const key = `${lat.toFixed(3)},${lng.toFixed(3)}`;
    const raw = sessionStorage.getItem(DISTANCE_CACHE_KEY);
    const map = raw ? JSON.parse(raw) : {};
    map[key] = stores;
    sessionStorage.setItem(DISTANCE_CACHE_KEY, JSON.stringify(map));
  } catch {}
}
