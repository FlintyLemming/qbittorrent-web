/**
 * RSS feeds the mock starts with: two folders, five feeds of freely distributable releases (one more that fails),
 * articles with HTML descriptions (links, an image to be stripped, a table) and torrent links, plus three rules.
 */

export interface ArticleSeed {
  title: string
  link: string
  torrentURL: string
  author: string
  description: string
  /** Size of what the torrent link gets (used when it is added). */
  size: number
}

export interface FeedSeed {
  path: string
  url: string
  title: string
  articles: ArticleSeed[]
  /** Articles that "appear" on later refreshes. */
  upcoming: ArticleSeed[]
  hasError?: boolean
}

const GiB = 1024 ** 3
const MiB = 1024 ** 2

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

const distro = (file: string, name: string, slug: string, size: number): ArticleSeed => ({
  title: file,
  link: `https://distrowatch.com/table.php?distribution=${slug}`,
  torrentURL: `https://distrowatch.com/dwres/torrents/${file}.torrent`,
  author: 'DistroWatch',
  description:
    `<p>New torrent: <b>${esc(name)}</b> (<code>${esc(file)}</code>), ${(size / GiB).toFixed(1)} GiB.</p>` +
    `<p>See the <a href="https://distrowatch.com/table.php?distribution=${slug}">${esc(name)} page on DistroWatch</a> ` +
    `for release notes and checksums.</p>`,
  size,
})

const tracker = (n: number, file: string, name: string, size: number): ArticleSeed => {
  const id = (0x5f3a91 + n * 7919).toString(16)
  return {
    title: name,
    link: `https://linuxtracker.org/index.php?page=torrent-details&id=${id}`,
    torrentURL: `https://linuxtracker.org/download.php?id=${id}&f=${encodeURIComponent(file)}.torrent`,
    author: 'linuxtracker',
    description:
      `<table><tr><th>File</th><td>${esc(file)}</td></tr><tr><th>Size</th><td>${(size / GiB).toFixed(2)} GiB</td></tr></table>` +
      `<p>Seed after downloading! <img src="https://linuxtracker.org/images/seed.png" alt="seed"></p>`,
    size,
  }
}

const vodo = (title: string, about: string, size: number, magnet = false): ArticleSeed => {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
  const hash = Array.from(slug.padEnd(40, 'x'))
    .map((c) => (c.charCodeAt(0) % 16).toString(16))
    .join('')
    .slice(0, 40)
  return {
    title,
    link: `https://vodo.net/${slug}`,
    torrentURL: magnet
      ? `magnet:?xt=urn:btih:${hash}&dn=${encodeURIComponent(title)}&tr=${encodeURIComponent('udp://tracker.opentrackr.org:1337/announce')}`
      : `https://vodo.net/media/torrents/${slug}.torrent`,
    author: 'VODO',
    description: `<p>${esc(about)}</p><p>Free to share under a Creative Commons licence. <a href="https://vodo.net/${slug}">Watch the trailer</a>.</p>`,
    size,
  }
}

const film = (id: string, title: string, year: number, note: string, size: number): ArticleSeed => ({
  title: `${title} (${year})`,
  link: `https://archive.org/details/${id}`,
  torrentURL: `https://archive.org/download/${id}/${id}_archive.torrent`,
  author: 'Internet Archive',
  description:
    `<img src="https://archive.org/services/img/${id}" width="160" alt=""><p><b>${esc(title)}</b> (${year}). ${esc(note)}</p>` +
    `<p>This film is in the public domain in the United States. <a href="https://archive.org/details/${id}">More at archive.org</a></p>`,
  size,
})

const dataset = (hash: string, title: string, license: string, size: number): ArticleSeed => ({
  title,
  link: `https://academictorrents.com/details/${hash}`,
  torrentURL: `https://academictorrents.com/download/${hash}.torrent`,
  author: 'Academic Torrents',
  description: `<p>${esc(title)}</p><ul><li>License: ${esc(license)}</li><li>Size: ${(size / GiB).toFixed(2)} GiB</li></ul>`,
  size,
})

export const FEEDS: FeedSeed[] = [
  {
    path: 'Linux\\DistroWatch Torrents',
    url: 'https://distrowatch.com/news/torrents.xml',
    title: 'DistroWatch.com: Torrents',
    articles: [
      distro('almalinux-9.5-x86_64-dvd.iso', 'AlmaLinux 9.5', 'alma', 11.2 * GiB),
      distro('ubuntu-24.10-desktop-amd64.iso', 'Ubuntu 24.10', 'ubuntu', 5.7 * GiB),
      distro('kubuntu-24.10-desktop-amd64.iso', 'Kubuntu 24.10', 'kubuntu', 4.1 * GiB),
      distro('xubuntu-24.10-desktop-amd64.iso', 'Xubuntu 24.10', 'xubuntu', 3.9 * GiB),
      distro('ubuntu-24.04.1-desktop-amd64.iso', 'Ubuntu 24.04.1', 'ubuntu', 5.78 * GiB),
      distro('debian-live-12.8.0-amd64-kde.iso', 'Debian 12.8.0 KDE', 'debian', 3.2 * GiB),
      distro('Fedora-KDE-Live-x86_64-41-1.4.iso', 'Fedora 41 KDE', 'fedora', 2.6 * GiB),
      distro('linuxmint-22.1-beta-cinnamon-64bit.iso', 'Linux Mint 22.1 Beta', 'mint', 2.8 * GiB),
      distro('manjaro-kde-24.2.1-241216-linux612.iso', 'Manjaro 24.2.1 KDE', 'manjaro', 4.0 * GiB),
      distro('MX-23.4_x64.iso', 'MX Linux 23.4', 'mx', 2.1 * GiB),
      distro('endeavouros-2024.09.22-x86_64.iso', 'EndeavourOS 2024.09.22', 'endeavour', 2.9 * GiB),
      distro('alpine-standard-3.21.0-x86_64.iso', 'Alpine Linux 3.21.0', 'alpine', 0.25 * GiB),
      distro('openSUSE-Leap-15.6-DVD-x86_64-Media.iso', 'openSUSE Leap 15.6', 'opensuse', 4.3 * GiB),
      distro('Zorin-OS-17.2-Core-64-bit.iso', 'Zorin OS 17.2 Core', 'zorin', 3.6 * GiB),
      distro('elementaryos-8.0-stable-amd64.20241122rc.iso', 'elementary OS 8.0 RC', 'elementary', 3.4 * GiB),
    ],
    upcoming: [
      distro('ubuntu-25.04-beta-desktop-amd64.iso', 'Ubuntu 25.04 Beta', 'ubuntu', 5.9 * GiB),
      distro('debian-12.9.0-amd64-netinst.iso', 'Debian 12.9.0', 'debian', 0.63 * GiB),
      distro('ubuntu-24.04.2-desktop-amd64.iso', 'Ubuntu 24.04.2', 'ubuntu', 5.9 * GiB),
    ],
  },
  {
    path: 'Linux\\Linuxtracker',
    url: 'https://linuxtracker.org/rss_torrents.php?feed=dl',
    title: 'Linuxtracker — latest torrents',
    articles: [
      tracker(1, 'slackware64-15.0-install-dvd.iso', 'Slackware 15.0 x86_64 DVD', 3.6 * GiB),
      tracker(2, 'Parrot-security-6.2_amd64.iso', 'Parrot Security 6.2', 5.6 * GiB),
      tracker(3, 'Qubes-R4.2.3-x86_64.iso', 'Qubes OS R4.2.3', 6.5 * GiB),
      tracker(4, 'void-live-x86_64-20240314-xfce.iso', 'Void Linux 20240314 Xfce', 1.0 * GiB),
      tracker(5, 'Solus-4.6-Budgie.iso', 'Solus 4.6 Budgie', 2.4 * GiB),
      tracker(6, 'antiX-23.2_x64-full.iso', 'antiX 23.2 full', 1.6 * GiB),
      tracker(7, 'Q4OS-5.6-x64.r1.iso', 'Q4OS 5.6', 1.4 * GiB),
      tracker(8, 'garuda-dr460nized-linux-zen-241124.iso', 'Garuda Linux Dr460nized 241124', 3.3 * GiB),
      tracker(9, 'cachyos-desktop-linux-241221.iso', 'CachyOS 241221', 2.7 * GiB),
      tracker(10, 'nixos-gnome-24.11-x86_64-linux.iso', 'NixOS 24.11 GNOME', 2.5 * GiB),
      tracker(11, 'tails-amd64-6.10.img', 'Tails 6.10', 1.4 * GiB),
      tracker(12, 'gentoo-install-amd64-minimal-20241215.iso', 'Gentoo minimal 20241215', 0.7 * GiB),
      tracker(13, 'puppy-fossa64-9.5.iso', 'Puppy Linux FossaPup64 9.5', 0.4 * GiB),
      tracker(14, 'kali-linux-2024.4-live-amd64.iso', 'Kali Linux 2024.4 Live', 4.1 * GiB),
      tracker(15, 'ubuntu-24.10-desktop-arm64.iso', 'Ubuntu 24.10 Desktop arm64', 3.0 * GiB),
    ],
    upcoming: [tracker(16, 'archlinux-2025.01.01-x86_64.iso', 'Arch Linux 2025.01.01', 1.2 * GiB)],
  },
  {
    path: 'Media\\VODO',
    url: 'https://vodo.net/feeds/public',
    title: 'VODO — free-to-share films and series',
    articles: [
      vodo('Pioneer One S01E01', 'An object in the sky spreads radiation over North America.', 352 * MiB),
      vodo('Pioneer One S01E02', 'The investigation of the capsule continues.', 361 * MiB),
      vodo('Pioneer One S01E03', 'The Canadian connection.', 349 * MiB, true),
      vodo('Pioneer One S01E04', 'Taking the cosmonaut.', 357 * MiB),
      vodo('Pioneer One S01E05', 'Pioneer One season finale, part one.', 366 * MiB),
      vodo('Pioneer One S01E06', 'Pioneer One season finale, part two.', 371 * MiB),
      vodo('Caminandes S01E01 Llama Drama', 'Koro the llama wants to cross the road.', 61 * MiB),
      vodo('Caminandes S01E02 Gran Dillama', 'Koro and the electric fence.', 72 * MiB, true),
      vodo('Caminandes S01E03 Llamigos', 'Koro meets Oti the penguin.', 88 * MiB),
      vodo('Sita Sings the Blues (2008)', 'Nina Paley’s animated retelling of the Ramayana.', 742 * MiB),
      vodo('The Yes Men Fix the World (2009)', 'Two activists impersonate corporate spokesmen.', 1.2 * GiB),
      vodo('Route of Acceptance (2012)', 'Three possible futures of a young woman.', 1.4 * GiB),
      vodo('Big Buck Bunny 1080p', 'The Blender Foundation’s second open movie.', 691 * MiB),
      vodo('Sintel 1080p', 'A girl searches for her baby dragon.', 1.1 * GiB),
      vodo('Tears of Steel 1080p', 'Science fiction, shot in Amsterdam.', 1.3 * GiB),
    ],
    upcoming: [vodo('Pioneer One S02E01', 'Season two begins.', 380 * MiB)],
  },
  {
    path: 'Media\\Internet Archive: Feature Films',
    url: 'https://archive.org/services/collection-rss.php?collection=feature_films',
    title: 'Internet Archive: Feature Films',
    articles: [
      film('night_of_the_living_dead', 'Night of the Living Dead', 1968, 'George A. Romero’s horror classic.', 1.1 * GiB),
      film('Plan_9_from_Outer_Space_1959', 'Plan 9 from Outer Space', 1959, 'Ed Wood’s science-fiction cult film.', 1.7 * GiB),
      film('his_girl_friday', 'His Girl Friday', 1940, 'Screwball comedy with Cary Grant and Rosalind Russell.', 1.3 * GiB),
      film('TheGeneral_201810', 'The General', 1926, 'Buster Keaton’s Civil War locomotive chase.', 1.0 * GiB),
      film('nosferatu', 'Nosferatu', 1922, 'F. W. Murnau’s silent vampire film.', 0.9 * GiB),
      film('Charade_201802', 'Charade', 1963, 'Audrey Hepburn and Cary Grant in Paris.', 1.6 * GiB),
      film('Detour1945', 'Detour', 1945, 'Edgar G. Ulmer’s film noir.', 0.8 * GiB),
      film('doa_1950', 'D.O.A.', 1950, 'A poisoned man investigates his own murder — film noir.', 1.0 * GiB),
      film('carnival_of_souls', 'Carnival of Souls', 1962, 'Independent psychological horror.', 0.9 * GiB),
      film('TheLastManOnEarth1964', 'The Last Man on Earth', 1964, 'Vincent Price against a plague of vampires.', 1.1 * GiB),
      film('house_on_haunted_hill_ipod', 'House on Haunted Hill', 1959, 'Vincent Price hosts a haunted party.', 0.9 * GiB),
      film('TheLittleShopOfHorrors1960', 'The Little Shop of Horrors', 1960, 'Roger Corman’s black comedy.', 0.8 * GiB),
      film('TheKid1921', 'The Kid', 1921, 'Charlie Chaplin and Jackie Coogan.', 0.7 * GiB),
      film('SherlockJr', 'Sherlock Jr.', 1924, 'Buster Keaton steps into a movie screen.', 0.6 * GiB),
      film('Metropolis1927', 'Metropolis', 1927, 'Fritz Lang’s science-fiction epic.', 2.1 * GiB),
    ],
    upcoming: [film('scarlet_street', 'Scarlet Street', 1945, 'Fritz Lang’s film noir.', 1.2 * GiB)],
  },
  {
    path: 'Academic Torrents',
    url: 'https://academictorrents.com/rss.php',
    title: 'Academic Torrents — new uploads',
    articles: [
      dataset('323a0048d87ca79b68f12a6350a57776b6a3b7fb', 'MNIST handwritten digits', 'CC BY-SA 3.0', 0.05 * GiB),
      dataset('463ba7ec7f37ed414c12fbb71ebf6431eada2d7a', 'CIFAR-10 python version', 'MIT', 0.16 * GiB),
      dataset('a58fbbe4b0e2e88e0d6c0f9b5a3d1e5e1c5e2a11', 'LibriSpeech ASR corpus', 'CC BY 4.0', 59 * GiB),
      dataset('b5c4a1e8d3f2e1c0b9a8f7e6d5c4b3a2f1e0d9c8', 'Mozilla Common Voice 19.0 (en)', 'CC0', 82 * GiB),
      dataset('c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d0', 'Wikipedia enwiki dump 2024-12-01', 'CC BY-SA 4.0', 22.8 * GiB),
      dataset('d9c8b7a6f5e4d3c2b1a0f9e8d7c6b5a4f3e2d1c0', 'OpenStreetMap planet 2024-12-02', 'ODbL 1.0', 76.8 * GiB),
      dataset('e0f1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9', 'FMA: Free Music Archive (large)', 'CC BY 4.0', 93.3 * GiB),
      dataset('f1e2d3c4b5a6f7e8d9c0b1a2f3e4d5c6b7a8f9e0', 'arXiv bulk metadata 2024', 'CC0', 3.9 * GiB),
      dataset('a1a2a3a4a5a6a7a8a9b0b1b2b3b4b5b6b7b8b9c0', 'Stanford Large Network Dataset Collection', 'BSD', 8.1 * GiB),
      dataset('b1b2b3b4b5b6b7b8b9c0c1c2c3c4c5c6c7c8c9d0', 'Project Gutenberg plain-text corpus', 'Public domain', 11.4 * GiB),
      dataset('c1c2c3c4c5c6c7c8c9d0d1d2d3d4d5d6d7d8d9e0', 'TED-LIUM 3 speech corpus', 'CC BY-NC-ND 3.0', 50.6 * GiB),
      dataset('d1d2d3d4d5d6d7d8d9e0e1e2e3e4e5e6e7e8e9f0', 'NASA Apollo 11 mission audio', 'Public domain', 7.7 * GiB),
      dataset('e1e2e3e4e5e6e7e8e9f0f1f2f3f4f5f6f7f8f9a0', 'Wikidata JSON dump 2024-11', 'CC0', 115 * GiB),
      dataset('f2f3f4f5f6f7f8f9a0a1a2a3a4a5a6a7a8a9b0b1', 'OpenSLR Mini LibriSpeech', 'CC BY 4.0', 0.4 * GiB),
      dataset('a3a4a5a6a7a8a9b0b1b2b3b4b5b6b7b8b9c0c1c2', 'Tiny ImageNet 200', 'Research only', 0.24 * GiB),
    ],
    upcoming: [dataset('b4b5b6b7b8b9c0c1c2c3c4c5c6c7c8c9d0d1d2d3', 'Wikipedia enwiki dump 2025-01-01', 'CC BY-SA 4.0', 23.1 * GiB)],
  },
  {
    path: 'Media\\Blender Studio',
    url: 'https://studio.blender.org/films/feed.xml',
    title: '',
    articles: [],
    upcoming: [],
    hasError: true,
  },
]

export interface RuleSeed {
  name: string
  def: Record<string, unknown>
}

export const RULES: RuleSeed[] = [
  {
    name: 'Caminandes episodes',
    def: {
      enabled: true,
      mustContain: 'Caminandes',
      episodeFilter: '1x1-;',
      smartFilter: true,
      affectedFeeds: ['https://vodo.net/feeds/public'],
      torrentParams: { category: 'Movies/Blender', tags: ['cc-by'], save_path: '' },
    },
  },
  {
    name: 'Ubuntu desktop ISOs',
    def: {
      enabled: true,
      useRegex: true,
      mustContain: '^ubuntu-\\d+\\.\\d+(\\.\\d+)?-desktop-amd64',
      mustNotContain: 'beta|rc',
      affectedFeeds: ['https://distrowatch.com/news/torrents.xml', 'https://linuxtracker.org/rss_torrents.php?feed=dl'],
      torrentParams: { category: 'Linux/Ubuntu', tags: ['iso'], stopped: true },
    },
  },
  {
    name: 'Film noir',
    def: {
      enabled: false,
      mustContain: 'Detour|D.O.A.|Scarlet*',
      mustNotContain: '',
      affectedFeeds: ['https://archive.org/services/collection-rss.php?collection=feature_films'],
      ignoreDays: 7,
      torrentParams: { category: 'Movies', tags: ['public-domain'], save_path: '/media/Movies/Noir' },
    },
  },
]
