import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Post,
  Query,
  Req,
  UseGuards,
  ValidationPipe,
} from '@nestjs/common';
import { ShopAuthGuard } from '../common/guards/shop-auth.guard';
import { NUMERIC_ID_RE, STORE_DOMAIN_RE } from '../common/security/public-limits';
import { EntitlementService } from '../billing/entitlement.service';
import { GenerateHighlightsDto, ReplySuggestionDto } from './ai.dto';
import { AiService, WORKERS_AI_FALLBACK_MODEL } from './ai.service';
import { HighlightsService } from './highlights.service';

type AuthRequest = { storeDomain?: string };

function requireStore(req: AuthRequest): string {
  if (!req.storeDomain || !STORE_DOMAIN_RE.test(req.storeDomain)) {
    throw new BadRequestException('Missing or invalid auth');
  }
  return req.storeDomain;
}

@Controller('api/admin/ai')
@UseGuards(ShopAuthGuard)
export class AiController {
  constructor(
    private readonly ai: AiService,
    private readonly highlights: HighlightsService,
    private readonly entitlement?: EntitlementService,
  ) {}

  @Get('status')
  status() {
    const workersAi = this.ai.workersAiAvailable;
    const configured = workersAi;
    return {
      configured,
      workersAi,
      provider: 'workers-ai',
      model: this.ai.model,
      fallbackModel: WORKERS_AI_FALLBACK_MODEL,
      data: {
        configured,
        workersAi,
        provider: 'workers-ai',
        model: this.ai.model,
        fallbackModel: WORKERS_AI_FALLBACK_MODEL,
      },
    };
  }

  @Post('reply-suggestion')
  async replySuggestion(
    @Body(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }))
    dto: ReplySuggestionDto,
    @Req() req: AuthRequest,
  ) {
    const storeDomain = requireStore(req);
    await this.entitlement?.assertFeatureAllowed(storeDomain, 'ai_reply');
    return { data: await this.ai.suggestReply(storeDomain, dto) };
  }

  @Post('highlights')
  async generateHighlights(
    @Body(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }))
    dto: GenerateHighlightsDto,
    @Req() req: AuthRequest,
  ) {
    const storeDomain = requireStore(req);
    await this.entitlement?.assertFeatureAllowed(storeDomain, 'ai_highlights');
    const outcome = await this.highlights.generateAdmin(storeDomain, dto.productId, dto.force === true);
    return { data: outcome };
  }

  @Get('highlights')
  async getHighlights(@Query('productId') productId: string | undefined, @Req() req: AuthRequest) {
    if (!productId || !NUMERIC_ID_RE.test(productId)) throw new BadRequestException('Invalid productId');
    return { data: await this.highlights.getAdmin(requireStore(req), productId) };
  }
}
