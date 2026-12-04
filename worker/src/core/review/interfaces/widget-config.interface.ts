export type FormMode = 'hidden' | 'optional' | 'required';

export type SocialProofPosition = 'bottom-left' | 'bottom-right' | 'top-left' | 'top-right';
export type SocialProofImageSource = 'product' | 'review';

export type SocialProofConfig = {
  /** Master switch; new features default OFF so existing shops see no UI change. */
  enabled: boolean;
  position: SocialProofPosition;
  /** Seconds before the first popup appears (0-60). */
  initial_delay_sec: number;
  /** Seconds each popup stays visible (3-30). */
  display_duration_sec: number;
  /** Seconds between popup shows (5-120). */
  interval_sec: number;
  /** Entrance/exit transition speed in milliseconds (150-1000). */
  animation_ms: number;
  max_per_session: number;
  /** Feed keeps reviews at or above this rating (4-5 star default). */
  min_rating: number;
  show_image: boolean;
  image_source: SocialProofImageSource;
  link_to_product: boolean;
  show_verified: boolean;
  show_excerpt: boolean;
  show_time: boolean;
  offset_y: number;
  bg_color: string;
  text_color: string;
  muted_color: string;
  star_color: string;
  border_color: string;
  radius: number;
  show_on_mobile: boolean;
};

export const DEFAULT_SOCIAL_PROOF: SocialProofConfig = {
  enabled: false,
  position: 'bottom-left',
  initial_delay_sec: 2,
  display_duration_sec: 6,
  interval_sec: 10,
  animation_ms: 300,
  max_per_session: 3,
  min_rating: 4,
  show_image: true,
  image_source: 'product',
  link_to_product: true,
  show_verified: true,
  show_excerpt: true,
  show_time: true,
  offset_y: 16,
  bg_color: '#ffffff',
  text_color: '#1a1a1a',
  muted_color: '#6b7280',
  star_color: '#f59e0b',
  border_color: '#e5e7eb',
  radius: 12,
  show_on_mobile: true,
};

export const SOCIAL_PROOF_POSITIONS: readonly SocialProofPosition[] = ['bottom-left', 'bottom-right', 'top-left', 'top-right'];
export const SOCIAL_PROOF_IMAGE_SOURCES: readonly SocialProofImageSource[] = ['product', 'review'];
export const SOCIAL_PROOF_HEX_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

export const SOCIAL_PROOF_INT_RANGES = {
  initial_delay_sec: [0, 60],
  display_duration_sec: [3, 30],
  interval_sec: [5, 120],
  animation_ms: [150, 1000],
  max_per_session: [1, 20],
  min_rating: [1, 5],
  offset_y: [0, 160],
  radius: [0, 24],
} as const;

export const SOCIAL_PROOF_BOOLEAN_KEYS = ['enabled', 'show_image', 'link_to_product', 'show_verified', 'show_excerpt', 'show_time', 'show_on_mobile'] as const;
export const SOCIAL_PROOF_COLOR_KEYS = ['bg_color', 'text_color', 'muted_color', 'star_color', 'border_color'] as const;

type IntKey = keyof typeof SOCIAL_PROOF_INT_RANGES;

const clampInt = (value: unknown, key: IntKey): number => {
  const [low, high] = SOCIAL_PROOF_INT_RANGES[key];
  return Number.isInteger(value) && (value as number) >= low && (value as number) <= high ? (value as number) : DEFAULT_SOCIAL_PROOF[key];
};

const normalizeHex = (value: unknown, fallback: string): string => {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  return SOCIAL_PROOF_HEX_RE.test(trimmed) ? trimmed.toLowerCase() : fallback;
};

const normalizeBool = (value: unknown, fallback: boolean): boolean => (typeof value === 'boolean' ? value : fallback);

export const normalizeSocialProof = (raw: unknown): SocialProofConfig => {
  const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const position = source.position;
  const imageSource = source.image_source;
  return {
    enabled: source.enabled === true,
    position: SOCIAL_PROOF_POSITIONS.includes(position as SocialProofPosition) ? (position as SocialProofPosition) : DEFAULT_SOCIAL_PROOF.position,
    initial_delay_sec: clampInt(source.initial_delay_sec, 'initial_delay_sec'),
    display_duration_sec: clampInt(source.display_duration_sec, 'display_duration_sec'),
    interval_sec: clampInt(source.interval_sec, 'interval_sec'),
    animation_ms: clampInt(source.animation_ms, 'animation_ms'),
    max_per_session: clampInt(source.max_per_session, 'max_per_session'),
    min_rating: clampInt(source.min_rating, 'min_rating'),
    show_image: normalizeBool(source.show_image, DEFAULT_SOCIAL_PROOF.show_image),
    image_source: SOCIAL_PROOF_IMAGE_SOURCES.includes(imageSource as SocialProofImageSource)
      ? (imageSource as SocialProofImageSource)
      : DEFAULT_SOCIAL_PROOF.image_source,
    link_to_product: normalizeBool(source.link_to_product, DEFAULT_SOCIAL_PROOF.link_to_product),
    show_verified: normalizeBool(source.show_verified, DEFAULT_SOCIAL_PROOF.show_verified),
    show_excerpt: normalizeBool(source.show_excerpt, DEFAULT_SOCIAL_PROOF.show_excerpt),
    show_time: normalizeBool(source.show_time, DEFAULT_SOCIAL_PROOF.show_time),
    offset_y: clampInt(source.offset_y, 'offset_y'),
    bg_color: normalizeHex(source.bg_color, DEFAULT_SOCIAL_PROOF.bg_color),
    text_color: normalizeHex(source.text_color, DEFAULT_SOCIAL_PROOF.text_color),
    muted_color: normalizeHex(source.muted_color, DEFAULT_SOCIAL_PROOF.muted_color),
    star_color: normalizeHex(source.star_color, DEFAULT_SOCIAL_PROOF.star_color),
    border_color: normalizeHex(source.border_color, DEFAULT_SOCIAL_PROOF.border_color),
    radius: clampInt(source.radius, 'radius'),
    show_on_mobile: normalizeBool(source.show_on_mobile, DEFAULT_SOCIAL_PROOF.show_on_mobile),
  };
};

export interface WidgetConfig {
  formPhoneMode: FormMode;
  formEmailMode?: FormMode;
  formTitleMode?: FormMode;
  formContentMode?: FormMode;
  reviewQnaDisplayMode: 'tabs' | 'stacked';
  autoApprove?: boolean;
  requirePurchaseToReview?: boolean;
  requireLogin?: boolean;
  allowQnA?: boolean;
  allowImage?: boolean;
  allowVideo?: boolean;
  curatedSliderEnabled?: boolean;
  curatedSliderCount?: number;
  aiHighlightsEnabled?: boolean;
  social_proof: SocialProofConfig;
}

export const DEFAULT_WIDGET_CONFIG: WidgetConfig = {
  formPhoneMode: 'optional',
  reviewQnaDisplayMode: 'tabs',
  curatedSliderEnabled: true,
  curatedSliderCount: 15,
  aiHighlightsEnabled: false,
  social_proof: { ...DEFAULT_SOCIAL_PROOF },
};
