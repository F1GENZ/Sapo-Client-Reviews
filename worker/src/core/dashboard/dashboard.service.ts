import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { catalogLabels } from '../catalog/product-label';
import type { CatalogLabel } from '../catalog/product-label';
import { runSection } from '../health/degraded-section';
import { ReviewProductStoreService } from '../review/review-product-store.service';
import { QnaStoreService } from '../qna/qna-store.service';

type ProductStat = {
  productId: string;
  title: string;
  image: string | null;
  reviewCount: number;
  avgRating: number;
  qnaTotal: number;
  qnaUnanswered: number;
};

type AttentionProduct = {
  productId: string;
  title: string;
  image: string | null;
  reviewAvg: number;
  reviewCount: number;
  qnaUnanswered: number;
  reason: 'low_rating' | 'unanswered_qna' | 'mixed';
};

type DashboardOverview = {
  productCount: number;
  totalReviews: number;
  totalQuestions: number;
  totalAnswered: number;
  totalUnanswered: number;
  responseRate: number;
  globalAvg: number;
  globalDist: Record<number, number>;
  statusCounts: { approved: number; pending: number; hidden: number; spam: number; unreplied: number };
  qnaStatusCounts: { all: number; pending: number; hidden: number; answered: number; unanswered: number };
  verifiedCount: number;
  withMediaCount: number;
  recentReviews: Array<{
    id: string; rating: number; author: string; content: string;
    created_at: number; productId: string; productTitle?: string; productImage?: string;
    status?: string; verified?: boolean; hasReply?: boolean; media?: unknown[];
  }>;
  recentQuestions: Array<{
    id: string; question: string; author: string; status?: string;
    answered: boolean; created_at: number; productId: string; productTitle?: string;
  }>;
  rankedProducts: Array<{
    id: string; title: string; image?: string | null; count: number; avg: number;
  }>;
  lastUpdated?: string;
  reviewTrend: Array<{ date: string; count: number }>;
  attentionProducts: AttentionProduct[];
  productStats: ProductStat[];
  degraded: string[];
};

const DAY_MS = 86_400_000;
const VN_OFFSET_MS = 7 * 3_600_000;
const TREND_DAYS = 14;
const RECENT_LIMIT = 8;
const RANKED_LIMIT = 5;
const ATTENTION_LIMIT = 5;
const PRODUCT_STATS_LIMIT = 500;
const LOW_RATING_THRESHOLD = 4;
const LOW_RATING_MIN_APPROVED = 3;

const round1 = (value: number): number => Math.round(value * 10) / 10;

@Injectable()
export class DashboardService {
  private readonly logger = new Logger(DashboardService.name);

  constructor(
    private readonly reviewStore: ReviewProductStoreService,
    private readonly qnaStore: QnaStoreService,
    private readonly prisma: PrismaService,
  ) {}

  async getOverview(storeDomain: string): Promise<DashboardOverview> {
    const install = await this.prisma.appInstall.findUnique({
      where: { storeDomain },
      select: { shopId: true },
    });
    if (!install) {
      throw new NotFoundException({ code: 'install_not_found', message: 'App not installed for this store' });
    }
    const shopId = install.shopId;
    const degraded: string[] = [];

    const [allReviews, allQuestions] = await Promise.all([
      runSection(this.logger, 'reviewStats', degraded, () =>
        this.prisma.reviewProduct.findMany({ where: { shopId } }),
      ),
      runSection(this.logger, 'qnaStats', degraded, () =>
        this.prisma.qnaQuestion.findMany({ where: { shopId } }),
      ),
    ]);

    const reviewRows = allReviews ?? [];
    const questionRows = allQuestions ?? [];

    const statusCounts = { approved: 0, pending: 0, hidden: 0, spam: 0, unreplied: 0 };
    const globalDist: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    let verifiedCount = 0;
    let withMediaCount = 0;
    let approvedRatingSum = 0;
    let approvedRatingCount = 0;
    const { startMs, dates } = this.trendWindow();
    const trendByDay = new Map<string, number>();

    type ProductAgg = {
      productId: string;
      storedTitle: string;
      storedImage: string | null;
      reviewCount: number;
      approvedCount: number;
      approvedRatingSum: number;
      qnaTotal: number;
      qnaAnswered: number;
    };
    const productMap = new Map<string, ProductAgg>();
    const ensureProd = (productId: string): ProductAgg => {
      let entry = productMap.get(productId);
      if (!entry) {
        entry = {
          productId,
          storedTitle: '',
          storedImage: null,
          reviewCount: 0,
          approvedCount: 0,
          approvedRatingSum: 0,
          qnaTotal: 0,
          qnaAnswered: 0,
        };
        productMap.set(productId, entry);
      }
      return entry;
    };

    const reviewProductIds = new Set<string>();
    for (const r of reviewRows) {
      reviewProductIds.add(r.productId);
      const st = String(r.status || '');
      if (st === 'approved') statusCounts.approved += 1;
      else if (st === 'pending') statusCounts.pending += 1;
      else if (st === 'hidden') statusCounts.hidden += 1;
      else if (st === 'spam') statusCounts.spam += 1;
      if (!r.reply || r.reply.trim() === '') statusCounts.unreplied += 1;
      if (r.verified) verifiedCount += 1;
      if (r.media !== null && r.media !== undefined && (!Array.isArray(r.media) || r.media.length > 0)) {
        withMediaCount += 1;
      }

      const agg = ensureProd(r.productId);
      agg.reviewCount += 1;
      if (r.productTitle && r.productTitle > agg.storedTitle) agg.storedTitle = r.productTitle;
      if (r.productImage && (!agg.storedImage || r.productImage > agg.storedImage)) agg.storedImage = r.productImage;

      if (st === 'approved') {
        const rating = Number(r.rating) || 0;
        approvedRatingSum += rating;
        approvedRatingCount += 1;
        agg.approvedCount += 1;
        agg.approvedRatingSum += rating;
        if (rating >= 1 && rating <= 5) globalDist[rating] = (globalDist[rating] ?? 0) + 1;
      }

      const createdMs = Number(r.createdAt ?? 0n);
      if (createdMs >= startMs) {
        const day = new Date(createdMs + VN_OFFSET_MS).toISOString().slice(0, 10);
        trendByDay.set(day, (trendByDay.get(day) ?? 0) + 1);
      }
    }

    let qnaPending = 0;
    let qnaHidden = 0;
    let totalAnswered = 0;
    for (const q of questionRows) {
      const st = String(q.status || '');
      if (st === 'pending') qnaPending += 1;
      else if (st === 'hidden') qnaHidden += 1;
      const isAnswered = typeof q.answer === 'string' && q.answer.length > 0;
      if (isAnswered) totalAnswered += 1;

      const agg = ensureProd(q.productId);
      agg.qnaTotal += 1;
      if (isAnswered) agg.qnaAnswered += 1;
      if (q.productTitle && q.productTitle > agg.storedTitle) agg.storedTitle = q.productTitle;
      if (q.productImage && (!agg.storedImage || q.productImage > agg.storedImage)) agg.storedImage = q.productImage;
    }

    const recentReviewItems = [...reviewRows]
      .sort((a, b) => Number(b.createdAt ?? 0n) - Number(a.createdAt ?? 0n))
      .slice(0, RECENT_LIMIT);
    const recentQuestionItems = [...questionRows]
      .sort((a, b) => Number(b.createdAt ?? 0n) - Number(a.createdAt ?? 0n))
      .slice(0, RECENT_LIMIT);

    const allProductRows = [...productMap.values()].map((entry) => ({
      productId: entry.productId,
      storedTitle: entry.storedTitle,
      storedImage: entry.storedImage,
      reviewCount: entry.reviewCount,
      approvedCount: entry.approvedCount,
      avgRating: round1(entry.approvedCount > 0 ? entry.approvedRatingSum / entry.approvedCount : 0),
      qnaTotal: entry.qnaTotal,
      qnaUnanswered: Math.max(0, entry.qnaTotal - entry.qnaAnswered),
    }));

    const attentionEntries = allProductRows
      .map((row) => {
        const lowRating = row.approvedCount >= LOW_RATING_MIN_APPROVED && row.avgRating < LOW_RATING_THRESHOLD;
        const unanswered = row.qnaUnanswered > 0;
        if (!lowRating && !unanswered) return null;
        const reason: AttentionProduct['reason'] = lowRating && unanswered ? 'mixed' : lowRating ? 'low_rating' : 'unanswered_qna';
        return { row, reason };
      })
      .filter((entry): entry is { row: (typeof allProductRows)[number]; reason: AttentionProduct['reason'] } => entry !== null)
      .sort((a, b) =>
        Number(b.reason === 'mixed') - Number(a.reason === 'mixed') ||
        b.row.qnaUnanswered - a.row.qnaUnanswered ||
        a.row.avgRating - b.row.avgRating,
      )
      .slice(0, ATTENTION_LIMIT);

    const rankedRows = [...allProductRows]
      .sort((a, b) => b.reviewCount + b.qnaTotal - (a.reviewCount + a.qnaTotal) || a.productId.localeCompare(b.productId))
      .slice(0, PRODUCT_STATS_LIMIT);

    const labels = await runSection(this.logger, 'catalogLabels', degraded, () =>
      catalogLabels(
        this.prisma,
        shopId,
        [
          ...recentReviewItems.map((row) => row.productId),
          ...recentQuestionItems.map((row) => row.productId),
          ...rankedRows.map((row) => row.productId),
          ...attentionEntries.map((entry) => entry.row.productId),
        ],
      ),
    );
    const labelOf = (productId: string): CatalogLabel | undefined => labels?.get(productId);

    const productStats: ProductStat[] = rankedRows.map((row) => ({
      productId: row.productId,
      title: labelOf(row.productId)?.title || row.storedTitle,
      image: labelOf(row.productId)?.image || row.storedImage,
      reviewCount: row.reviewCount,
      avgRating: row.avgRating,
      qnaTotal: row.qnaTotal,
      qnaUnanswered: row.qnaUnanswered,
    }));
    const attentionProducts: AttentionProduct[] = attentionEntries.map(({ row, reason }) => ({
      productId: row.productId,
      title: labelOf(row.productId)?.title || row.storedTitle,
      image: labelOf(row.productId)?.image || row.storedImage,
      reviewAvg: row.avgRating,
      reviewCount: row.reviewCount,
      qnaUnanswered: row.qnaUnanswered,
      reason,
    }));

    const totalReviews = reviewRows.length;
    const totalQuestions = questionRows.length;
    const totalUnanswered = Math.max(0, totalQuestions - totalAnswered);
    const globalAvg = approvedRatingCount > 0 ? round1(approvedRatingSum / approvedRatingCount) : 0;
    const reviewTrend = dates.map((date) => ({ date, count: trendByDay.get(date) ?? 0 }));

    return {
      productCount: reviewProductIds.size,
      totalReviews,
      totalQuestions,
      totalAnswered,
      totalUnanswered,
      responseRate: totalQuestions ? Math.round((totalAnswered / totalQuestions) * 100) : 0,
      globalAvg,
      globalDist,
      statusCounts,
      qnaStatusCounts: {
        all: totalQuestions,
        pending: qnaPending,
        hidden: qnaHidden,
        answered: totalAnswered,
        unanswered: totalUnanswered,
      },
      verifiedCount,
      withMediaCount,
      rankedProducts: productStats
        .filter((p) => p.reviewCount > 0)
        .sort((a, b) => b.reviewCount - a.reviewCount)
        .slice(0, RANKED_LIMIT)
        .map((p) => ({ id: p.productId, title: p.title, image: p.image, count: p.reviewCount, avg: p.avgRating })),
      recentReviews: recentReviewItems.map((r) => {
        const label = labelOf(r.productId);
        return {
          id: r.reviewId,
          rating: r.rating,
          author: r.author,
          content: r.content?.slice(0, 200) || '',
          created_at: Number(r.createdAt),
          productId: r.productId,
          productTitle: label?.title || r.productTitle || undefined,
          productImage: label?.image || r.productImage || undefined,
          status: r.status,
          verified: r.verified,
          hasReply: !!r.reply,
          media: Array.isArray(r.media) ? r.media : [],
        };
      }),
      recentQuestions: recentQuestionItems.map((q) => ({
        id: q.questionId,
        question: q.question?.slice(0, 200) || '',
        author: q.author,
        status: q.status,
        answered: !!q.answer,
        created_at: Number(q.createdAt),
        productId: q.productId,
        productTitle: labelOf(q.productId)?.title || q.productTitle || undefined,
      })),
      reviewTrend,
      attentionProducts,
      productStats,
      degraded: [...degraded].sort(),
      lastUpdated: new Date().toISOString(),
    };
  }

  private trendWindow(): { startMs: number; dates: string[] } {
    const localToday = Math.floor((Date.now() + VN_OFFSET_MS) / DAY_MS) * DAY_MS;
    const startLocal = localToday - (TREND_DAYS - 1) * DAY_MS;
    const dates = Array.from({ length: TREND_DAYS }, (_, index) =>
      new Date(startLocal + index * DAY_MS).toISOString().slice(0, 10),
    );
    return { startMs: startLocal - VN_OFFSET_MS, dates };
  }
}
