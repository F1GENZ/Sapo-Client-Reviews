import type { PrismaService } from '../database/prisma.service';
import { firstImageUrl } from './slider-payload';

/**
 * Social-proof popup feed: the most recent approved reviews at or above the shop's configured
 * minimum rating. Names arrive already masked ("Nguyễn V."), no email/phone ever leaves this
 * endpoint, and only validated https product/review thumbnail URLs are returned.
 */

export type PopupFeedItem = {
  product_id: string;
  product_title: string;
  product_handle: string | null;
  product_image: string | null;
  review_image: string | null;
  rating: number;
  verified: boolean;
  author: string;
  excerpt: string;
  created_at: number;
};

export type PopupFeed = { v: 1; updated_at: number; items: PopupFeedItem[] };

const MAX_ITEMS = 10;
const EXCERPT_LIMIT = 120;
const MAX_IMAGE_URL_LEN = 2000;

export const sanitizeImageUrl = (raw: unknown): string | null => {
  if (typeof raw !== 'string') return null;
  let trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_IMAGE_URL_LEN || /\s/.test(trimmed) || trimmed.includes('@')) return null;
  if (trimmed.startsWith('//')) trimmed = `https:${trimmed}`;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' ? parsed.toString() : null;
  } catch {
    return null;
  }
};

const firstChar = (word: string): string => Array.from(word)[0] ?? '';

/** "Nguyễn Văn A" -> "Nguyễn A."; a single name collapses to its first letter + '.'. */
export const maskPopupName = (raw: string): string => {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes('@')) return 'Khách';
  if (trimmed.replace(/\D/g, '').length >= 8) return 'Khách';
  const words = trimmed.split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'Khách';
  if (words.length === 1) return `${firstChar(words[0])}.`;
  return `${words[0]} ${firstChar(words[words.length - 1])}.`;
};

export const emptyPopupFeed = (): PopupFeed => ({ v: 1, updated_at: Date.now(), items: [] });

type CatalogRow = { productId: string; title: string | null; handle: string | null; image: string | null };

type FeedRow = {
  productId: string;
  productTitle: string | null;
  productName: string | null;
  productHandle: string | null;
  productImage: string | null;
  media: unknown;
  rating: number;
  verified: boolean;
  author: string;
  content: string;
  title: string | null;
  createdAt: bigint;
};

export const buildPopupFeed = async (prisma: PrismaService, shopId: string, minRating: number): Promise<PopupFeed> => {
  const rows = (await prisma.reviewProduct.findMany({
    where: { shopId, status: 'approved', rating: { gte: Math.max(1, Math.min(5, Math.floor(minRating))) } },
    orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
    take: MAX_ITEMS,
  })) as unknown as FeedRow[];
  const productIds = [...new Set(rows.map((row) => String(row.productId)))];
  const catalogRows = productIds.length
    ? ((await prisma.catalogProduct.findMany({ where: { shopId, productId: { in: productIds }, deletedAt: null } })) as unknown as CatalogRow[])
    : [];
  const labels = new Map(catalogRows.map((row) => [String(row.productId), row]));
  const items: PopupFeedItem[] = rows.map((row) => {
    const label = labels.get(String(row.productId));
    return {
      product_id: String(row.productId),
      product_title: String(row.productTitle || row.productName || label?.title || 'Sản phẩm').slice(0, 100),
      product_handle: row.productHandle || label?.handle || null,
      product_image: sanitizeImageUrl(label?.image) ?? sanitizeImageUrl(row.productImage),
      review_image: sanitizeImageUrl(firstImageUrl(row.media, (url) => sanitizeImageUrl(url) !== null)),
      rating: Math.max(1, Math.min(5, Number(row.rating) || 5)),
      verified: Boolean(row.verified),
      author: maskPopupName(String(row.author || '')),
      excerpt: String(row.content || row.title || '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, EXCERPT_LIMIT),
      created_at: Number(row.createdAt) || 0,
    };
  });
  return { v: 1, updated_at: Date.now(), items };
};
