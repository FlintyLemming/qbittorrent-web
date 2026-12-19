/**
 * The world the mock starts with: freely distributable content only (Linux/BSD images, open datasets, public-domain
 * films, Blender open movies, Creative Commons music), spread over every torrent state qBittorrent has.
 */
import type { FilePriority, ShareLimitAction, ShareLimits, ShareLimitsMode, TrackerFailState } from './model'

const MiB = 1024 ** 2

export type SeedState =
  | 'downloading'
  | 'stalledDL'
  | 'metaDL'
  | 'queuedDL'
  | 'stoppedDL'
  | 'checkingDL'
  | 'forcedDL'
  | 'uploading'
  | 'stalledUP'
  | 'queuedUP'
  | 'forcedUP'
  | 'stoppedUP'
  | 'moving'
  | 'error'
  | 'missingFiles'

export type FileSpec = readonly [path: string, size: number, priority?: FilePriority]

export interface TorrentSpec {
  /** Display name (also the single file's name, or the root folder of a multi-file torrent). */
  name: string
  /** A single file's size, or files with paths that include the root folder. */
  files: number | readonly FileSpec[]
  pieceKiB: number
  category: string
  tags: readonly string[]
  state: SeedState
  /** Wanted fraction done, for unfinished torrents. */
  progress?: number
  trackers: readonly (readonly string[])[]
  webSeeds?: readonly string[]
  private?: boolean
  comment?: string
  createdBy?: string
  createdDaysAgo: number
  addedDaysAgo: number
  completedDaysAgo?: number
  ratio?: number
  /** Tracker scrape: seeds, leechers, completed downloads. */
  swarm: readonly [number, number, number]
  /** Peers that may connect at once. */
  pool: number
  /** The swarm only has this much of the data (dead torrent). */
  maxProgress?: number
  /** Typical speeds in KiB/s. */
  speed: readonly [number, number]
  hybrid?: boolean
  seqDl?: boolean
  firstLastPiecePrio?: boolean
  dlLimitKiB?: number
  upLimitKiB?: number
  ratioLimit?: number
  shareLimitAction?: ShareLimitAction
  shareLimitsMode?: ShareLimitsMode
  error?: string
  moveTo?: string
  /** A manual save path (otherwise the category's, under automatic management). */
  savePath?: string
}

/**
 * Trackers that fail for good, with libtorrent's message and how they fail (Web API 2.13+ status): 4 not working,
 * 5 the tracker answers with an error ("tracker error"), 6 skipped on every endpoint ("unreachable").
 */
export const FAILING_TRACKERS: Record<string, readonly [message: string, state: TrackerFailState]> = {
  'https://ipv6.torrent.ubuntu.com/announce': ['Network is unreachable', 6],
  'udp://tracker.coppersurfer.tk:6969': ['Host not found (authoritative)', 4],
  'udp://tracker.leechers-paradise.org:6969': ['Host not found (authoritative)', 4],
  'udp://open.demonii.com:1337/announce': ['timed out', 4],
  'udp://tracker.opensuse.org:6969/announce': ['Requested download is not authorized for use with this tracker.', 5],
  'udp://tracker-udp.gbitt.info:80/announce': ['unregistered torrent', 5],
}

/** Working trackers that send a warning message along with their answer. */
export const TRACKER_WARNINGS: Record<string, string> = {
  'http://bt1.archive.org:6969/announce': 'Please also use the web seeds: this tracker is rate limited',
  'http://torrent.fedoraproject.org:6969/announce': 'Fedora 41 torrents will be retired 4 weeks after the Fedora 43 release',
}

/** How a tracker behaves: its failure (message and status) or its warning, from its URL. */
export function trackerHealth(url: string): { failure: string | null; failState: TrackerFailState; warning: string | null } {
  const known = FAILING_TRACKERS[url]
  if (known) return { failure: known[0], failState: known[1], warning: null }
  // WebTorrent (wss://) trackers: libtorrent cannot use them.
  if (/^wss?:/i.test(url)) return { failure: 'unsupported URL protocol', failState: 4, warning: null }
  if (/\.(invalid|example|test)(?::|\/|$)/i.test(url)) return { failure: 'Host not found (authoritative)', failState: 4, warning: null }
  return { failure: null, failState: 4, warning: TRACKER_WARNINGS[url] ?? null }
}

export const trackerFailure = (url: string): string | null => trackerHealth(url).failure

const TR = {
  ubuntu: [['https://torrent.ubuntu.com/announce'], ['https://ipv6.torrent.ubuntu.com/announce']],
  debian: [['http://bttracker.debian.org:6969/announce']],
  fedora: [['http://torrent.fedoraproject.org:6969/announce']],
  open: [
    ['udp://tracker.opentrackr.org:1337/announce'],
    ['udp://open.stealth.si:80/announce'],
    ['udp://tracker.torrent.eu.org:451/announce'],
    ['udp://exodus.desync.com:6969/announce'],
  ],
  kali: [['udp://tracker.opentrackr.org:1337/announce', 'udp://open.demonii.com:1337/announce']],
  archive: [['http://bt1.archive.org:6969/announce'], ['http://bt2.archive.org:6969/announce']],
  academic: [['https://academictorrents.com/announce.php'], ['udp://tracker.opentrackr.org:1337/announce']],
  webtorrent: [
    ['udp://explodie.org:6969'],
    ['udp://tracker.coppersurfer.tk:6969'],
    ['udp://tracker.empire-js.us:1337'],
    ['udp://tracker.leechers-paradise.org:6969'],
    ['udp://tracker.opentrackr.org:1337'],
    ['wss://tracker.btorrent.xyz'],
    ['wss://tracker.fastcast.nz'],
    ['wss://tracker.openwebtorrent.com'],
  ],
  music: [['https://tracker.example.net/8f14e45fceea167a/announce']],
} satisfies Record<string, readonly (readonly string[])[]>

const ia = (id: string): string =>
  `This content hosted at the Internet Archive at https://archive.org/details/${id}\n` +
  `Files may have changed, which prevents torrents from downloading correctly or completely; please check for an updated torrent at https://archive.org/download/${id}/${id}_archive.torrent\n` +
  `Note: retrieval usually requires a client that supports webseeding (GetRight style).`

const ghosts = (): FileSpec[] => {
  const root = 'Nine Inch Nails - Ghosts I-IV (2008) [FLAC]'
  const parts = ['I', 'II', 'III', 'IV']
  const files: FileSpec[] = []
  for (let n = 1; n <= 36; n++) {
    const part = parts[Math.floor((n - 1) / 9)]!
    const size = Math.round((22 + ((n * 37) % 23)) * MiB + n * 7919)
    files.push([`${root}/Ghosts ${part}/${String(n).padStart(2, '0')} ${n} Ghosts ${part}.flac`, size])
  }
  files.push([`${root}/cover.jpg`, 1_211_904], [`${root}/Ghosts I-IV (booklet).pdf`, 18_874_368], [`${root}/LICENSE.txt`, 1_423])
  return files
}

const thingAWeek = (): FileSpec[] => {
  const root = 'Jonathan Coulton - Thing a Week (2005-2006) [MP3]'
  const albums: [string, string[]][] = [
    ['Thing a Week One', ['Flickr', 'The Presidents', 'I Crush Everything', 'Bacteria', 'Todd the T1000']],
    ['Thing a Week Two', ['Re: Your Brains', 'Skullcrusher Mountain', 'Code Monkey', 'Tom Cruise Crazy', 'Shop Vac']],
    ['Thing a Week Three', ['Chiron Beta Prime', 'The Future Soon', 'Creepy Doll', 'Big Bad World One', 'Better']],
    ['Thing a Week Four', ["I'm Your Moon", 'First of May', 'Ikea', 'Brookline', 'Soft Rocked by Me']],
  ]
  const files: FileSpec[] = []
  albums.forEach(([album, songs], a) =>
    songs.forEach((s, i) => files.push([`${root}/${album}/${String(i + 1).padStart(2, '0')} - ${s}.mp3`, Math.round((5.5 + ((a * 5 + i) % 6) * 0.9) * MiB)])),
  )
  files.push([`${root}/README.txt`, 2_048])
  return files
}

const archiveFilm = (title: string, id: string, mp4: number, ogv: number, low: number): FileSpec[] => [
  [`${title}/${id}.mp4`, mp4],
  [`${title}/${id}.ogv`, ogv],
  [`${title}/${id}_512kb.mp4`, low],
  [`${title}/${id}.gif`, 312_773],
  [`${title}/${id}_meta.xml`, 2_104],
  [`${title}/__ia_thumb.jpg`, 18_446],
]

export const TORRENTS: readonly TorrentSpec[] = [
  // ---- Downloading side, in queue order ----
  {
    name: 'ubuntu-24.04.1-desktop-amd64.iso',
    files: 6_203_355_136,
    pieceKiB: 256,
    category: 'Linux/Ubuntu',
    tags: ['iso'],
    state: 'downloading',
    progress: 0.42,
    trackers: TR.ubuntu,
    comment: 'Ubuntu CD releases.ubuntu.com',
    createdBy: 'mktorrent 1.1',
    createdDaysAgo: 110,
    addedDaysAgo: 0.08,
    swarm: [1874, 213, 98_412],
    pool: 60,
    speed: [6144, 380],
  },
  {
    name: 'Fedora-Workstation-Live-x86_64-41',
    files: [
      ['Fedora-Workstation-Live-x86_64-41/Fedora-Workstation-Live-x86_64-41-1.4.iso', 2_343_174_144],
      ['Fedora-Workstation-Live-x86_64-41/Fedora-Workstation-41-1.4-x86_64-CHECKSUM', 1_042],
    ],
    pieceKiB: 512,
    category: 'Linux',
    tags: ['iso'],
    state: 'downloading',
    progress: 0.71,
    trackers: TR.fedora,
    createdBy: 'mktorrent 1.1',
    createdDaysAgo: 48,
    addedDaysAgo: 0.3,
    swarm: [612, 88, 20_411],
    pool: 45,
    speed: [3072, 240],
  },
  {
    name: 'bbb_sunflower_2160p_60fps_normal.mp4',
    files: 673_223_862,
    pieceKiB: 1024,
    category: 'Movies/Blender',
    tags: ['cc-by', '4K'],
    state: 'downloading',
    progress: 0.88,
    seqDl: true,
    trackers: TR.open,
    webSeeds: ['https://download.blender.org/demo/movies/BBB/'],
    comment: 'Big Buck Bunny, (c) copyright 2008, Blender Foundation / www.bigbuckbunny.org — CC BY 3.0',
    createdDaysAgo: 900,
    addedDaysAgo: 0.02,
    swarm: [146, 19, 30_412],
    pool: 30,
    speed: [1536, 120],
  },
  {
    name: 'enwiki-20241201',
    files: [
      ['enwiki-20241201/enwiki-20241201-pages-articles-multistream.xml.bz2', 24_264_577_843],
      ['enwiki-20241201/enwiki-20241201-pages-articles-multistream-index.txt.bz2', 262_351_029, 7],
    ],
    pieceKiB: 16 * 1024,
    category: 'Datasets',
    tags: ['research', 'cc-by-sa'],
    state: 'downloading',
    progress: 0.34,
    dlLimitKiB: 4096,
    trackers: TR.academic,
    webSeeds: ['https://dumps.wikimedia.org/enwiki/20241201/'],
    comment: 'Wikipedia database dump, https://dumps.wikimedia.org/',
    createdBy: 'Academic Torrents',
    createdDaysAgo: 16,
    addedDaysAgo: 1.4,
    swarm: [23, 9, 811],
    pool: 18,
    speed: [8192, 160],
  },
  {
    name: 'openSUSE-Tumbleweed-DVD-x86_64-Snapshot20241211-Media.iso',
    files: 4_617_928_704,
    pieceKiB: 4096,
    category: 'Linux',
    tags: [],
    state: 'metaDL',
    trackers: [['udp://tracker.opensuse.org:6969/announce']],
    createdDaysAgo: 0,
    addedDaysAgo: 0.01,
    swarm: [0, 0, 0],
    pool: 0,
    speed: [0, 0],
  },
  {
    name: 'LibriSpeech',
    files: [
      ['LibriSpeech/train-clean-100.tar.gz', 6_387_309_499],
      ['LibriSpeech/train-clean-360.tar.gz', 23_049_477_885],
      ['LibriSpeech/train-other-500.tar.gz', 30_593_501_606, 0],
      ['LibriSpeech/dev-clean.tar.gz', 337_926_286, 6],
      ['LibriSpeech/dev-other.tar.gz', 314_305_928, 6],
      ['LibriSpeech/test-clean.tar.gz', 346_663_984, 6],
      ['LibriSpeech/test-other.tar.gz', 328_757_843, 6],
      ['LibriSpeech/README.TXT', 2_437, 7],
      ['LibriSpeech/LICENSE.TXT', 1_380, 7],
    ],
    pieceKiB: 16 * 1024,
    category: 'Datasets',
    tags: ['research', 'cc-by'],
    state: 'stalledDL',
    progress: 0.873,
    maxProgress: 0.873,
    trackers: TR.academic,
    comment: 'LibriSpeech ASR corpus (CC BY 4.0), https://www.openslr.org/12',
    createdBy: 'Academic Torrents',
    createdDaysAgo: 2100,
    addedDaysAgo: 12,
    swarm: [0, 4, 312],
    pool: 4,
    speed: [2048, 64],
  },
  {
    name: 'linuxmint-22-cinnamon-64bit.iso',
    files: 2_910_191_616,
    pieceKiB: 1024,
    category: 'Linux',
    tags: ['iso'],
    state: 'queuedDL',
    progress: 0.13,
    firstLastPiecePrio: true,
    trackers: TR.open,
    createdDaysAgo: 150,
    addedDaysAgo: 0.5,
    swarm: [388, 41, 9_024],
    pool: 35,
    speed: [2560, 200],
  },
  {
    name: 'kali-linux-2024.4-installer-amd64.iso',
    files: 4_195_352_576,
    pieceKiB: 2048,
    category: 'Linux',
    tags: ['iso'],
    state: 'queuedDL',
    progress: 0,
    trackers: TR.kali,
    createdDaysAgo: 4,
    addedDaysAgo: 0.6,
    swarm: [902, 133, 18_002],
    pool: 50,
    speed: [5120, 300],
  },
  {
    name: 'Rocky-9.5-x86_64-dvd.iso',
    files: 11_288_436_736,
    pieceKiB: 4096,
    category: 'Linux',
    tags: ['iso'],
    state: 'queuedDL',
    progress: 0.05,
    trackers: TR.open,
    createdDaysAgo: 30,
    addedDaysAgo: 0.7,
    swarm: [244, 37, 4_120],
    pool: 30,
    speed: [4096, 180],
  },
  {
    name: 'fma_large',
    files: [
      ['fma_large/fma_large.zip', 99_857_989_632],
      ['fma_large/fma_metadata.zip', 358_412_441],
      ['fma_large/README.txt', 6_220],
    ],
    pieceKiB: 16 * 1024,
    category: 'Datasets',
    tags: ['research', 'cc-by'],
    state: 'checkingDL',
    progress: 0.61,
    trackers: TR.academic,
    comment: 'FMA: A Dataset For Music Analysis — https://github.com/mdeff/fma',
    createdBy: 'Academic Torrents',
    createdDaysAgo: 2400,
    addedDaysAgo: 6,
    swarm: [17, 6, 902],
    pool: 12,
    speed: [3072, 90],
  },
  {
    name: 'cv-corpus-19.0-2024-09-13-en.tar.gz',
    files: 88_321_465_212,
    pieceKiB: 16 * 1024,
    category: 'Datasets',
    tags: ['research', 'cc0'],
    state: 'error',
    progress: 0.74,
    error: 'No space left on device',
    trackers: TR.academic,
    comment: 'Mozilla Common Voice 19.0 (CC0), https://commonvoice.mozilla.org/datasets',
    createdBy: 'Academic Torrents',
    createdDaysAgo: 90,
    addedDaysAgo: 3,
    swarm: [41, 22, 1_377],
    pool: 20,
    speed: [6144, 100],
  },
  {
    name: 'Tears of Steel',
    files: [
      ['Tears of Steel/tearsofsteel_4k.mov', 6_738_168_012],
      ['Tears of Steel/tears_of_steel_1080p.mov', 1_327_418_232],
      ['Tears of Steel/subtitles/tears_of_steel_en.srt', 4_532],
      ['Tears of Steel/subtitles/tears_of_steel_de.srt', 4_870],
      ['Tears of Steel/subtitles/tears_of_steel_es.srt', 4_701],
      ['Tears of Steel/subtitles/tears_of_steel_fr.srt', 4_902],
      ['Tears of Steel/subtitles/tears_of_steel_zh-CN.srt', 4_208],
    ],
    pieceKiB: 4096,
    category: 'Movies/Blender',
    tags: ['cc-by', '4K'],
    state: 'stoppedDL',
    progress: 0.57,
    trackers: TR.open,
    webSeeds: ['https://download.blender.org/demo/movies/ToS/'],
    comment: 'Tears of Steel (2012), Blender Foundation — CC BY 3.0, https://mango.blender.org',
    createdDaysAgo: 700,
    addedDaysAgo: 9,
    swarm: [97, 12, 15_230],
    pool: 25,
    speed: [3584, 150],
  },
  {
    name: 'debian-12.8.0-amd64-DVD-1.iso',
    files: 3_993_201_664,
    pieceKiB: 1024,
    category: 'Linux/Debian',
    tags: ['iso'],
    state: 'stoppedDL',
    progress: 0,
    trackers: TR.debian,
    comment: '"Debian CD from cdimage.debian.org"',
    createdBy: 'mktorrent 1.1',
    createdDaysAgo: 40,
    addedDaysAgo: 2,
    swarm: [318, 27, 6_604],
    pool: 30,
    speed: [3072, 160],
  },
  {
    name: 'tails-amd64-6.10.img',
    files: 1_528_823_808,
    pieceKiB: 1024,
    category: 'Linux',
    tags: ['iso', 'verified'],
    state: 'forcedDL',
    progress: 0.22,
    trackers: TR.open,
    webSeeds: ['https://download.tails.net/tails/stable/tails-amd64-6.10/tails-amd64-6.10.img'],
    createdDaysAgo: 8,
    addedDaysAgo: 0.04,
    swarm: [205, 31, 3_812],
    pool: 30,
    speed: [2048, 140],
  },

  // ---- Finished side ----
  {
    name: 'Sintel',
    files: [
      ['Sintel/Sintel.de.srt', 1_652],
      ['Sintel/Sintel.en.srt', 1_514],
      ['Sintel/Sintel.es.srt', 1_554],
      ['Sintel/Sintel.fr.srt', 1_618],
      ['Sintel/Sintel.it.srt', 1_546],
      ['Sintel/Sintel.mp4', 129_241_752],
      ['Sintel/Sintel.nl.srt', 1_537],
      ['Sintel/Sintel.pl.srt', 1_551],
      ['Sintel/Sintel.pt.srt', 1_540],
      ['Sintel/Sintel.ru.srt', 2_016],
      ['Sintel/poster.jpg', 46_115],
    ],
    pieceKiB: 128,
    category: 'Movies/Blender',
    tags: ['cc-by'],
    state: 'uploading',
    ratio: 12.4,
    trackers: TR.webtorrent,
    webSeeds: ['https://webtorrent.io/torrents/'],
    comment: 'WebTorrent <https://webtorrent.io>',
    createdBy: 'WebTorrent <https://webtorrent.io>',
    createdDaysAgo: 3200,
    addedDaysAgo: 210,
    completedDaysAgo: 210,
    swarm: [512, 47, 88_190],
    pool: 30,
    speed: [0, 260],
  },
  {
    name: 'ubuntu-24.04.1-live-server-amd64.iso',
    files: 2_773_874_688,
    pieceKiB: 256,
    category: 'Linux/Ubuntu',
    tags: ['iso', 'verified'],
    state: 'uploading',
    ratio: 3.42,
    trackers: TR.ubuntu,
    comment: 'Ubuntu CD releases.ubuntu.com',
    createdBy: 'mktorrent 1.1',
    createdDaysAgo: 110,
    addedDaysAgo: 41,
    completedDaysAgo: 41,
    swarm: [1220, 64, 61_233],
    pool: 40,
    speed: [0, 900],
  },
  {
    name: 'archlinux-2024.12.01-x86_64.iso',
    files: 1_216_348_160,
    pieceKiB: 512,
    category: 'Linux',
    tags: ['iso'],
    state: 'uploading',
    ratio: 1.27,
    trackers: [],
    webSeeds: [
      'https://geo.mirror.pkgbuild.com/iso/2024.12.01/',
      'https://mirror.rackspace.com/archlinux/iso/2024.12.01/',
      'https://mirrors.kernel.org/archlinux/iso/2024.12.01/',
    ],
    createdBy: 'mktorrent 1.1',
    createdDaysAgo: 18,
    addedDaysAgo: 17,
    completedDaysAgo: 17,
    swarm: [0, 0, 0],
    pool: 22,
    speed: [0, 420],
  },
  {
    name: 'Night of the Living Dead (1968)',
    files: archiveFilm('Night of the Living Dead (1968)', 'night_of_the_living_dead', 448_371_843, 360_114_327, 289_221_046),
    pieceKiB: 1024,
    category: 'Movies',
    tags: ['public-domain', 'archive.org'],
    state: 'uploading',
    ratio: 2.05,
    trackers: TR.archive,
    webSeeds: ['https://archive.org/download/'],
    comment: ia('night_of_the_living_dead'),
    createdBy: 'ia_make_torrent',
    createdDaysAgo: 1500,
    addedDaysAgo: 95,
    completedDaysAgo: 95,
    swarm: [88, 14, 7_310],
    pool: 25,
    speed: [0, 310],
  },
  {
    name: 'Nine Inch Nails - Ghosts I-IV (2008) [FLAC]',
    files: ghosts(),
    pieceKiB: 1024,
    category: 'Music',
    tags: ['lossless', 'cc-by-nc-sa'],
    state: 'uploading',
    ratio: 4.8,
    private: true,
    trackers: TR.music,
    comment: 'Ghosts I-IV is licensed under a Creative Commons Attribution Non-Commercial Share Alike license.',
    createdBy: 'qBittorrent v4.6.2',
    createdDaysAgo: 400,
    addedDaysAgo: 380,
    completedDaysAgo: 380,
    swarm: [61, 3, 902],
    pool: 8,
    speed: [0, 180],
  },
  {
    name: 'FreeBSD-14.2-RELEASE-amd64-disc1.iso',
    files: 1_271_726_080,
    pieceKiB: 1024,
    category: 'BSD',
    tags: ['iso'],
    state: 'stalledUP',
    ratio: 0.92,
    trackers: TR.open,
    createdDaysAgo: 18,
    addedDaysAgo: 16,
    completedDaysAgo: 16,
    swarm: [210, 0, 4_412],
    pool: 0,
    speed: [0, 0],
  },
  {
    name: 'PG2010DVD.iso',
    files: 8_588_036_096,
    pieceKiB: 4096,
    category: '',
    tags: ['public-domain'],
    state: 'stalledUP',
    ratio: 0.35,
    savePath: '/media/Books',
    trackers: TR.open,
    comment: 'Project Gutenberg DVD, July 2010 — https://www.gutenberg.org/ebooks/11220',
    createdDaysAgo: 4000,
    addedDaysAgo: 160,
    completedDaysAgo: 158,
    swarm: [31, 0, 1_502],
    pool: 0,
    speed: [0, 0],
  },
  {
    name: 'Elephants Dream',
    shareLimitAction: 'EnableSuperSeeding',
    files: [
      ['Elephants Dream/ED_HD.avi', 854_537_054],
      ['Elephants Dream/ED_1024.avi', 436_731_904],
      ['Elephants Dream/elephantsdream-subtitles.zip', 41_310],
    ],
    pieceKiB: 1024,
    category: 'Movies/Blender',
    tags: ['cc-by'],
    state: 'stalledUP',
    ratio: 6.21,
    trackers: TR.open,
    comment: 'Elephants Dream (2006), Orange Open Movie Project — CC BY 2.5',
    createdDaysAgo: 3000,
    addedDaysAgo: 300,
    completedDaysAgo: 300,
    swarm: [44, 0, 12_051],
    pool: 0,
    speed: [0, 0],
  },
  {
    name: 'planet-241202.osm.pbf',
    files: 82_437_652_198,
    pieceKiB: 16 * 1024,
    category: 'Datasets',
    tags: ['odbl'],
    state: 'uploading',
    ratio: 0.31,
    hybrid: true,
    trackers: [['udp://tracker.opentrackr.org:1337/announce'], ['udp://tracker.torrent.eu.org:451/announce'], ['udp://tracker-udp.gbitt.info:80/announce']],
    webSeeds: [
      'https://planet.openstreetmap.org/pbf/planet-241202.osm.pbf',
      'https://ftp5.gwdg.de/pub/misc/openstreetmap/planet.openstreetmap.org/pbf/planet-241202.osm.pbf',
    ],
    comment: 'OpenStreetMap data © OpenStreetMap contributors, available under the ODbL 1.0',
    createdBy: 'mktorrent 1.1',
    createdDaysAgo: 17,
    addedDaysAgo: 15,
    completedDaysAgo: 14,
    swarm: [96, 51, 1_208],
    pool: 35,
    speed: [0, 2048],
  },
  {
    name: 'wikipedia_en_all_maxi_2024-01.zim',
    files: 109_885_181_952,
    pieceKiB: 16 * 1024,
    category: 'Datasets',
    tags: ['cc-by-sa', 'offline'],
    state: 'stalledUP',
    ratio: 0.08,
    trackers: [['udp://tracker.opentrackr.org:1337/announce']],
    webSeeds: ['https://download.kiwix.org/zim/wikipedia/wikipedia_en_all_maxi_2024-01.zim'],
    comment: 'Kiwix — Wikipedia offline, https://library.kiwix.org',
    createdBy: 'Kiwix',
    createdDaysAgo: 330,
    addedDaysAgo: 60,
    completedDaysAgo: 58,
    swarm: [140, 0, 5_920],
    pool: 0,
    speed: [0, 0],
  },
  {
    name: 'Cosmos Laundromat',
    files: [
      ['Cosmos Laundromat/cosmos_laundromat_1080p.mp4', 1_020_396_544],
      ['Cosmos Laundromat/cosmos_laundromat_en.srt', 6_210],
      ['Cosmos Laundromat/cosmos_laundromat_fr.srt', 6_602],
    ],
    pieceKiB: 1024,
    category: 'Movies/Blender',
    tags: ['cc-by'],
    state: 'queuedUP',
    ratio: 1.9,
    trackers: TR.open,
    comment: 'Cosmos Laundromat — First Cycle (2015), Blender Institute — CC BY 4.0',
    createdDaysAgo: 2000,
    addedDaysAgo: 420,
    completedDaysAgo: 420,
    swarm: [52, 5, 9_340],
    pool: 12,
    speed: [0, 200],
  },
  {
    name: 'install76.iso',
    files: 709_754_880,
    pieceKiB: 512,
    category: 'BSD',
    tags: ['iso'],
    state: 'queuedUP',
    ratio: 0.4,
    trackers: TR.open,
    createdDaysAgo: 70,
    addedDaysAgo: 66,
    completedDaysAgo: 66,
    swarm: [38, 2, 1_190],
    pool: 6,
    speed: [0, 150],
  },
  {
    name: 'Spring - Blender Open Movie',
    shareLimitsMode: 'MatchAll',
    files: [
      ['Spring - Blender Open Movie/spring_2160p.mp4', 1_885_376_142],
      ['Spring - Blender Open Movie/spring_1080p.mp4', 361_032_017],
    ],
    pieceKiB: 2048,
    category: 'Movies/Blender',
    tags: ['cc-by', '4K'],
    state: 'forcedUP',
    ratio: 0.73,
    trackers: TR.open,
    comment: 'Spring (2019), Blender Animation Studio — CC BY 4.0',
    createdDaysAgo: 1900,
    addedDaysAgo: 25,
    completedDaysAgo: 25,
    swarm: [77, 9, 6_004],
    pool: 14,
    speed: [0, 520],
  },
  {
    name: 'Charge - Blender Open Movie (2022)',
    files: [
      ['Charge - Blender Open Movie (2022)/charge_2160p.mp4', 2_957_312_874],
      ['Charge - Blender Open Movie (2022)/charge_1080p.mp4', 712_381_221],
    ],
    pieceKiB: 2048,
    category: 'Movies/Blender',
    tags: ['cc-by', '4K'],
    state: 'moving',
    ratio: 0.55,
    moveTo: '/mnt/nas/archive/Blender',
    trackers: TR.open,
    comment: 'Charge (2022), Blender Studio — CC BY 4.0',
    createdDaysAgo: 750,
    addedDaysAgo: 34,
    completedDaysAgo: 33,
    swarm: [58, 4, 3_118],
    pool: 10,
    speed: [0, 240],
  },
  {
    name: 'Jonathan Coulton - Thing a Week (2005-2006) [MP3]',
    files: thingAWeek(),
    pieceKiB: 256,
    category: 'Music',
    tags: ['cc-by-nc'],
    state: 'stoppedUP',
    ratio: 1.1,
    trackers: TR.open,
    comment: 'Thing a Week, Jonathan Coulton — CC BY-NC 3.0',
    createdDaysAgo: 2600,
    addedDaysAgo: 220,
    completedDaysAgo: 219,
    swarm: [12, 1, 2_045],
    pool: 4,
    speed: [0, 90],
  },
  {
    name: 'Plan 9 from Outer Space (1959)',
    files: archiveFilm('Plan 9 from Outer Space (1959)', 'Plan_9_from_Outer_Space_1959', 842_016_871, 640_119_203, 331_871_514),
    pieceKiB: 1024,
    category: 'Movies',
    tags: ['public-domain', 'archive.org'],
    state: 'stoppedUP',
    ratio: 3.3,
    trackers: TR.archive,
    webSeeds: ['https://archive.org/download/'],
    comment: ia('Plan_9_from_Outer_Space_1959'),
    createdBy: 'ia_make_torrent',
    createdDaysAgo: 1700,
    addedDaysAgo: 140,
    completedDaysAgo: 140,
    swarm: [34, 2, 5_512],
    pool: 8,
    speed: [0, 120],
  },
  {
    name: '2024-11-19-raspios-bookworm-arm64.img.xz',
    files: 1_252_896_212,
    pieceKiB: 1024,
    category: '',
    tags: [],
    state: 'stoppedUP',
    ratio: 0.12,
    savePath: '/home/qbittorrent/Downloads',
    trackers: TR.open,
    createdDaysAgo: 30,
    addedDaysAgo: 28,
    completedDaysAgo: 28,
    swarm: [118, 6, 2_903],
    pool: 10,
    speed: [0, 160],
  },
  {
    name: 'nixos-minimal-24.11-x86_64-linux.iso',
    files: 1_157_627_904,
    pieceKiB: 1024,
    category: 'Linux',
    tags: ['iso'],
    state: 'missingFiles',
    ratio: 0.8,
    trackers: TR.open,
    createdDaysAgo: 22,
    addedDaysAgo: 21,
    completedDaysAgo: 21,
    swarm: [76, 3, 1_240],
    pool: 8,
    speed: [0, 120],
  },
]

/** Categories; their share limits count from Web API 2.16.2 (5.3). */
export const CATEGORIES: readonly ({ name: string; savePath: string; downloadPath?: string | false } & Partial<ShareLimits>)[] = [
  { name: 'Linux', savePath: '/downloads/Linux' },
  { name: 'Linux/Ubuntu', savePath: '' },
  { name: 'Linux/Debian', savePath: '/downloads/Linux/Debian', downloadPath: false },
  { name: 'BSD', savePath: '/downloads/BSD' },
  { name: 'Movies', savePath: '/media/Movies' },
  { name: 'Movies/Blender', savePath: '/media/Movies/Blender' },
  { name: 'Music', savePath: '/media/Music', ratioLimit: 10, shareLimitAction: 'Stop' },
  { name: 'Datasets', savePath: '/data/datasets', downloadPath: '/downloads/incomplete' },
  { name: 'Archive', savePath: '/mnt/nas/archive' },
]

/** Tags that exist; the last two are on no torrent ("remove unused" has something to do). */
export const TAGS: readonly string[] = [
  'iso',
  'verified',
  'cc-by',
  'cc-by-sa',
  'cc-by-nc',
  'cc-by-nc-sa',
  'cc0',
  '4K',
  'public-domain',
  'archive.org',
  'lossless',
  'research',
  'odbl',
  'offline',
  'seed-forever',
  'old',
]

/** Directories of the fake disk (path completion), besides the ones torrents and categories use. */
export const STATIC_DIRS: readonly string[] = [
  '/config/qBittorrent/logs',
  '/config/qBittorrent/BT_backup',
  '/downloads/incomplete',
  '/downloads/torrents',
  '/media/TV',
  '/media/Books/Gutenberg',
  '/data/backups',
  '/home/qbittorrent/Documents',
  '/mnt/nas/archive/2023',
  '/mnt/usb',
  '/srv',
  '/tmp',
]

export const STATIC_FILES: readonly string[] = [
  '/config/qBittorrent/qBittorrent.conf',
  '/config/qBittorrent/categories.json',
  '/config/qBittorrent/logs/qbittorrent.log',
  '/downloads/torrents/ubuntu-24.10-desktop-amd64.iso.torrent',
  '/home/qbittorrent/Downloads/notes.txt',
  '/data/backups/qbittorrent-config-2024-11.tar.gz',
]

