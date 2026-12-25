import ScrollVideoSequence, {
  type VideoSection,
} from '@/components/ScrollVideoSequence';
import { POSTER_IMAGE_URL, VIDEO_SOURCES } from '@/lib/videoConfig';

const COCA_COLA_SECTIONS: VideoSection[] = [
  {
    id: 'hero',
    navLabel: 'Hero',
    eyebrow: '01 — Hero',
    title: 'The Icon, Reimagined.',
    subtitle:
      'Born in 1915. Sculpted in glass so unmistakable you can recognize its silhouette by touch alone.',
    startTime: 0,
    endTime: 5,
    align: 'right',
    metrics: [
      { label: 'Silhouette', value: '1915 Heritage' },
    ],
  },
  {
    id: 'about',
    navLabel: 'About',
    eyebrow: '02 — About',
    title: '38°F.\nPure Alchemy.',
    subtitle:
      'Micro-condensation beads along every curve, locking in crisp carbonation until the very first unmistakable pop.',
    startTime: 5,
    endTime: 10,
    align: 'right',
    metrics: [
      { label: 'Serve Temp', value: '38°F / 3.3°C' },
    ],
  },
  {
    id: 'services',
    navLabel: 'Services',
    eyebrow: '03 — Services',
    title: 'Sparkling Craft.',
    subtitle:
      'Millions of pinpoint bubbles rise in synchronized brilliance, lifting rich caramel notes and bright citrus spice.',
    startTime: 10,
    endTime: 15,
    align: 'left',
    metrics: [
      { label: 'Texture', value: 'Micro-Sparkle' },
    ],
  },
  {
    id: 'craft',
    navLabel: 'Craft',
    eyebrow: '04 — Craft',
    title: '138 Years in the Making.',
    subtitle:
      'A timeless symphony of botanicals, kola nut, and warm vanilla—unchanged in soul, perfected in every pour.',
    startTime: 15,
    endTime: 20,
    align: 'right',
    metrics: [
      { label: 'Origin', value: 'Atlanta, 1886' },
    ],
  },
  {
    id: 'effervescence',
    navLabel: 'Fizz',
    eyebrow: '05 — Effervescence',
    title: 'Kinetic Effervescence.',
    subtitle:
      'Crisp carbonation calibrated at 3.8 volumes—delivering that unmistakable, electric lift on every sip.',
    startTime: 20,
    endTime: 25,
    align: 'left',
    metrics: [
      { label: 'Carbonation', value: '3.8 Vol CO₂' },
    ],
  },
  {
    id: 'experience',
    navLabel: 'Pour',
    eyebrow: '06 — Experience',
    title: 'Taste the Uplift.',
    subtitle:
      'Deep amber meets crystalline ice in a slow-motion cascade engineered for pure refreshment.',
    startTime: 25,
    endTime: 30,
    align: 'right',
    metrics: [
      { label: 'Clarity', value: 'Crystal Ice' },
    ],
  },
  {
    id: 'heritage',
    navLabel: 'Zero',
    eyebrow: '07 — Zero Sugar',
    title: 'Real Magic. Zero Compromise.',
    subtitle:
      'All the bold, velvety bite of the original recipe—crafted for modern refreshment without a single calorie.',
    startTime: 30,
    endTime: 35,
    align: 'left',
    metrics: [
      { label: 'Calories', value: '0 kcal' },
    ],
  },
  {
    id: 'finale',
    navLabel: 'Finale',
    eyebrow: '',
    title: '',
    subtitle: '',
    startTime: 35,
    endTime: 40,
    hideOverlay: true,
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
