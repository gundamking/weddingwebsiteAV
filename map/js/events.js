// Anjani & Varun, 11–12 December 2026. Order here is the order guests see.
//
//   id           slug, and the shared photo album for this event.
//   name         English name from the wedding site.
//   area         Must match a labeled place exactly.
//   day, time    What guests read. A date and a part of the day, never a clock time.
//   start, end   Internal IST window for Now / Up next. Do not show these.
//   photo        Optional decor still. Leave "" and the photo area stays hidden.
//   description  English lines from the wedding site.
//   attire       Dress code: vibe, men, women, and avoid ("" when there is none).
//
// Windows, IST, not shown: afternoon 12:00–17:00, evening 18:00–23:00,
// morning 08:00–12:00, sunset 16:00–20:00.

window.OF_EVENTS = [
  {
    id: 'haldi-ka-mela',
    name: 'Haldi ka Mela',
    area: 'Central Lawn',
    day: 'December 11',
    time: 'Afternoon',
    start: '2026-12-11T12:00:00+05:30',
    end: '2026-12-11T17:00:00+05:30',
    photo: '',
    description: 'Arrival · Lunch · Henna. Welcome lunch for all arriving guests. Post-lunch — Mehndi begins. Henna artists available for all.',
    attire: {
      vibe: 'Colorful ethnic or fusion wear — light, breezy, and fun.',
      men: [
        'Kurta pajama in bright colors',
        'Nehru jacket over kurta',
        'Indo-western welcome',
      ],
      women: [
        'Saree',
        'Salwar kameez / churidar',
        'Anarkali suits',
        'Bright lehengas',
      ],
      avoid: '',
    },
  },
  {
    id: 'the-grand-glitz',
    name: 'The Grand Glitz',
    area: 'The Lake Side',
    day: 'December 11',
    time: 'Evening',
    start: '2026-12-11T18:00:00+05:30',
    end: '2026-12-11T23:00:00+05:30',
    photo: '',
    description: 'Music · Dance · Joy. Sangeet with performances from family and friends. Dance the night away under the stars.',
    attire: {
      vibe: 'Chic, glam evening ensembles with a touch of sparkle.',
      men: [
        'Sherwani or embroidered kurta',
        'Dhoti kurta',
        'Indo-western fusion',
      ],
      women: [
        'Lehenga choli',
        'Embroidered saree',
        'Sequins & glam welcome!',
      ],
      avoid: '',
    },
  },
  {
    id: 'snatakam-and-lunch',
    name: 'Snatakam & Lunch',
    area: 'The Business Centre',
    day: 'December 12',
    time: 'Morning',
    start: '2026-12-12T08:00:00+05:30',
    end: '2026-12-12T12:00:00+05:30',
    photo: '',
    description: 'Sacred Ritual · Lunch. Snatakam: a sacred Telugu pre-wedding ritual. Midday — Celebratory lunch with family.',
    attire: {
      vibe: 'Traditional Indian attire — sarees, dhotis, and kurta pajama all welcome.',
      men: [
        'Kurta pajama',
        'Dhoti / veshti with angavastram',
      ],
      women: [
        'Saree',
        'Salwar kameez',
      ],
      avoid: 'Please avoid black.',
    },
  },
  {
    id: 'varmala-and-saat-pheras',
    name: 'Varmala & Saat Pheras',
    area: 'Hill Top',
    day: 'December 12',
    time: 'Sunset',
    start: '2026-12-12T16:00:00+05:30',
    end: '2026-12-12T20:00:00+05:30',
    photo: '',
    description: 'Hindu Vivah. Sacred Hindu wedding ceremony under the open sky. Saptapadi — seven sacred vows around the sacred fire.',
    attire: {
      vibe: 'Timeless elegance in refined traditional or formal attire.',
      men: [
        'Sherwani in jewel tones',
        'Silk kurta with embroidery',
        'Bandhgala / Indo-western fusion',
      ],
      women: [
        'Silk lehenga choli',
        'Banarasi or Kanjeevaram saree',
        'Heavily embellished elegance',
      ],
      avoid: 'Kindly avoid shades of orange and sage green.',
    },
  },
];
