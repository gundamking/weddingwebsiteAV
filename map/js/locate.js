// The guest's position stays in this module's memory. Nothing here writes
// storage or talks to a server.

// Corners of the 819 px Esri frame that build_data.py laid onto the model.
// North-west and south-east, 8 March 2024. Scene x grows east, z grows south.
export const FRAME = {
  nwLat: 18.915380660631573,
  nwLon: 73.29391479492188,
  seLat: 18.90888487914695,
  seLon: 73.30078125,
  pixels: 819,
  metersPerPixel: 0.8829,
  center: 409.5,
};

export function scenePoint(lat, lon) {
  const px = ((lon - FRAME.nwLon) / (FRAME.seLon - FRAME.nwLon)) * (FRAME.pixels - 1);
  const py = ((lat - FRAME.nwLat) / (FRAME.seLat - FRAME.nwLat)) * (FRAME.pixels - 1);
  return {
    x: (px - FRAME.center) * FRAME.metersPerPixel,
    z: (py - FRAME.center) * FRAME.metersPerPixel,
  };
}

export function onFarm(x, z, half) {
  return Math.abs(x) <= half && Math.abs(z) <= half;
}

// A GPS fix inside the previous accuracy circle is noise, not a step.
export function shouldMove(prev, next) {
  if (!prev) return true;
  const jump = Math.hypot(next.x - prev.x, next.z - prev.z);
  return jump >= Math.max(1, next.accuracy || 0);
}

export function requestHeading(onHeading) {
  const listen = () => {
    const handler = (event) => {
      let degrees = null;
      if (typeof event.webkitCompassHeading === 'number' && !Number.isNaN(event.webkitCompassHeading)) {
        degrees = event.webkitCompassHeading;
      } else if (typeof event.alpha === 'number' && !Number.isNaN(event.alpha)) {
        degrees = (360 - event.alpha) % 360;
      }
      if (degrees == null) return;
      onHeading(degrees * Math.PI / 180);
    };
    window.addEventListener('deviceorientation', handler);
    return () => window.removeEventListener('deviceorientation', handler);
  };
  const orientation = window.DeviceOrientationEvent;
  if (orientation && typeof orientation.requestPermission === 'function') {
    return orientation.requestPermission().then((state) => (state === 'granted' ? listen() : () => {}));
  }
  return Promise.resolve(listen());
}

export function startWatch(onFix, onError) {
  if (!navigator.geolocation) {
    onError({ code: 2 });
    return () => {};
  }
  const id = navigator.geolocation.watchPosition(
    (pos) => onFix({
      lat: pos.coords.latitude,
      lon: pos.coords.longitude,
      accuracy: pos.coords.accuracy,
    }),
    (err) => onError(err),
    { enableHighAccuracy: true, maximumAge: 1000, timeout: 12000 },
  );
  return () => navigator.geolocation.clearWatch(id);
}
