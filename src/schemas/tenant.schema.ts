import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';

@Schema({ timestamps: true })
export class Tenant extends Document {
  @Prop({ required: true })
  name: string;

  @Prop({ required: true, default: 'shopify-secret-key-123' })
  shopifySecret: string;

  @Prop({ required: true, default: 'custom-secret-key-123' })
  customSecret: string;
}

export const TenantSchema = SchemaFactory.createForClass(Tenant);
