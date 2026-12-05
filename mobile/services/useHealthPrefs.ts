/** What the person tracks, their weight unit, and height — from the cached profile. */
import { useCallback, useEffect, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { useAuth } from '@/context/AuthContext';
import { apiPaths, getProfile, readCachedGet, type Profile, type TrackedMetric } from './api';
import { normalizeTracked, resolveWeightUnit, type WeightUnit } from './healthMetrics';

export interface HealthPrefs {
  tracked: TrackedMetric[];
  weightUnit: WeightUnit;
  heightCm: number | null;
  profile: Profile | null;
  reload: () => void;
}

export function useHealthPrefs(): HealthPrefs {
  const { gate } = useAuth();
  const [profile, setProfile] = useState<Profile | null>(null);

  useEffect(() => {
    readCachedGet<Profile>(apiPaths.profile).then((p) => { if (p) setProfile((prev) => prev ?? p); }).catch(() => {});
  }, []);

  const reload = useCallback(() => {
    getProfile().then(setProfile).catch(() => {});
  }, []);
  useFocusEffect(reload);

  return {
    tracked: normalizeTracked(profile?.tracked_metrics),
    weightUnit: resolveWeightUnit(profile?.weight_unit, gate?.country),
    heightCm: profile?.height_cm ?? null,
    profile,
    reload,
  };
}
