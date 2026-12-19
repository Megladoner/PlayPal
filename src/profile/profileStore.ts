export const PROFILE_STORAGE_KEY = 'playpal_profile_v1';

export type PresetAvatarId =
  | 'rose'
  | 'explorer'
  | 'portrait'
  | 'crown'
  | 'cat'
  | 'star'
  | 'fox'
  | 'bolt';

export const PRESET_AVATARS: Array<{ id: PresetAvatarId; label: string }> = [
  { id: 'explorer', label: 'Explorer' },
  { id: 'rose', label: 'Rose' },
  { id: 'portrait', label: 'Classic' },
  { id: 'crown', label: 'Crown' },
  { id: 'cat', label: 'Cat' },
  { id: 'fox', label: 'Fox' },
  { id: 'star', label: 'Star' },
  { id: 'bolt', label: 'Bolt' },
];

export interface LudoProfileStats extends Record<string, number> {
  vsAiPlayed: number;
  roomPlayed: number;
  localPlayed: number;
  wins: number;
  captures: number;
  sixesRolled: number;
}

export interface ProfileStats {
  ludo: LudoProfileStats;
  [gameId: string]: Record<string, number>;
}

export interface UserProfile {
  name: string;
  avatarType: 'preset' | 'custom';
  avatarId: PresetAvatarId;
  customImageDataUrl?: string;
  createdAt: number;
  updatedAt: number;
  stats: ProfileStats;
}

export interface ProfileInput {
  name: string;
  avatarType: 'preset' | 'custom';
  avatarId: PresetAvatarId;
  customImageDataUrl?: string;
}

export function sanitizeProfileName(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim().slice(0, 18);
}

export function createEmptyLudoStats(): LudoProfileStats {
  return {
    vsAiPlayed: 0,
    roomPlayed: 0,
    localPlayed: 0,
    wins: 0,
    captures: 0,
    sixesRolled: 0,
  };
}

export function getLudoTotalPlayed(stats: LudoProfileStats): number {
  return stats.vsAiPlayed + stats.roomPlayed + stats.localPlayed;
}

export function createUserProfile(input: ProfileInput, now = Date.now()): UserProfile {
  const cleanName = sanitizeProfileName(input.name);
  if (!cleanName) {
    throw new Error('Please enter a display name.');
  }
  const hasCustom = input.avatarType === 'custom' && Boolean(input.customImageDataUrl);
  return {
    name: cleanName,
    avatarType: hasCustom ? 'custom' : 'preset',
    avatarId: input.avatarId,
    customImageDataUrl: hasCustom ? input.customImageDataUrl : undefined,
    createdAt: now,
    updatedAt: now,
    stats: {
      ludo: createEmptyLudoStats(),
    },
  };
}

export function updateUserProfile(
  existing: UserProfile,
  patch: Partial<ProfileInput>,
  now = Date.now(),
): UserProfile {
  const nextName =
    patch.name !== undefined ? sanitizeProfileName(patch.name) : existing.name;
  if (!nextName) {
    throw new Error('Please enter a display name.');
  }

  const nextAvatarType = patch.avatarType ?? existing.avatarType;
  const nextAvatarId = patch.avatarId ?? existing.avatarId;
  const nextCustomUrl =
    nextAvatarType === 'custom'
      ? (patch.customImageDataUrl ?? existing.customImageDataUrl)
      : undefined;

  return {
    ...existing,
    name: nextName,
    avatarType: nextAvatarType === 'custom' && nextCustomUrl ? 'custom' : 'preset',
    avatarId: nextAvatarId,
    customImageDataUrl: nextCustomUrl,
    updatedAt: now,
  };
}

export function recordLudoMatchStats(
  profile: UserProfile,
  match: {
    mode: 'computer' | 'room' | 'local';
    won: boolean;
    captures: number;
    sixesRolled: number;
  },
  now = Date.now(),
): UserProfile {
  const current = profile.stats.ludo ?? createEmptyLudoStats();
  const nextLudo: LudoProfileStats = {
    vsAiPlayed: current.vsAiPlayed + (match.mode === 'computer' ? 1 : 0),
    roomPlayed: current.roomPlayed + (match.mode === 'room' ? 1 : 0),
    localPlayed: current.localPlayed + (match.mode === 'local' ? 1 : 0),
    wins: current.wins + (match.won ? 1 : 0),
    captures: current.captures + Math.max(0, Math.floor(match.captures)),
    sixesRolled: current.sixesRolled + Math.max(0, Math.floor(match.sixesRolled)),
  };

  return {
    ...profile,
    updatedAt: now,
    stats: {
      ...profile.stats,
      ludo: nextLudo,
    },
  };
}

function isValidPresetId(value: unknown): value is PresetAvatarId {
  return typeof value === 'string' && PRESET_AVATARS.some((a) => a.id === value);
}

function safeNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : 0;
}

export function loadProfile(): UserProfile | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(PROFILE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<UserProfile>;
    if (!parsed || typeof parsed.name !== 'string') return null;
    const cleanName = sanitizeProfileName(parsed.name);
    if (!cleanName) return null;

    const rawLudo: Partial<LudoProfileStats> = parsed.stats?.ludo ?? {};
    const customUrl =
      typeof parsed.customImageDataUrl === 'string' && parsed.customImageDataUrl.startsWith('data:image/')
        ? parsed.customImageDataUrl
        : undefined;
    const avatarType =
      parsed.avatarType === 'custom' && customUrl ? 'custom' : 'preset';
    const avatarId: PresetAvatarId = isValidPresetId(parsed.avatarId)
      ? parsed.avatarId
      : 'explorer';

    return {
      name: cleanName,
      avatarType,
      avatarId,
      customImageDataUrl: customUrl,
      createdAt: safeNumber(parsed.createdAt) || Date.now(),
      updatedAt: safeNumber(parsed.updatedAt) || Date.now(),
      stats: {
        ...(parsed.stats ?? {}),
        ludo: {
          vsAiPlayed: safeNumber(rawLudo.vsAiPlayed),
          roomPlayed: safeNumber(rawLudo.roomPlayed),
          localPlayed: safeNumber(rawLudo.localPlayed),
          wins: safeNumber(rawLudo.wins),
          captures: safeNumber(rawLudo.captures),
          sixesRolled: safeNumber(rawLudo.sixesRolled),
        },
      },
    };
  } catch {
    return null;
  }
}

export function saveProfile(profile: UserProfile): boolean {
  if (typeof window === 'undefined') return false;
  try {
    window.localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(profile));
    return true;
  } catch {
    return false;
  }
}

/**
 * Resizes and center-crops an uploaded image file to a compact 160x160 data URL
 * so it stores reliably in localStorage and loads instantaneously.
 */
export function resizeImageFileToDataUrl(file: File, size = 160): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Please select a valid image file.'));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the selected image.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Could not load the selected image.'));
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            reject(new Error('Image processing is not supported in this browser.'));
            return;
          }

          const minDim = Math.min(img.width, img.height);
          const sx = (img.width - minDim) / 2;
          const sy = (img.height - minDim) / 2;
          ctx.drawImage(img, sx, sy, minDim, minDim, 0, 0, size, size);
          resolve(canvas.toDataURL('image/jpeg', 0.84));
        } catch {
          reject(new Error('Failed to process the selected image.'));
        }
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}
