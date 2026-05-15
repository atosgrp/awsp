export interface Demo {
  id: string;
  title: string;
  description: string;
  valueProposition: string;
  instructions: string;
  scriptOutline: string;
  demoUrl: string;
  links?: DemoLinks;
  demoIntro: string;
  introImages: string[];
  closingRemarks: string;
  importanceAndInnovation: string;
  architectureMapUrl?: string;
  codeSamples: CodeSample[];
  category: string;
  createdAt: number;
}

export interface DemoLinks {
  demoVideo: string[];
  presentation: string[];
  caseStudy: string[];
}

export interface DemoRun {
  id: string;
  demoId: string;
  demoTitle: string;
  customerName?: string;
  customerEmail?: string;
  customerCompany?: string;
  runAt: number;
  userId: string;
}

export interface CodeSample {
  id: string;
  label: string;
  code: string;
  language: string;
}

export interface User {
  id: string;
  email: string;
  role: 'admin' | 'user';
  status?: 'invited' | 'active';
  uid?: string | null;
  lastActive?: number | null;
  firstName?: string;
  lastName?: string;
  preferredName?: string;
  displayName?: string;
  photoURL?: string;
  createdAt?: number;
  authorizedBy?: string;
  authorizedAt?: number;
}

export interface Lead {
  id: string;
  atosOwner: string; // email or name
  atosOwnerId: string; // uid
  firstName: string;
  lastName: string;
  title?: string;
  company: string;
  email: string;
  phone: string;
  areasOfInterest: string[];
  heatRating: number; // 1-5
  voiceNote: string;
  linkedInUrl: string;
  capturedOn: number;
  badgePhotoUrl?: string;
  badgeThumbnailUrl?: string;
}

export interface Photo {
  id: string;
  url: string; // base64 high-res
  thumbnailUrl: string; // base64 low-res
  ownerId: string;
  ownerName: string;
  timestamp: number;
  bingoChallenge?: string;
  type: 'bingo' | 'general';
}

export interface BingoTile {
  id: string;
  challenge: string;
  completed: boolean;
  photoId?: string;
  thumbnailUrl?: string;
}

export interface BingoBoard {
  id: string; // same as userId
  userId: string;
  userName: string;
  tiles: BingoTile[];
  completedCount: number;
}

export interface KnowledgeDoc {
  id: string;
  title: string;
  filename: string;
  mimeType: string;
  url?: string; // Firebase Storage URL
  storagePath?: string; // Path in Firebase Storage
  data?: string; // Legacy base64 data
  uploadedBy: string;
  uploadedAt: number;
  vector_embedding?: number[]; // Firestore vector index field used by findNearest
  text?: string; // Truncated plain-text content stored for RAG context retrieval
}

export interface TeamPin {
  id: string;
  userId: string;
  userEmail: string;
  userName: string;
  lat: number;
  lng: number;
  note: string;
  tags: string[];
  timestamp: number;
}

export interface LiveBriefing {
  id: string;
  title: string;
  summary: string;
  url: string;
  relevantDocId?: string;
  sourceName?: string;
  sourceDomain?: string;
  ingestSourceLabel?: string;
  atos_strategic_value: string;
  outreach_icebreaker_text: string;
  timestamp: number;
  published_at: string; // ISO 8601
  sort_key: number; // Unix timestamp for sorting
  status?: 'active' | 'deleted' | 'archived';
  isVerified?: boolean;
  embedding?: number[];
  urlHash?: string;
}

export interface IntelFeedConfig {
  searchQuery: string;
  domainWhitelist: string[];
  rssFeedUrls: string[];
}

export interface SiteConfig {
  eventName: string;
  location: string;
  partner: string;
  boothLat?: number;
  boothLng?: number;
  updatedAt?: number;
  updatedBy?: string;
}
