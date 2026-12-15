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

function mixHexColor(hex: string, targetHex: string, weight: number): string {
  const clean = (h: string) => {
    const raw = h.replace('#', '');
    if (raw.length !== 6) return [5, 150, 105];
    return [
      parseInt(raw.slice(0, 2), 16),
      parseInt(raw.slice(2, 4), 16),
      parseInt(raw.slice(4, 6), 16),
    ];
  };
  const [r1, g1, b1] = clean(hex);
  const [r2, g2, b2] = clean(targetHex);
  const mix = (a: number, b: number) => Math.round(a * (1 - weight) + b * weight);
  return `#${[mix(r1, r2), mix(g1, g2), mix(b1, b2)]
    .map((n) => Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0'))
    .join('')}`;
}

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
          const safeLogo = isSafeUrl(data.logoUrl)
            ? (data.logoUrl as string)
            : DEFAULT_BRANDING.logoUrl;
          const safeFavicon = isSafeUrl(data.faviconUrl) ? (data.faviconUrl as string) : safeLogo;
          setSettings({
            ...DEFAULT_BRANDING,
            ...data,
            logoUrl: safeLogo,
            faviconUrl: safeFavicon,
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
    const root = document.documentElement.style;
    const primary = /^#[0-9a-fA-F]{6}$/.test(settings.primaryColor || '')
      ? settings.primaryColor
      : '#059669';

    root.setProperty('--brand-primary', primary);
    if (primary.toLowerCase() === '#059669') {
      [
        '--color-emerald-50',
        '--color-emerald-100',
        '--color-emerald-400',
        '--color-emerald-500',
        '--color-emerald-600',
        '--color-emerald-700',
        '--color-emerald-800',
        '--color-emerald-950',
      ].forEach((prop) => root.removeProperty(prop));
    } else {
      root.setProperty('--color-emerald-50', mixHexColor(primary, '#ffffff', 0.92));
      root.setProperty('--color-emerald-100', mixHexColor(primary, '#ffffff', 0.82));
      root.setProperty('--color-emerald-400', mixHexColor(primary, '#ffffff', 0.28));
      root.setProperty('--color-emerald-500', mixHexColor(primary, '#ffffff', 0.14));
      root.setProperty('--color-emerald-600', primary);
      root.setProperty('--color-emerald-700', mixHexColor(primary, '#000000', 0.18));
      root.setProperty('--color-emerald-800', mixHexColor(primary, '#000000', 0.34));
      root.setProperty('--color-emerald-950', mixHexColor(primary, '#020617', 0.78));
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
