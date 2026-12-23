import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { GeoCoordinates } from '../types/obd';

export const BACKGROUND_LOCATION_TASK = 'vehicle-obd-background-location';

let latestCoords: GeoCoordinates | null = null;
let foregroundSub: Location.LocationSubscription | null = null;
let coordsListener: ((coords: GeoCoordinates) => void) | null = null;

function toGeoCoordinates(loc: Location.LocationObject): GeoCoordinates {
  return {
    latitude: Math.round(loc.coords.latitude * 1e6) / 1e6,
    longitude: Math.round(loc.coords.longitude * 1e6) / 1e6,
    altitude:
      loc.coords.altitude !== null && loc.coords.altitude !== undefined
        ? Math.round(loc.coords.altitude * 10) / 10
        : null,
    accuracy:
      loc.coords.accuracy !== null && loc.coords.accuracy !== undefined
        ? Math.round(loc.coords.accuracy * 10) / 10
        : null,
    speedMps:
      loc.coords.speed !== null && loc.coords.speed !== undefined && loc.coords.speed >= 0
        ? Math.round(loc.coords.speed * 100) / 100
        : null,
    heading:
      loc.coords.heading !== null && loc.coords.heading !== undefined && loc.coords.heading >= 0
        ? Math.round(loc.coords.heading * 10) / 10
        : null,
    timestamp: Math.round(loc.timestamp),
  };
}

// Register top-level background task so iOS keeps the app active while driving in background
TaskManager.defineTask(BACKGROUND_LOCATION_TASK, async ({ data, error }) => {
  if (error) {
    console.warn('Background location task error:', error.message);
    return;
  }
  const locations = (data as { locations?: Location.LocationObject[] } | undefined)?.locations;
  if (locations && locations.length > 0) {
    const newest = locations[locations.length - 1];
    latestCoords = toGeoCoordinates(newest);
    coordsListener?.(latestCoords);
  }
});

export function setCoordinatesListener(listener: ((coords: GeoCoordinates) => void) | null): void {
  coordsListener = listener;
}

export function getLatestCoordinates(): GeoCoordinates | null {
  return latestCoords;
}

export async function refreshCoordinatesOnce(): Promise<GeoCoordinates | null> {
  try {
    const { status } = await Location.getForegroundPermissionsAsync();
    if (status !== 'granted') return latestCoords;

    const last = await Location.getLastKnownPositionAsync({ maxAge: 15_000 });
    if (last) {
      latestCoords = toGeoCoordinates(last);
      coordsListener?.(latestCoords);
      return latestCoords;
    }

    const current = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.Balanced,
    });
    latestCoords = toGeoCoordinates(current);
    coordsListener?.(latestCoords);
    return latestCoords;
  } catch {
    return latestCoords;
  }
}

export async function startForegroundLocation(): Promise<{
  granted: boolean;
  error?: string;
}> {
  try {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== 'granted') {
      return {
        granted: false,
        error: 'Location permission denied. Enable Location in iPhone Settings to tag readings with GPS.',
      };
    }

    await refreshCoordinatesOnce();

    if (!foregroundSub) {
      foregroundSub = await Location.watchPositionAsync(
        {
          accuracy: Location.Accuracy.High,
          timeInterval: 1000,
          distanceInterval: 0,
        },
        (loc) => {
          latestCoords = toGeoCoordinates(loc);
          coordsListener?.(latestCoords);
        }
      );
    }

    return { granted: true };
  } catch (err) {
    return {
      granted: false,
      error: err instanceof Error ? err.message : 'Failed to start GPS tracking',
    };
  }
}

export async function enableBackgroundTracking(): Promise<{
  enabled: boolean;
  error?: string;
}> {
  try {
    const fg = await Location.requestForegroundPermissionsAsync();
    if (fg.status !== 'granted') {
      return {
        enabled: false,
        error: 'Foreground location permission is required before enabling background mode.',
      };
    }

    const bg = await Location.requestBackgroundPermissionsAsync();
    if (bg.status !== 'granted') {
      return {
        enabled: false,
        error:
          'Background ("Always") location permission is required on iOS to keep logging when the screen is locked or another app is open. Update it in Settings → vehicle-in → Location → Always.',
      };
    }

    const alreadyStarted = await Location.hasStartedLocationUpdatesAsync(BACKGROUND_LOCATION_TASK);
    if (!alreadyStarted) {
      await Location.startLocationUpdatesAsync(BACKGROUND_LOCATION_TASK, {
        accuracy: Location.Accuracy.High,
        timeInterval: 1000,
        distanceInterval: 0,
        pausesUpdatesAutomatically: false,
        showsBackgroundLocationIndicator: true,
        activityType: Location.ActivityType.AutomotiveNavigation,
        foregroundService: {
          notificationTitle: 'Vehicle OBD Logger',
          notificationBody: 'Logging vehicle OBD-II diagnostics & GPS in the background',
        },
      });
    }

    return { enabled: true };
  } catch (err) {
    return {
      enabled: false,
      error:
        err instanceof Error
          ? err.message
          : 'Failed to enable background mode (requires a native iOS build with Background Modes).',
    };
  }
}

export async function disableBackgroundTracking(): Promise<void> {
  try {
    const started = await Location.hasStartedLocationUpdatesAsync(BACKGROUND_LOCATION_TASK);
    if (started) {
      await Location.stopLocationUpdatesAsync(BACKGROUND_LOCATION_TASK);
    }
  } catch {
    // ignore
  }
}

export async function stopAllLocationTracking(): Promise<void> {
  if (foregroundSub) {
    foregroundSub.remove();
    foregroundSub = null;
  }
  await disableBackgroundTracking();
}
