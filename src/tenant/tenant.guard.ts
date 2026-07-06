import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { TenantService } from './tenant.service';

@Injectable()
export class TenantGuard implements CanActivate {
  constructor(private readonly tenantService: TenantService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const tenantId = request.headers['x-tenant-id'];

    if (!tenantId) {
      throw new UnauthorizedException('Missing X-Tenant-ID header');
    }

    const tenant = await this.tenantService.findById(tenantId);
    if (!tenant) {
      throw new UnauthorizedException('Invalid X-Tenant-ID header');
    }

    // Attach tenant to request object
    request.tenant = tenant;
    return true;
  }
}
