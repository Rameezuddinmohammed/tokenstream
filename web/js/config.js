// =============================================================================
// TokenStream Configuration & Editorial Constants
// =============================================================================

export const DEFAULT_API_URL = 'https://tokenstream-api.rameezuddinmohammed10.workers.dev';
export const DEFAULT_BMAC_URL = 'https://buymeacoffee.com/tokenstream';
export const BRAND_DOMAIN = 'tokenstreamstudio.pages.dev';

export const LAYOUTS = [
  { id: 'monolith',   name: 'Monolith Editorial',    desc: 'Gallery odometer' },
  { id: 'lowerthird', name: 'Broadcast Lower-Third', desc: 'Stream bar' },
  { id: 'swiss',      name: 'Swiss Index',           desc: 'Grid index' },
  { id: 'kinetic',    name: 'Kinetic Minimal',       desc: 'Pure floating type' }
];

export const PRESETS = [
  {
    id: 'obsidian',
    name: 'Obsidian Matte',
    ink: 'light',
    css: 'radial-gradient(circle at 50% 30%, #1B1B1F 0%, #0D0D10 68%, #070709 100%)',
    swatch: 'linear-gradient(135deg, #222228, #08080A)',
    canvasStops: ['#1B1B1F', '#070709']
  },
  {
    id: 'parchment',
    name: 'Warm Parchment',
    ink: 'dark',
    css: 'radial-gradient(circle at 45% 25%, #F6F2E9 0%, #ECE6D9 65%, #DFD8C8 100%)',
    swatch: 'linear-gradient(135deg, #F6F2E9, #DDD5C4)',
    canvasStops: ['#F6F2E9', '#DFD8C8']
  },
  {
    id: 'tokyo',
    name: 'Tokyo Midnight',
    ink: 'light',
    css: 'radial-gradient(circle at 75% 20%, #1F2238 0%, #111322 55%, #090A12 100%)',
    swatch: 'linear-gradient(135deg, #252A47, #0A0B14)',
    canvasStops: ['#1F2238', '#090A12']
  },
  {
    id: 'concrete',
    name: 'Concrete Brutalist',
    ink: 'light',
    css: 'radial-gradient(circle at 40% 30%, #3A3B3D 0%, #242527 60%, #17181A 100%)',
    swatch: 'linear-gradient(135deg, #424346, #1A1B1D)',
    canvasStops: ['#3A3B3D', '#17181A']
  },
  {
    id: 'forest',
    name: 'Deep Forest',
    ink: 'light',
    css: 'radial-gradient(circle at 30% 25%, #1D2A24 0%, #101815 62%, #080C0A 100%)',
    swatch: 'linear-gradient(135deg, #22332B, #090D0B)',
    canvasStops: ['#1D2A24', '#080C0A']
  }
];

export const FONT_PAIRINGS = [
  { name: 'Instrument Serif + Inter', display: "'Instrument Serif', serif", body: "'Inter', sans-serif" },
  { name: 'Space Grotesk + IBM Mono', display: "'Space Grotesk', sans-serif", body: "'IBM Plex Mono', monospace" },
  { name: 'IBM Plex Mono (Pure)',     display: "'IBM Plex Mono', monospace", body: "'IBM Plex Mono', monospace" },
  { name: 'Inter Architectural',      display: "'Inter', sans-serif", body: "'Inter', sans-serif" }
];

export const INITIAL_TOOLS = [
  { id: 'claude',  name: 'Claude',  color: '#D97757', active: true, tokens: 28400 },
  { id: 'gemini',  name: 'Gemini',  color: '#4E86F5', active: true, tokens: 19220 },
  { id: 'chatgpt', name: 'ChatGPT', color: '#10A37F', active: true, tokens: 10800 },
  { id: 'cli',     name: 'CLI',     color: '#A855F7', active: true, tokens: 6400 }
];

export const RADIO_PRESETS = [
  { id: 'midnight', name: 'Midnight Coding Lo-Fi', chord: [220, 261.63, 329.63, 392.00] },
  { id: 'tape',     name: 'Analog Tape Drift',     chord: [196, 246.94, 293.66, 369.99] },
  { id: 'rain',     name: 'Rain on Tokyo Glass',   chord: [174.61, 220, 261.63, 329.63] }
];

export const EQUIV_MODES = [
  { id: 'novels', label: 'Novels Written', format: (t) => `≈ ${(t / 60000).toFixed(1)} novels` },
  { id: 'api',    label: 'Est. API Value', format: (t) => `≈ $${((t / 1000000) * 15).toFixed(2)} API` },
  { id: 'hours',  label: 'Reading Hours',  format: (t) => `≈ ${(t / 15000).toFixed(1)} hrs reading` }
];

export const MEMBER_COLORS = ['#D97757', '#4E86F5', '#10A37F', '#A855F7', '#F59E0B', '#EC4899'];

// Fallback demo peers when Supabase is unconfigured or offline
export const DEMO_PEERS = [
  { handle: '@karpathy_lab', note: 'Training nano-agent evals',     tokens: 182400, vel: 4120, split: [52, 22, 16, 10] },
  { handle: '@elena_builds', note: 'Refactoring Rust audio engine', tokens: 141900, vel: 3280, split: [40, 15, 10, 35] },
  { handle: '@mira_design',  note: 'Design system tokens & docs',   tokens: 112600, vel: 2490, split: [60, 25, 15, 0] },
  { handle: '@dev_kuro',     note: 'Shipping iOS indie app v2',     tokens: 89400,  vel: 1950, split: [35, 20, 15, 30] },
  { handle: '@soren_ai',     note: 'Multi-agent research swarm',    tokens: 74200,  vel: 1840, split: [30, 45, 15, 10] },
  { handle: '@naya_writes',  note: 'Chapter 7 science fiction',     tokens: 68500,  vel: 1210, split: [70, 20, 10, 0] },
  { handle: '@jules_cli',    note: 'Migrating Postgres cluster',    tokens: 61200,  vel: 1140, split: [25, 15, 20, 40] },
  { handle: '@theo_stream',  note: '24h live coding marathon',      tokens: 52800,  vel: 980,  split: [45, 10, 15, 30] }
];
