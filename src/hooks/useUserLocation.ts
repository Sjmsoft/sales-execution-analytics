import { useState, useEffect, useCallback, useRef } from "react";
import { getCurrentPosition, formatGpsError, distanceInMeters } from "../pages/visits/visitsUtils";

export type UserLiveLocation = {
  latitude: number;
  longitude: number;
  accuracy: number | null;
  timestamp: number;
  label?: string;
};

export type LocationPermissionState = "granted" | "prompt" | "denied" | "unsupported" | "unknown";

const STORAGE_KEY_PREFIX = "penedge_user_live_coords";

// In-flight deduplication across concurrent callers
let inFlightLocationPromise: Promise<UserLiveLocation | null> | null = null;

/**
 * Filter and stabilize GPS coordinates against sensor micro-jitter and cell-tower bouncing.
 * If user has moved < 15m (stationary), damp jitter with an exponential moving average.
 * If candidate reading has degraded accuracy, reject it in favor of known satellite lock.
 */
export function stabilizeUserLocation(
  current: UserLiveLocation | null,
  candidate: UserLiveLocation
): UserLiveLocation {
  if (!current) {
    return candidate;
  }

  const distMeters = distanceInMeters(
    { latitude: current.latitude, longitude: current.longitude },
    { latitude: candidate.latitude, longitude: candidate.longitude }
  );

  // 1. Accuracy degradation guard: Reject low-accuracy jumps (e.g. WiFi/cell tower fallback)
  // when an established high-accuracy satellite fix is already locked
  if (
    current.accuracy !== null &&
    candidate.accuracy !== null &&
    candidate.accuracy > 40 &&
    candidate.accuracy > current.accuracy * 2 &&
    distMeters < candidate.accuracy
  ) {
    return {
      ...current,
      timestamp: candidate.timestamp,
    };
  }

  // 2. Stationary jitter damping: If device moved less than 15 meters, apply exponential moving
  // average to eliminate micro-fluctuations so distances and coordinates stay completely stable
  if (distMeters < 15) {
    const smoothedLat = Number((current.latitude * 0.85 + candidate.latitude * 0.15).toFixed(6));
    const smoothedLng = Number((current.longitude * 0.85 + candidate.longitude * 0.15).toFixed(6));
    const bestAcc =
      current.accuracy !== null && candidate.accuracy !== null
        ? Math.min(current.accuracy, candidate.accuracy)
        : candidate.accuracy ?? current.accuracy;

    return {
      latitude: smoothedLat,
      longitude: smoothedLng,
      accuracy: bestAcc,
      timestamp: candidate.timestamp,
      label: candidate.label || current.label,
    };
  }

  // 3. Genuine physical movement (> 15m): update to new coordinates
  return candidate;
}

export function useUserLocation(userId?: string | null) {
  const [userLocation, setUserLocation] = useState<UserLiveLocation | null>(() => {
    try {
      const storageKey = userId ? `${STORAGE_KEY_PREFIX}_${userId}` : STORAGE_KEY_PREFIX;
      const cached = localStorage.getItem(storageKey) || localStorage.getItem(STORAGE_KEY_PREFIX);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (typeof parsed.latitude === "number" && typeof parsed.longitude === "number") {
          return parsed;
        }
      }
    } catch {
      // Ignore parse errors
    }
    return null;
  });

  const [isLocating, setIsLocating] = useState<boolean>(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [permissionState, setPermissionState] = useState<LocationPermissionState>(() => {
    if (typeof navigator === "undefined" || !navigator.geolocation) return "unsupported";
    return "unknown";
  });
  const [lastCalibratedAt, setLastCalibratedAt] = useState<Date | null>(() => {
    return userLocation ? new Date(userLocation.timestamp) : null;
  });

  const userLocationRef = useRef<UserLiveLocation | null>(userLocation);
  userLocationRef.current = userLocation;

  const recalibrate = useCallback(
    async (options?: { timeoutMs?: number; forceStandard?: boolean; maximumAgeMs?: number }): Promise<UserLiveLocation | null> => {
      // If a geolocation acquisition is already in-flight, await the same promise to prevent hardware contention
      if (inFlightLocationPromise) {
        return inFlightLocationPromise;
      }

      setIsLocating(true);
      setLocationError(null);

      const acquisitionPromise = (async () => {
        try {
          const pos = await getCurrentPosition({
            timeoutMs: options?.timeoutMs ?? 10000,
            forceStandard: options?.forceStandard ?? false,
            maximumAgeMs: options?.maximumAgeMs ?? 3000,
          });

          const rawData: UserLiveLocation = {
            latitude: Number(pos.coords.latitude.toFixed(6)),
            longitude: Number(pos.coords.longitude.toFixed(6)),
            accuracy: pos.coords.accuracy ? Math.round(pos.coords.accuracy) : null,
            timestamp: pos.timestamp || Date.now(),
            label: "Your Current Physical Location",
          };

          // Apply sensor stabilization filter
          const stableData = stabilizeUserLocation(userLocationRef.current, rawData);

          setPermissionState("granted");
          setUserLocation(stableData);
          setLastCalibratedAt(new Date());

          try {
            const serialized = JSON.stringify(stableData);
            localStorage.setItem(STORAGE_KEY_PREFIX, serialized);
            if (userId) {
              localStorage.setItem(`${STORAGE_KEY_PREFIX}_${userId}`, serialized);
            }
          } catch {
            // Ignore storage issues
          }

          return stableData;
        } catch (err: unknown) {
          const maybeGeo = err as { code?: number } | null;
          if (maybeGeo && maybeGeo.code === 1) {
            setPermissionState("denied");
          }
          const msg = formatGpsError(err);
          setLocationError(msg);
          console.warn("Unable to acquire live user location:", err);
          return userLocationRef.current;
        } finally {
          setIsLocating(false);
          inFlightLocationPromise = null;
        }
      })();

      inFlightLocationPromise = acquisitionPromise;
      return acquisitionPromise;
    },
    [userId]
  );

  // Check browser geolocation permission state without triggering a prompt.
  // CRITICAL FOR MOBILE (Android Chrome / iOS Safari / PWA):
  // Only auto-acquire location silently if permission is ALREADY "granted".
  // Never call getCurrentPosition() automatically on page load when "prompt" or "unknown",
  // because mobile browsers auto-block unprompted geolocation requests ("Not Allowed").
  useEffect(() => {
    let isMounted = true;
    let permissionStatusRef: PermissionStatus | null = null;

    async function checkPermissionAndAutoAcquire() {
      if (typeof navigator === "undefined" || !navigator.geolocation) {
        if (isMounted) setPermissionState("unsupported");
        return;
      }

      if (navigator.permissions && typeof navigator.permissions.query === "function") {
        try {
          const status = await navigator.permissions.query({
            name: "geolocation" as PermissionName,
          });
          if (!isMounted) return;
          permissionStatusRef = status;
          setPermissionState(status.state as LocationPermissionState);

          status.onchange = () => {
            if (!isMounted) return;
            const nextState = status.state as LocationPermissionState;
            setPermissionState(nextState);
            if (nextState === "granted") {
              setLocationError(null);
              void recalibrate({ timeoutMs: 9000, maximumAgeMs: 10000 });
            }
          };

          if (status.state === "granted") {
            const isStale =
              !userLocationRef.current ||
              Date.now() - userLocationRef.current.timestamp > 5 * 60 * 1000;
            if (isStale) {
              await recalibrate({ timeoutMs: 9000, maximumAgeMs: 10000 });
            }
          }
          return;
        } catch {
          // Permissions API query unsupported on some mobile Safari builds — wait for user tap
        }
      }

      if (isMounted) {
        setPermissionState("prompt");
      }
    }

    void checkPermissionAndAutoAcquire();

    return () => {
      isMounted = false;
      if (permissionStatusRef) {
        permissionStatusRef.onchange = null;
      }
    };
  }, [recalibrate]);

  return {
    userLocation,
    isLocating,
    locationError,
    permissionState,
    lastCalibratedAt,
    recalibrate,
  };
}
