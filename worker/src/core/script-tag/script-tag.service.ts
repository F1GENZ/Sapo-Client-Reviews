import { Inject, Injectable, Logger } from '@nestjs/common';
import { APP_ENV } from '../config/app-config.module';
import type { AppEnv } from '../config/env.schema';
import { SapoApiService } from '../sapo/sapo-api.service';

export interface ScriptTagStatus {
  installed: boolean;
  src: string;
}

@Injectable()
export class ScriptTagService {
  private readonly logger = new Logger(ScriptTagService.name);

  constructor(
    @Inject(APP_ENV) private readonly env: AppEnv,
    private readonly sapoApi: SapoApiService,
  ) {}

  private loaderBase(): string {
    return `${this.env.API_BASE_URL.replace(/\/+$/, '')}/storefront/f1genz-storefront.js`;
  }

  private desiredSrc(storeDomain: string): string {
    return `${this.loaderBase()}?storeDomain=${encodeURIComponent(storeDomain)}`;
  }

  private async ownTags(storeDomain: string, accessToken: string) {
    const base = this.loaderBase();
    const tags = await this.sapoApi.listScriptTags(storeDomain, accessToken);
    return tags.filter((tag) => tag.src === base || tag.src.startsWith(`${base}?`));
  }

  async status(storeDomain: string, accessToken: string): Promise<ScriptTagStatus> {
    const own = await this.ownTags(storeDomain, accessToken);
    const desired = this.desiredSrc(storeDomain);
    return { installed: own.some((tag) => tag.src === desired), src: desired };
  }

  async ensure(storeDomain: string, accessToken: string): Promise<ScriptTagStatus> {
    const desired = this.desiredSrc(storeDomain);
    const own = await this.ownTags(storeDomain, accessToken);
    const current = own.find((tag) => tag.src === desired);
    const extras = own.filter((tag) => tag !== current);
    if (current) {
      for (const extra of extras) await this.sapoApi.deleteScriptTag(storeDomain, accessToken, extra.id);
      return { installed: true, src: desired };
    }
    const [stale, ...rest] = extras;
    if (stale) {
      await this.sapoApi.updateScriptTag(storeDomain, accessToken, stale.id, desired);
      for (const extra of rest) await this.sapoApi.deleteScriptTag(storeDomain, accessToken, extra.id);
    } else {
      await this.sapoApi.createScriptTag(storeDomain, accessToken, desired);
    }
    this.logger.log(`[script-tag] loader ensured store=${storeDomain}`);
    return { installed: true, src: desired };
  }

  async remove(storeDomain: string, accessToken: string): Promise<ScriptTagStatus> {
    const own = await this.ownTags(storeDomain, accessToken);
    for (const tag of own) await this.sapoApi.deleteScriptTag(storeDomain, accessToken, tag.id);
    return { installed: false, src: this.desiredSrc(storeDomain) };
  }
}
