import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Tenant } from '../schemas/tenant.schema';

@Injectable()
export class TenantService {
  constructor(
    @InjectModel(Tenant.name) private readonly tenantModel: Model<Tenant>,
  ) {}

  async create(name: string, shopifySecret?: string, customSecret?: string): Promise<Tenant> {
    const data: Partial<Tenant> = { name };
    if (shopifySecret) data.shopifySecret = shopifySecret;
    if (customSecret) data.customSecret = customSecret;
    
    const tenant = new this.tenantModel(data);
    return tenant.save();
  }

  async findById(id: string): Promise<Tenant | null> {
    if (!Types.ObjectId.isValid(id)) return null;
    return this.tenantModel.findById(id).exec();
  }

  async findAll(): Promise<Tenant[]> {
    return this.tenantModel.find().exec();
  }

  // Pre-populate defaults for the demo
  async onModuleInit() {
    const count = await this.tenantModel.countDocuments();
    if (count === 0) {
      console.log('>>> [TenantService] Pre-populating default tenants...');
      await this.create(
        'Acme Corp (Tenant A)',
        'shopify-secret-acme',
        'custom-secret-acme',
      );
      await this.create(
        'Globex Corp (Tenant B)',
        'shopify-secret-globex',
        'custom-secret-globex',
      );
      const tenants = await this.findAll();
      console.log('>>> [TenantService] Pre-populated default tenants:');
      tenants.forEach(t => console.log(`  - ${t.name}: ID = ${t._id}`));
    }
  }
}
