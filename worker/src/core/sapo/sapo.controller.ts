import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  Inject,
  Post,
  Query,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { APP_ENV } from '../config/app-config.module';
import type { AppEnv } from '../config/env.schema';
import { IngressRateLimitService } from '../common/security/ingress-rate-limit.service';
import { isTrustedUnsafeOrigin } from '../common/security/origin-policy';
import { clientFingerprint } from '../common/security/client-fingerprint';
import { normalizeStoreDomainCandidate } from '../common/security/public-rate-limit';
import { ShopAuthGuard } from '../common/guards/shop-auth.guard';
import { buildSapoAdminAppUrl } from './admin-app-url';
import { SapoService, type AuthStartResponse, type HandoffResponse } from './sapo.service';
import { HmacVerifierService } from './hmac-verifier.service';
import { SessionService } from './session.service';
import { WebhookService } from './webhook.service';

type RawRequest = Request & { rawBody?: Buffer };
type AuthFlowResponse = AuthStartResponse | HandoffResponse;

const firstQuery = (value: unknown): string | undefined => {
  if (typeof value === 'string') return value;
  if (Array.isArray(value) && typeof value[0] === 'string') return value[0];
  return undefined;
};

const wantsBrowserRedirect = (req: Request): boolean => {
  const accept = String(req.headers?.accept || '').toLowerCase();
  return accept.includes('text/html') && !accept.includes('application/json');
};

const wantsJsonResponse = (req: Request): boolean => {
  const format = firstQuery(req.query?.format)?.toLowerCase();
  if (format === 'json' || format === 'text') return true;
  const xrw = String(req.headers?.['x-requested-with'] || '').toLowerCase();
  if (xrw === 'xmlhttprequest') return true;
  const accept = String(req.headers?.accept || '').toLowerCase();
  return accept.includes('application/json') && !accept.includes('text/html');
};

@Controller('/api')
export class SapoController {
  constructor(
    @Inject(APP_ENV) private readonly env: AppEnv,
    private readonly sapo: SapoService,
    private readonly hmacVerifier: HmacVerifierService,
    private readonly sessions: SessionService,
    private readonly webhooks: WebhookService,
    private readonly rateLimit: IngressRateLimitService,
  ) {}

  private async assertAuthRate(req: Request, bucket: string): Promise<void> {
    await this.rateLimit.assertAllowed(
      bucket,
      clientFingerprint(req),
      this.env.AUTH_RATE_LIMIT_WINDOW_SECONDS,
      this.env.AUTH_RATE_LIMIT_MAX,
    );
  }

  private async runCallback(
    req: Request,
    res: Response,
    code: string,
    state: string | undefined,
    defaultFlow: 'install' | 'login',
  ): Promise<AuthFlowResponse | undefined> {
    const peeked = await this.sapo.peekStateFlow?.(state);
    const flow = peeked === 'install' || peeked === 'login' ? peeked : defaultFlow;
    const response =
      flow === 'install'
        ? await this.sapo.processInstallCallback(code, state)
        : await this.sapo.processLoginCallback(code, state);
    return this.finishAuthFlow(req, res, response, flow);
  }

  private async finishAuthFlow(
    req: Request,
    res: Response,
    response: AuthFlowResponse,
    flow: 'install' | 'login',
  ): Promise<AuthFlowResponse | undefined> {
    const shouldRedirect =
      req.method === 'POST' ? wantsBrowserRedirect(req) : !wantsJsonResponse(req);
    if (!shouldRedirect) return response;
    if ('url' in response) {
      res.redirect(302, response.url);
      return undefined;
    }
    const adminUrl = flow === 'install' ? buildSapoAdminAppUrl(response.storeDomain) : null;
    if (adminUrl) {
      res.redirect(302, adminUrl);
      return undefined;
    }
    const lifecycleGeneration = await this.sapo.getLifecycleGeneration(response.storeDomain);
    this.sessions.setSessionCookie(res, this.sessions.createSessionToken(response.storeDomain, lifecycleGeneration));
    const target = new URL(response.redirectTo || '/dashboard', this.env.FRONTEND_URL);
    target.searchParams.set('storeDomain', response.storeDomain);
    target.searchParams.set('handoff_code', response.handoffCode);
    res.redirect(302, target.toString());
    return undefined;
  }

  @Get('/oauth/install/login')
  async startLogin(
    @Req() req: Request,
    @Query('storeDomain') storeDomain?: string,
    @Query('redirect') redirectTo?: string,
    @Res({ passthrough: true }) res?: Response,
  ) {
    await this.assertAuthRate(req, 'oauth-login');
    const normalizedStore = normalizeStoreDomainCandidate(firstQuery(storeDomain)) || undefined;
    const result = await this.sapo.startLogin({ storeDomain: normalizedStore, redirectTo: firstQuery(redirectTo) });
    if (res && typeof res.redirect === 'function' && req.method !== 'POST' && !wantsJsonResponse(req)) {
      res.redirect(302, result.url);
      return undefined;
    }
    return wantsBrowserRedirect(req) ? result : result.url;
  }

  @Get('/oauth/install/login/entry')
  async loginEntry(
    @Req() req: Request,
    @Query('storeDomain') storeDomain?: string,
    @Query('redirect') redirectTo?: string,
  ) {
    await this.assertAuthRate(req, 'oauth-login');
    const normalizedStore = normalizeStoreDomainCandidate(firstQuery(storeDomain)) || undefined;
    const result = await this.sapo.startLogin({ storeDomain: normalizedStore, redirectTo: firstQuery(redirectTo) });
    return { url: result.url, reason: result.reason };
  }

  @Get('/oauth/install/login/verify-hmac')
  async verifyHmac(@Req() req: Request) {
    await this.assertAuthRate(req, 'hmac-verify');
    const queryIndex = req.originalUrl.indexOf('?');
    const rawQuery = queryIndex >= 0 ? req.originalUrl.slice(queryIndex + 1) : '';
    const launchParams = new URLSearchParams(rawQuery);
    if (!launchParams.has('hmac')) {
      const normalizedStore = normalizeStoreDomainCandidate(firstQuery(req.query.storeDomain)) || undefined;
      return this.sapo.startLogin({ storeDomain: normalizedStore, redirectTo: firstQuery(req.query.redirect) });
    }

    const params = this.hmacVerifier.verifyLaunchQuery(rawQuery);
    const storeDomain = normalizeStoreDomainCandidate(params.get('store')) || undefined;
    if (!storeDomain) throw new BadRequestException('Missing store in launch parameters');
    return this.sapo.resolveSession(storeDomain, '/dashboard');
  }

  @Get('/oauth/install/login/callback')
  async loginCallbackGet(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Query('code') code?: string,
    @Query('state') state?: string,
  ) {
    await this.assertAuthRate(req, 'oauth-callback');
    return this.runCallback(req, res, firstQuery(code) || '', firstQuery(state), 'login');
  }

  @Post('/oauth/install/login/callback')
  async loginCallbackPost(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body('code') code?: string,
    @Body('state') state?: string,
  ) {
    await this.assertAuthRate(req, 'oauth-callback');
    return this.runCallback(req, res, firstQuery(code) || '', firstQuery(state), 'login');
  }

  @Get('/oauth/install/start')
  async installStart(
    @Req() req: Request,
    @Query('storeDomain') storeDomain?: string,
    @Res({ passthrough: true }) res?: Response,
  ) {
    await this.assertAuthRate(req, 'oauth-install-start');
    const target = normalizeStoreDomainCandidate(firstQuery(storeDomain));
    if (!target) throw new BadRequestException('storeDomain is required');
    const url = await this.sapo.buildInstallUrl({ storeDomain: target });
    if (res && typeof res.redirect === 'function' && req.method !== 'POST' && !wantsJsonResponse(req)) {
      res.redirect(302, url);
      return undefined;
    }
    return url;
  }

  @Get('/oauth/install/callback')
  async installCallbackGet(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Query('code') code?: string,
    @Query('state') state?: string,
    @Query('store') store?: string,
  ) {
    await this.assertAuthRate(req, 'oauth-install');
    const authCode = firstQuery(code);
    if (!authCode) {
      const rawUrl = String(req.originalUrl || req.url || '');
      const queryIndex = rawUrl.indexOf('?');
      const rawQuery = queryIndex >= 0 ? rawUrl.slice(queryIndex + 1) : '';
      const launchParams = new URLSearchParams(rawQuery);
      if (launchParams.has('hmac') && launchParams.has('timestamp')) {
        const frontendBase = (this.env.FRONTEND_URL || '').replace(/\/+$/, '');
        return res.redirect(302, `${frontendBase}/install/login?${rawQuery}`);
      }
      const storeDomain = normalizeStoreDomainCandidate(
        firstQuery(store) || firstQuery(req.query?.storeDomain) || firstQuery(req.query?.shop),
      );
      if (storeDomain) {
        const installUrl = await this.sapo.buildInstallUrl({ storeDomain });
        return res.redirect(302, installUrl);
      }
      return res.redirect(302, this.env.FRONTEND_URL || '/');
    }
    return this.runCallback(req, res, authCode, firstQuery(state), 'install');
  }

  @Post('/oauth/install/callback')
  async installCallbackPost(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body('code') code?: string,
    @Body('state') state?: string,
  ) {
    await this.assertAuthRate(req, 'oauth-install');
    return this.runCallback(req, res, firstQuery(code) || '', firstQuery(state), 'install');
  }

  @Get('/oauth/install/webhooks')
  async webhookChallenge(@Res() res: Response) {
    res.status(200).send('ok');
  }

  @Post('/oauth/install/webhooks')
  async webhookPost(@Req() req: RawRequest, @Body() body: unknown, @Query() query: Record<string, unknown>, @Headers() headers: Record<string, unknown>) {
    return this.webhooks.handle({ headers, query, body, rawBody: req.rawBody });
  }

  @Post('/auth/session/exchange')
  async sessionExchange(@Req() req: Request, @Body('handoffCode') handoffCode: string, @Res() res: Response) {
    await this.rateLimit.assertAllowed(
      'session-exchange',
      clientFingerprint(req),
      this.env.AUTH_RATE_LIMIT_WINDOW_SECONDS,
      this.env.SESSION_EXCHANGE_RATE_LIMIT_MAX,
    );
    if (!isTrustedUnsafeOrigin(req, {
      frontendUrl: this.env.FRONTEND_URL,
      apiBaseUrl: this.env.API_BASE_URL,
      allowedOrigins: this.env.CORS_ALLOWED_ORIGINS,
    })) {
      throw new UnauthorizedException('Untrusted request origin');
    }
    const handoff = await this.sessions.consumeHandoff(handoffCode);
    const lifecycleGeneration = await this.sapo.getLifecycleGeneration(handoff.storeDomain);
    const sessionToken = this.sessions.createSessionToken(handoff.storeDomain, lifecycleGeneration);
    this.sessions.setSessionCookie(res, sessionToken);
    res.json({
      ok: true,
      storeDomain: handoff.storeDomain,
      redirectTo: handoff.redirectTo,
      sessionToken,
    });
  }

  @Post('/auth/logout')
  async logout(@Req() req: Request, @Res() res: Response) {
    await this.assertAuthRate(req, 'auth-logout');
    if (!isTrustedUnsafeOrigin(req, {
      frontendUrl: this.env.FRONTEND_URL,
      apiBaseUrl: this.env.API_BASE_URL,
      allowedOrigins: this.env.CORS_ALLOWED_ORIGINS,
    })) {
      throw new UnauthorizedException('Untrusted request origin');
    }
    const sessionToken = this.sessions.getSessionTokenFromRequest(req);
    if (!sessionToken) throw new UnauthorizedException('Missing auth session');
    const payload = this.sessions.verifySessionToken(sessionToken);
    await this.sessions.revokeSessionToken(sessionToken, payload);
    this.sessions.clearSessionCookie(res);
    res.json({ ok: true });
  }

  @Get('/app/session')
  @UseGuards(ShopAuthGuard)
  async sessionProbe(@Req() req: Request & { storeDomain?: string }) {
    return { data: await this.sapo.getSessionProbe(req.storeDomain || '') };
  }
}
