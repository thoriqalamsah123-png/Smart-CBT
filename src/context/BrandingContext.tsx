import React, { createContext, useContext, useEffect, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db, isFirebaseConfigured } from '../firebase/config';
import type { ApplicationSettings } from '../types';
import { isSafeUrl } from '../utils/crypto';

export const DEFAULT_BRANDING: ApplicationSettings = {
  appName: 'SMART CBT',
  institutionName: 'Lembaga Pendidikan Terpadu',
  description: 'Platform Evaluasi Akademik, Ujian Online, dan Try Out Berbasis Komputer.',
  primaryColor: '#059669',
  logoUrl: '/src/assets/images/smart_cbt_emblem_1796518049457.jpg',
  faviconUrl: '/src/assets/images/smart_cbt_emblem_1796518049457.jpg',
  academicYear: '2026/2027',
  semester: 'Ganjil',
  examPeriod: 'Penilaian Akhir Semester',
  allowSelfRegistration: true,
  defaultTabTolerance: 3,
};

interface BrandingContextValue {
  settings: ApplicationSettings;
  loading: boolean;
}

const BrandingContext = createContext<BrandingContextValue>({
  settings: DEFAULT_BRANDING,
  loading: true,
});

export function BrandingProvider({ children }: { children: React.ReactNode }) {
  const [settings, setSettings] = useState<ApplicationSettings>(DEFAULT_BRANDING);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!isFirebaseConfigured) {
      setLoading(false);
      return;
    }

    const ref = doc(db, 'application_settings', 'global');
    const unsubscribe = onSnapshot(
      ref,
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as Partial<ApplicationSettings>;
          setSettings({
            ...DEFAULT_BRANDING,
            ...data,
            logoUrl: isSafeUrl(data.logoUrl) ? (data.logoUrl as string) : DEFAULT_BRANDING.logoUrl,
            faviconUrl: isSafeUrl(data.faviconUrl) ? (data.faviconUrl as string) : DEFAULT_BRANDING.faviconUrl,
          });
        } else {
          setSettings(DEFAULT_BRANDING);
        }
        setLoading(false);
      },
      (err) => {
        console.warn('Branding listener fallback to defaults:', err.message);
        setLoading(false);
      }
    );

    return unsubscribe;
  }, []);

  useEffect(() => {
    document.title = `${settings.appName} — ${settings.institutionName}`;
    if (settings.primaryColor) {
      document.documentElement.style.setProperty('--brand-primary', settings.primaryColor);
    }
    if (isSafeUrl(settings.faviconUrl)) {
      let link = document.querySelector<HTMLLinkElement>("link[rel~='icon']");
      if (!link) {
        link = document.createElement('link');
        link.rel = 'icon';
        document.head.appendChild(link);
      }
      link.href = settings.faviconUrl;
    }
  }, [settings]);

  return (
    <BrandingContext.Provider value={{ settings, loading }}>
      {children}
    </BrandingContext.Provider>
  );
}

export function useBranding() {
  return useContext(BrandingContext);
}
