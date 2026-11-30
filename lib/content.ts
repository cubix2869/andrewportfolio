/**
 * Every piece of factual copy on the site lives here.
 *
 * Rules for editing:
 * - Only add facts that are confirmed (résumé, LinkedIn export, project repos).
 * - Leave `links` empty rather than inventing a URL. Empty links are never rendered.
 * - Never add stats, dates, ratings or times that are not verified.
 */

export type LinkKind = 'github' | 'demo' | 'video' | 'devpost' | 'paper';
export interface ProjectLink {
  kind: LinkKind;
  label: string;
  href: string;
}

export interface Project {
  slug: string;
  name: string;
  zone: 'biomedical' | 'workshop';
  summary: string;
  problem: string;
  details: string[];
  /** Confirmed personal contribution. Left empty until confirmed. */
  contribution?: string;
  tech: string[];
  /** A screenshot shown in the project write-up */
  image?: { src: string; alt: string; width: number; height: number };
  links: ProjectLink[];
  flagship: boolean;
}

export const person = {
  name: 'Andrew Song',
  school: 'University of Toronto',
  program: 'Engineering Science',
  heroLine: 'Engineering Science student at the University of Toronto.',
  heroSub: 'Building across software, hardware, and healthcare.',
  about: 'I like building prototypes and technology from my random 3am ideas.',
  aboutMore: 'In my free time, I enjoy cubing, chess, piano, guitar, and playing badminton with friends.',
  contactLine: 'If you want to build something, talk, or play a game of chess, reach out.',
  links: {
    linkedin: 'https://www.linkedin.com/in/andrewsong0/',
    instagram: 'https://www.instagram.com/andrewsong0/',
    email: 'sandrew2869@gmail.com',
    schoolEmail: 'and.song@mail.utoronto.ca',
    // Add when confirmed:
    github: '',
    resume: '', // e.g. '/resume/andrew-song.pdf' once the file is in public/resume/
  },
};

/** Brantford Expositor article on his CWOSSA badminton win (2023). */
export const badminton = {
  article: 'https://www.brantfordexpositor.ca/sports/local-sports/junior-badminton-players-win-cwossa-medals',
};

/** Andrew's chess numbers, as he gave them (2026-11-30). */
export const chess = {
  stats: [
    { value: '2541', label: 'Bullet rating' },
    { value: '#41', label: 'Ultrabullet, worldwide' },
    { value: '2360', label: 'Ultrabullet rating' },
    { value: '55,000', label: 'Games played' },
  ],
  history: [
    'Grand Erie District School Board champion 8 times, with a record of 54 wins, 1 draw and 1 loss',
    'First recipient of the Brantford Chess Club’s $500 senior chess scholarship',
    'Ranked #41 in the world in ultrabullet on lichess.org (2024), with 200+ tournament wins and 50+ grandmasters defeated',
  ],
  lichess: 'https://lichess.org/@/AnShen',
  /** Brantford Expositor article on the high-school championship where his winning streak ended. */
  article: 'https://www.brantfordexpositor.ca/sports/npc-chess-players-long-winning-streak-ends-at-high-school-championship/' as string,
};

/** Andrew's piano repertoire (from his list). */
export const piano = {
  instagram: 'https://www.instagram.com/piano01234567/',
  instagramHandle: 'piano01234567',
  /** Instagram posts embedded in the piano panel */
  posts: [
    'https://www.instagram.com/p/Dcen4GFB-_p/',
    'https://www.instagram.com/p/DcYbkZCRJFU/',
    'https://www.instagram.com/p/DcUcEo3vZ_7/',
  ],
  /** counts for the most-viewed reel, read from Instagram on 2026-11-29 */
  postStats: {
    'https://www.instagram.com/p/Dcen4GFB-_p/': { views: '747K', likes: '83K' },
  } as Record<string, { views: string; likes: string }>,
  repertoire: [
    'Chopin, Ballade No. 1 in G minor, Op. 23',
    'Chopin, Ballade No. 4 in F minor, Op. 52',
    'Chopin, Étude Op. 10 No. 1',
    'Chopin, Étude Op. 10 No. 4',
    'Beethoven, Sonata No. 8 “Pathétique”, Op. 13',
    'Chopin, Ballade No. 3 in A-flat major',
    'Chopin, Étude Op. 25 No. 11 in A minor',
    'Chopin, Mazurka No. 6 in A minor',
    'Mozart, Fantasia in C minor, K. 475',
    'Bach, English Suite No. 4 in F major',
    'Barber, Pas de deux',
    'Platti, Sonata II in C major, Op. 1 No. 2',
    'Krebs, Suite No. 1 in D major',
    'Dussek, Sonatina in E-flat major',
    'Beethoven, “Moonlight” Sonata, 1st movement',
    'Rachmaninoff, Prelude, C-sharp minor, Op. 3 No. 2',
    'Rachmaninoff, Prelude, G minor, Op. 23 No. 5',
    'Liszt, La Campanella',
    'Chopin, Polonaise in A-flat major, Op. 53',
    'Liszt, Liebestraum No. 3',
    'Liszt, Paganini Étude No. 6, S. 141',
    'Tchaikovsky, October, The Seasons, Op. 37a',
    'Chopin, Nouvelle Étude No. 1 in F minor',
    'Schumann, Aufschwung, Op. 12 No. 2',
    'Mozart, Sonata No. 16 in C major, K. 545',
    'Mozart, Rondo alla Turca',
    'Clementi, Sonatina in C major, Op. 36 No. 1',
    'Bach, Prelude and Fugue in B-flat minor, BWV 867',
    'Debussy, Arabesque No. 1, L. 66',
    'Satie, Gymnopédie No. 1',
  ],
  /** also on the self-playing keyboard */
  extra: ['Beethoven, “Moonlight” Sonata, 3rd movement', 'Chopin, Étude Op. 10 No. 12'],
  /** Spotify playlist ids (the embed shows each playlist's own name and cover) */
  spotify: ['6ihla1u9l0VaOOSzPue1lV', '0K76gzdv2ARRfDejzb4DJj'],
};

export const interests = [
  {
    id: 'cube',
    label: "Rubik's cube",
    text: 'I speedcube. The cube at the entrance is a fully working puzzle: scramble it, solve it, see what happens.',
  },
  {
    id: 'chess',
    label: 'Chess',
    text: 'I play chess. There’s a playable board in the playground, with an optional computer opponent.',
  },
  {
    id: 'piano',
    label: 'Piano',
    text: 'I play piano. The keyboard in the playground is synthesized live in your browser.',
  },
  {
    id: 'shuttle',
    label: 'Badminton',
    text: 'I play badminton. A shuttlecock always flips to fly cork-first, and you can try launching one in the playground.',
  },
  {
    id: 'laptop',
    label: 'Technical work',
    text: 'Software, hardware and research projects.',
  },
] as const;

export const projects: Project[] = [
  {
    slug: 'glucose-monitoring',
    name: 'Machine-learning glucose monitoring',
    zone: 'biomedical',
    summary:
      'Take a photo of a glucose test strip and an AI model tells you your blood glucose concentration from its colour: a non-invasive alternative to finger pricks.',
    problem:
      'Millions of people with diabetes must prick their fingers to monitor blood glucose, making routine testing painful and invasive. This project investigates a non-invasive alternative by using glucose concentrations in tears and sweat as proxies for blood glucose levels.',
    details: [
      'You photograph a test strip and the model reads its colour to estimate your blood glucose.',
      'I trained it on strip colours from glucose levels like those in tears and sweat, measured in CIELAB.',
      'It predicts with an R² of 0.948.',
      'The same idea could work in contact lenses, sweat patches or skin sensors.',
    ],
    tech: ['Python', 'Computer vision', 'AutoCAD', 'Machine learning', 'Kaggle', 'CIELAB'],
    links: [],
    flagship: true,
  },
  {
    slug: 'assistive-devices',
    name: 'Assistive biomedical devices',
    zone: 'biomedical',
    summary:
      'CAD-designed, 3D-printed assistive devices, including grip aids, IV wedges and post-carpal-tunnel-release splints. 11 were donated.',
    problem:
      'Small accessibility aids are often expensive or hard to find in the right size. Printing them lets the design fit the person.',
    details: [
      'Grip aids, IV wedges and splints for after carpal tunnel surgery.',
      'I design each one in CAD and 3D print it to fit.',
      '11 have been donated.',
    ],
    tech: ['CAD', '3D printing'],
    links: [],
    flagship: false,
  },
  {
    slug: 'endocrine-model',
    name: 'Artificial pancreas',
    zone: 'biomedical',
    summary:
      'An Arduino model of the endocrine system that keeps blood sugar in check with insulin, using pumps, tubing and water.',
    problem:
      'Feedback loops in the body are easy to describe and hard to picture. A working model makes the loop visible.',
    details: [
      'Water running through tubing plays the bloodstream, and a voltage stands in for blood sugar.',
      'When that level climbs, the Arduino switches on pumps that send “insulin” into the loop and bring it back down, the way a pancreas would.',
    ],
    tech: ['Arduino', 'C++'],
    links: [],
    flagship: false,
  },



  {
    slug: 'findex-ai',
    name: 'FinDex AI',
    zone: 'workshop',
    summary: 'An AI-powered iOS app for identifying fish and tracking catches.',
    problem: 'Anglers want to know what they caught and keep a log without typing it all in.',
    details: [
      'Snap a photo and it tells you the species.',
      'Log each catch with its weight and keep track of your stats.',
      'Compete live against other anglers, build a fish collection, and earn badges and rewards.',
    ],
    tech: ['iOS', 'Image classification', 'Machine learning'],
    image: { src: 'shots/findex-signin.png', alt: 'FinDex AI sign-in screen: “Your pocket fishing companion”', width: 680, height: 1404 },
    links: [],
    flagship: false,
  },

];

export const experience: { id: string; title: string; org: string; text: string; embed?: string; links?: { href: string; label: string }[] }[] = [
  {
    id: 'uoft',
    title: 'Engineering Science',
    org: 'University of Toronto',
    text: 'Studying Engineering Science, with an interest in the Machine Intelligence major. Courses: CIV102, ESC101, ESC103, ESC194, PHY180 and ESC180.',
  },
  {
    id: 'htn',
    title: 'Hack the North 2026',
    org: 'Hackathon',
    text: 'Built Japlan, an iMessage travel planning assistant.',
    links: [
      { href: 'https://japlan-rho.vercel.app/', label: 'Open Japlan' },
      { href: 'https://github.com/MicrophoneAle/Japlan', label: 'Japlan on GitHub' },
    ],
  },
  {
    id: 'htv',
    title: 'Hack the Valley',
    org: 'Hackathon',
    text: 'Built Rupert, your personalized physical rehabilitation coach.',
    links: [
      { href: 'https://rupert-seven.vercel.app/', label: 'Open Rupert' },
      { href: 'https://github.com/JerryCodeGrind/RehabTrainer', label: 'Rupert on GitHub' },
    ],
  },
  {
    id: 'sne',
    title: 'S&E Content Creator',
    org: 'University of Toronto',
    text: 'Content creator for the University of Toronto.',
    embed: 'https://www.instagram.com/p/DeHlqDgtyLq/',
  },
  {
    id: 'shad',
    title: 'SHAD',
    org: 'University of British Columbia, 2024',
    text: 'Attended SHAD at the University of British Columbia in 2024.',
  },
  {
    id: 'sedulous',
    title: 'Sedulous',
    org: 'Personal brand',
    text: 'Beyond the ordinary.',
  },
];

export interface Award {
  id: string;
  title: string;
  org: string;
  year?: string;
  detail?: string;
  group: 'academic' | 'play';
  /** shown as a medal in the 3D hall */
  medal?: 'gold' | 'silver' | 'orchid' | 'ion' | 'court';
  link?: string;
}

/** Verified awards only (from Andrew's LinkedIn list). A curated selection, not the full list. */
export const awards: Award[] = [
  {
    id: 'hillier',
    link: 'https://www.jameshillierfoundation.com/scholarship-information/',
    title: 'James Hillier Scholarship',
    org: 'James Hillier Foundation',
    year: '2026',
    detail: 'One of four recipients, $28,000 for studies in scientific research.',
    group: 'academic',
    medal: 'gold',
  },
  {
    id: 'principals-trophy',
    title: 'Principal’s Trophy',
    org: 'North Park Collegiate',
    year: '2026',
    detail: 'One of about 250 graduates.',
    group: 'academic',
    medal: 'ion',
  },
  {
    id: 'lt-gov',
    title: 'Lieutenant Governor’s Community Volunteer Award for Students',
    org: 'Government of Ontario',
    year: '2026',
    group: 'academic',
  },
  {
    id: 'peo',
    title: 'PEO Chapter Engineering Scholarship',
    org: 'Professional Engineers Ontario',
    year: '2026',
    group: 'academic',
  },
  {
    id: 'uoft-book',
    title: 'University of Toronto National Book Award',
    org: 'University of Toronto',
    group: 'academic',
  },
  {
    id: 'basef',
    title: 'Silver Merit and a special award, glucose monitoring research',
    org: 'BASEF',
    group: 'academic',
    medal: 'silver',
  },
  {
    id: 'euclid',
    title: 'Euclid Math Contest, top 2% in Canada',
    org: 'University of Waterloo',
    group: 'academic',
  },
  {
    id: 'lichess',
    title: '#41 in the world, ultrabullet chess',
    org: 'lichess.org',
    year: '2024',
    group: 'play',
    medal: 'orchid',
  },
  {
    id: 'board-chess',
    title: 'District school board chess champion, 8 times',
    org: 'Grand Erie District School Board',
    group: 'play',
  },
  {
    id: 'cwossa',
    title: 'CWOSSA badminton, 1st place',
    org: 'Central Western Ontario Secondary Schools Association',
    year: '2023',
    group: 'play',
    medal: 'court',
  },
];

export const sections = [
  { id: 'home', label: 'Home' },
  { id: 'about', label: 'About' },
  { id: 'work', label: 'Work' },
  { id: 'playground', label: 'Playground' },
  { id: 'awards', label: 'Awards' },
  { id: 'experience', label: 'Experience' },
  { id: 'contact', label: 'Contact' },
] as const;

export type SectionId = (typeof sections)[number]['id'];

/** Set NEXT_PUBLIC_SITE_URL to the deployed domain for correct OG/sitemap URLs. */
export const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://www.andrewsong.me';
