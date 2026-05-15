import { doc, getDoc, onSnapshot, setDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { SiteConfig } from '../types';
import { OperationType, handleFirestoreError } from '../lib/firestoreError';

const COLLECTION_NAME = 'System_Config';
const DOC_ID = 'site_config';
const DEFAULT_BOOTH_COORDS = {
  lat: 36.0917,
  lng: -115.1751,
};

export const DEFAULT_SITE_CONFIG: SiteConfig = {
  eventName: 'Google Next 2026',
  location: 'Las Vegas',
  partner: 'Google Cloud',
  boothLat: DEFAULT_BOOTH_COORDS.lat,
  boothLng: DEFAULT_BOOTH_COORDS.lng,
};

const sanitizeCoordinate = (value: unknown, fallback: number): number => (
  typeof value === 'number' && Number.isFinite(value) ? value : fallback
);

const sanitizeSiteConfig = (data: Partial<SiteConfig> | undefined): SiteConfig => ({
  eventName: typeof data?.eventName === 'string' && data.eventName.trim()
    ? data.eventName.trim()
    : DEFAULT_SITE_CONFIG.eventName,
  location: typeof data?.location === 'string' && data.location.trim()
    ? data.location.trim()
    : DEFAULT_SITE_CONFIG.location,
  partner: typeof data?.partner === 'string' && data.partner.trim()
    ? data.partner.trim()
    : DEFAULT_SITE_CONFIG.partner,
  boothLat: sanitizeCoordinate(data?.boothLat, DEFAULT_BOOTH_COORDS.lat),
  boothLng: sanitizeCoordinate(data?.boothLng, DEFAULT_BOOTH_COORDS.lng),
  updatedAt: typeof data?.updatedAt === 'number' && Number.isFinite(data.updatedAt)
    ? data.updatedAt
    : undefined,
  updatedBy: typeof data?.updatedBy === 'string' && data.updatedBy.trim()
    ? data.updatedBy.trim()
    : undefined,
});

export const siteConfigService = {
  async getSiteConfig(): Promise<SiteConfig> {
    try {
      const snap = await getDoc(doc(db, COLLECTION_NAME, DOC_ID));
      if (!snap.exists()) return DEFAULT_SITE_CONFIG;
      return sanitizeSiteConfig(snap.data() as Partial<SiteConfig>);
    } catch (error) {
      console.error(`[SiteConfig] Failed to load ${COLLECTION_NAME}/${DOC_ID}, using defaults`, error);
      return DEFAULT_SITE_CONFIG;
    }
  },

  async saveSiteConfig(config: Partial<SiteConfig>, updatedBy: string): Promise<void> {
    try {
      const docRef = doc(db, COLLECTION_NAME, DOC_ID);
      const currentSnap = await getDoc(docRef);
      const currentConfig = currentSnap.exists()
        ? sanitizeSiteConfig(currentSnap.data() as Partial<SiteConfig>)
        : DEFAULT_SITE_CONFIG;
      const clean = sanitizeSiteConfig({
        ...currentConfig,
        ...config,
      });
      await setDoc(doc(db, COLLECTION_NAME, DOC_ID), {
        ...clean,
        updatedAt: Date.now(),
        updatedBy,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `${COLLECTION_NAME}/${DOC_ID}`);
    }
  },

  subscribeToSiteConfig(callback: (config: SiteConfig) => void) {
    return onSnapshot(
      doc(db, COLLECTION_NAME, DOC_ID),
      (snapshot) => {
        if (!snapshot.exists()) {
          callback(DEFAULT_SITE_CONFIG);
          return;
        }
        callback(sanitizeSiteConfig(snapshot.data() as Partial<SiteConfig>));
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, `${COLLECTION_NAME}/${DOC_ID}`);
      },
    );
  },
};
