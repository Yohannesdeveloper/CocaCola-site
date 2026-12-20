import ScrollVideoSequence, {
  type VideoSection,
} from '@/components/ScrollVideoSequence';

const VIDEO_SOURCES = {
  high: 'https://res.cloudinary.com/icmaprsp/video/upload/f_mp4,vc_h264,ki_0.33/v1797769433/coca-cola-720p-v2.mp4',
  low: 'https://res.cloudinary.com/icmaprsp/video/upload/f_mp4,vc_h264,ki_0.33/v1797769431/coca-cola-480p-v2.mp4',
};
const POSTER_IMAGE_URL =
  'https://res.cloudinary.com/icmaprsp/image/upload/v1797769424/coca-cola-poster-v2.webp';

const COCA_COLA_SECTIONS: VideoSection[] = [
  {
    id: 'hero',
    navLabel: 'Hero',
    eyebrow: '01 — Hero · 00s – 05s',
    title: 'The Icon, Reimagined.',
    subtitle:
      'Born in 1915. Sculpted in glass so unmistakable you can recognize its silhouette by touch alone.',
    startTime: 0,
    endTime: 5,
    align: 'left',
    metrics: [
      { label: 'Silhouette', value: '1915 Heritage' },
      { label: 'Window', value: '00s – 05s' },
    ],
  },
  {
    id: 'about',
    navLabel: 'About',
    eyebrow: '02 — About · 05s – 10s',
    title: '38°F. Pure Alchemy.',
    subtitle:
      'Micro-condensation beads along every curve, locking in crisp carbonation until the very first unmistakable pop.',
    startTime: 5,
    endTime: 10,
    align: 'right',
    metrics: [
      { label: 'Serve Temp', value: '38°F / 3.3°C' },
      { label: 'Window', value: '05s – 10s' },
    ],
  },
  {
    id: 'services',
    navLabel: 'Services',
    eyebrow: '03 — Services · 10s – 15s',
    title: 'Sparkling Craft.',
    subtitle:
      'Millions of pinpoint bubbles rise in synchronized brilliance, lifting rich caramel notes and bright citrus spice.',
    startTime: 10,
    endTime: 15,
    align: 'left',
    metrics: [
      { label: 'Texture', value: 'Micro-Sparkle' },
      { label: 'Window', value: '10s – 15s' },
    ],
  },
  {
    id: 'craft',
    navLabel: 'Craft',
    eyebrow: '04 — Craft · 15s – 20s',
    title: '138 Years in the Making.',
    subtitle:
      'A timeless symphony of botanicals, kola nut, and warm vanilla—unchanged in soul, perfected in every pour.',
    startTime: 15,
    endTime: 20,
    align: 'right',
    metrics: [
      { label: 'Origin', value: 'Atlanta, 1886' },
      { label: 'Window', value: '15s – 20s' },
    ],
  },
  {
    id: 'effervescence',
    navLabel: 'Fizz',
    eyebrow: '05 — Effervescence · 20s – 25s',
    title: 'Kinetic Effervescence.',
    subtitle:
      'Crisp carbonation calibrated at 3.8 volumes—delivering that unmistakable, electric lift on every sip.',
    startTime: 20,
    endTime: 25,
    align: 'left',
    metrics: [
      { label: 'Carbonation', value: '3.8 Vol CO₂' },
      { label: 'Window', value: '20s – 25s' },
    ],
  },
  {
    id: 'experience',
    navLabel: 'Pour',
    eyebrow: '06 — Experience · 25s – 30s',
    title: 'Taste the Uplift.',
    subtitle:
      'Deep amber meets crystalline ice in a slow-motion cascade engineered for pure refreshment.',
    startTime: 25,
    endTime: 30,
    align: 'right',
    metrics: [
      { label: 'Clarity', value: 'Crystal Ice' },
      { label: 'Window', value: '25s – 30s' },
    ],
  },
  {
    id: 'heritage',
    navLabel: 'Zero',
    eyebrow: '07 — Zero Sugar · 30s – 35s',
    title: 'Real Magic. Zero Compromise.',
    subtitle:
      'All the bold, velvety bite of the original recipe—crafted for modern refreshment without a single calorie.',
    startTime: 30,
    endTime: 35,
    align: 'left',
    metrics: [
      { label: 'Calories', value: '0 kcal' },
      { label: 'Window', value: '30s – 35s' },
    ],
  },
  {
    id: 'finale',
    navLabel: 'Finale',
    eyebrow: '08 — Finale · 35s – 40s',
    title: 'Open Happiness.',
    subtitle:
      'More than a beverage—a global ritual of connection, celebration, and timeless industrial design.',
    startTime: 35,
    endTime: 40,
    align: 'left',
    metrics: [
      { label: 'Reach', value: '200+ Countries' },
      { label: 'Window', value: '35s – 40s' },
    ],
  },
];

export default function HomePage() {
  return (
    <main className="min-h-screen">
      <ScrollVideoSequence
        videoSrc={VIDEO_SOURCES.high}
        videoSources={VIDEO_SOURCES}
        posterSrc={POSTER_IMAGE_URL}
        sections={COCA_COLA_SECTIONS}
        brandName="Coca-Cola"
        brandTagline="Signature Series"
      />
    </main>
  );
}
