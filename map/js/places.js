// Guest-facing venues only. Coordinates are in the same frame as the terrain.
// Central Lawn has no letter on the July 2026 map, so its earlier guess stays.
// The Lake Side (X) sits on the east shore of the satellite lake.
// The Business Centre (R) sits just inland of that shore, east of Splash Bar.
// Rose Garden Residence is the white hotel just north of that centre.
// Hill Top (W) stays on the southwest hill.
window.OF_PLACES = [
  { id: 'central-lawn', name: 'Central Lawn', x: 2.2, z: 58, radius: 34 },
  { id: 'the-lake-side', name: 'The Lake Side', x: 236, z: 318, radius: 40 },
  { id: 'the-business-centre', name: 'The Business Centre', x: 186, z: 220, radius: 34 },
  { id: 'rose-garden-residence', name: 'Rose Garden Residence', x: 176, z: 124, radius: 34 },
  { id: 'hill-top', name: 'Hill Top', x: -250, z: 210, radius: 40 },
];
