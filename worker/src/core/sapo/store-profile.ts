import { mergeInstallMetadataKey } from '../database/install-metadata';
import type { PrismaService } from '../database/prisma.service';
import type { DomainKind } from '@prisma/client';
import { normalizeShopDomain } from './shop-domain.service';

export const STORE_PROFILE_METADATA_KEY = 'store_profile';
export const DEFAULT_PLAN_PRICE_VND = 119_000;

export interface StoreProfile {
  name?: string;
  primaryDomain?: string;
  email?: string;
  updatedAt?: string;
}

const MAX_PROFILE_TEXT_LENGTH = 200;
const DOMAIN_CHARS_RE = /^[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?$/;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const cleanText = (value: unknown, maxLength = MAX_PROFILE_TEXT_LENGTH): string | undefined => {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, maxLength);
};

const cleanDomain = (value: unknown): string | undefined => {
  const normalized = normalizeShopDomain(value);
  if (!normalized || !normalized.includes('.') || !DOMAIN_CHARS_RE.test(normalized)) {
    return undefined;
  }
  return normalized;
};

const unwrapStorePayload = (raw: unknown): Record<string, unknown> | null => {
  if (!isRecord(raw)) return null;
  if (isRecord(raw.store)) return raw.store;
  if (isRecord(raw.shop)) return raw.shop;
  return raw;
};

/**
 * Extracts non-empty store profile fields from a Sapo `/admin/store.json` response
 * or a `store/update` webhook payload. Omitting absent fields keeps partial merges additive.
 */
export const extractStoreProfile = (raw: unknown): Omit<StoreProfile, 'updatedAt'> => {
  const source = unwrapStorePayload(raw);
  if (!source) return {};

  const name =
    cleanText(source.name) ??
    cleanText(source.store_name) ??
    cleanText(source.shop_name) ??
    cleanText(source.storeName) ??
    cleanText(source.shopName);

  const primaryDomain =
    cleanDomain(source.primary_domain) ??
    cleanDomain(source.primaryDomain) ??
    cleanDomain(source.domain) ??
    cleanDomain(source.custom_domain) ??
    cleanDomain(source.customDomain) ??
    cleanDomain(source.shop_domain) ??
    cleanDomain(source.shopDomain);

  const email = cleanText(source.email) ?? cleanText(source.customer_email);

  const out: Omit<StoreProfile, 'updatedAt'> = {};
  if (name) out.name = name;
  if (primaryDomain) out.primaryDomain = primaryDomain;
  if (email) out.email = email;
  return out;
};

export const readStoreProfile = (metadata: unknown): StoreProfile | null => {
  if (!isRecord(metadata)) return null;
  const rawProfile = metadata[STORE_PROFILE_METADATA_KEY];
  if (!isRecord(rawProfile)) return null;

  const profile: StoreProfile = {};
  const name = cleanText(rawProfile.name);
  const primaryDomain = cleanDomain(rawProfile.primaryDomain);
  const email = cleanText(rawProfile.email);
  const updatedAt = cleanText(rawProfile.updatedAt, 64);

  if (name) profile.name = name;
  if (primaryDomain) profile.primaryDomain = primaryDomain;
  if (email) profile.email = email;
  if (updatedAt) profile.updatedAt = updatedAt;

  return Object.keys(profile).length > 0 ? profile : null;
};

export const formatFallbackShopName = (storeDomain: string): string => {
  const normalized = normalizeShopDomain(storeDomain);
  if (!normalized) return '';
  const slug = normalized.endsWith('.mysapo.net')
    ? normalized.slice(0, -'.mysapo.net'.length)
    : normalized.split('.')[0] ?? normalized;
  const words = slug
    .split(/[-_.]+/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1));
  return words.length > 0 ? words.join(' ') : normalized;
};

export const classifyShopDomainKind = (domain: string, primaryDomain?: string | null): DomainKind => {
  const normalized = normalizeShopDomain(domain);
  if (normalized.endsWith('.mysapo.net')) return 'mysapo';
  const normalizedPrimary = primaryDomain ? normalizeShopDomain(primaryDomain) : '';
  if (normalizedPrimary && normalized === normalizedPrimary) return 'primary';
  return 'custom';
};

export const persistStoreProfile = async (
  prisma: Pick<PrismaService, '$queryRaw'>,
  storeDomain: string,
  rawShop: unknown,
  nowIso: string = new Date().toISOString(),
): Promise<StoreProfile | null> => {
  const extracted = extractStoreProfile(rawShop);
  if (Object.keys(extracted).length === 0) return null;
  if (typeof prisma.$queryRaw !== 'function') {
    return { ...extracted, updatedAt: nowIso };
  }
  const patch: StoreProfile = { ...extracted, updatedAt: nowIso };
  const merged = await mergeInstallMetadataKey(
    prisma,
    storeDomain,
    STORE_PROFILE_METADATA_KEY,
    patch as unknown as Record<string, unknown>,
  );
  return merged ? readStoreProfile({ [STORE_PROFILE_METADATA_KEY]: merged }) ?? patch : null;
};
