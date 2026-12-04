import { Controller, Delete, Get, Post, Req, UnauthorizedException, UseGuards } from '@nestjs/common';
import { ShopAuthGuard } from '../common/guards/shop-auth.guard';
import { SapoService } from '../sapo/sapo.service';
import { ScriptTagService } from './script-tag.service';

type StoreRequest = { storeDomain?: string };

const callerStore = (req: StoreRequest): string => {
  if (!req.storeDomain) throw new UnauthorizedException('Missing store session');
  return req.storeDomain;
};

@Controller('/api/admin/script-tag')
@UseGuards(ShopAuthGuard)
export class ScriptTagController {
  constructor(
    private readonly scriptTags: ScriptTagService,
    private readonly sapo: SapoService,
  ) {}

  @Get()
  async status(@Req() req: StoreRequest) {
    const storeDomain = callerStore(req);
    return { data: await this.scriptTags.status(storeDomain, await this.sapo.resolveAccessToken(storeDomain)) };
  }

  @Post()
  async enable(@Req() req: StoreRequest) {
    const storeDomain = callerStore(req);
    return { data: await this.scriptTags.ensure(storeDomain, await this.sapo.resolveAccessToken(storeDomain)) };
  }

  @Delete()
  async disable(@Req() req: StoreRequest) {
    const storeDomain = callerStore(req);
    return { data: await this.scriptTags.remove(storeDomain, await this.sapo.resolveAccessToken(storeDomain)) };
  }
}
