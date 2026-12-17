import ScrollVideoSequence, {
  type VideoSegment,
} from '@/components/ScrollVideoSequence';

const COCA_COLA_SEGMENTS: VideoSegment[] = [
  {
    id: 'coca-cola-01',
    src: '/videos/1.mp4',
    eyebrow: '01 — The Contour',
    title: 'The Icon, Reimagined.',
    subtitle:
      'Born in 1915. Sculpted in glass so unmistakable you can recognize its silhouette by touch alone—even in the dark.',
    duration: 3.37,
    align: 'left',
    metrics: [
      { label: 'Silhouette', value: '1915 Heritage' },
      { label: 'Vessel', value: 'Fluted Glass' },
    ],
  },
  {
    id: 'coca-cola-02',
    src: '/videos/2.mp4',
    eyebrow: '02 — Chilled Perfection',
    title: '38°F. Pure Alchemy.',
    subtitle:
      'Micro-condensation beads along every curve, locking in crisp carbonation until the very first unmistakable pop.',
    duration: 3.47,
    align: 'right',
    metrics: [
      { label: 'Serve Temp', value: '38°F / 3.3°C' },
      { label: 'Carbonation', value: '3.8 Vol CO₂' },
    ],
  },
  {
    id: 'coca-cola-03',
    src: '/videos/3.mp4',
    eyebrow: '03 — Effervescence',
    title: 'Sparkling Craft.',
    subtitle:
      'Millions of pinpoint bubbles rise in synchronized brilliance, lifting rich caramel notes and bright citrus spice.',
    duration: 3.9,
    align: 'left',
    metrics: [
      { label: 'Texture', value: 'Micro-Sparkle' },
      { label: 'Notes', value: 'Caramel & Citrus' },
    ],
  },
  {
    id: 'coca-cola-04',
    src: '/videos/4.mp4',
    eyebrow: '04 — The Secret Formula',
    title: '138 Years in the Making.',
    subtitle:
      'A timeless symphony of botanicals, kola nut, and warm vanilla—unchanged in soul, perfected in every pour.',
    duration: 8.5,
    align: 'center',
    metrics: [
      { label: 'Origin', value: 'Atlanta, 1886' },
      { label: 'Craft', value: 'Signature Blend' },
    ],
  },
  {
    id: 'coca-cola-05',
    src: '/videos/5.mp4',
    eyebrow: '05 — Kinetic Pour',
    title: 'Taste the Uplift.',
    subtitle:
      'Deep amber meets crystalline ice in a slow-motion cascade engineered for pure, electric refreshment.',
    duration: 9.8,
    align: 'left',
    metrics: [
      { label: 'Clarity', value: 'Crystal Ice' },
      { label: 'Aroma', value: 'Spiced Vanilla' },
    ],
  },
  {
    id: 'coca-cola-06',
    src: '/videos/6.mp4',
    eyebrow: '06 — Zero Boundaries',
    title: 'Real Magic. Zero Sugar.',
    subtitle:
      'All the unmistakable bite and velvety mouthfeel of the original—crafted with zero sugar and zero compromise.',
    duration: 6.67,
    align: 'right',
    metrics: [
      { label: 'Calories', value: '0 kcal' },
      { label: 'Taste', value: '100% Classic' },
    ],
  },
  {
    id: 'coca-cola-07',
    src: '/videos/7.mp4',
    eyebrow: '07 — Forever Refreshing',
    title: 'Open Happiness.',
    subtitle:
      'More than a beverage—a global ritual of connection, celebration, and timeless industrial design.',
    duration: 3.27,
    align: 'left',
    hideOverlay: true,
    metrics: [
      { label: 'Reach', value: '200+ Countries' },
      { label: 'Edition', value: 'Signature Series' },
    ],
  },
];

export default function HomePage() {
  return (
    <main className="min-h-screen">
      <ScrollVideoSequence
        segments={COCA_COLA_SEGMENTS}
        brandName="Coca-Cola"
        brandTagline="Signature Series"
      />
    </main>
  );
}
