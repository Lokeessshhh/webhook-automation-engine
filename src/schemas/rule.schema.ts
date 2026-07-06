import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types, Schema as MongooseSchema } from 'mongoose';

@Schema()
export class Condition {
  @Prop({ required: true })
  field: string; // E.g., "total_price" or "customer.email"

  @Prop({ required: true, enum: ['equals', 'greater_than', 'less_than', 'contains'] })
  operator: string;

  @Prop({ type: MongooseSchema.Types.Mixed, required: true })
  value: any;
}

@Schema()
export class Action {
  @Prop({ required: true, enum: ['webhook', 'slack'] })
  type: string;

  @Prop({ type: MongooseSchema.Types.Mixed, required: true })
  config: Record<string, any>; // E.g. { url: "https://example.com" } or { channel: "#sales", template: "..." }
}

@Schema({ timestamps: true })
export class Rule extends Document {
  @Prop({ type: Types.ObjectId, ref: 'Tenant', required: true })
  tenantId: Types.ObjectId;

  @Prop({ required: true })
  name: string;

  @Prop({ required: true })
  source: string; // E.g., "shopify" or "custom"

  @Prop({ required: true })
  eventType: string; // E.g., "order.created"

  @Prop({ type: [SchemaFactory.createForClass(Condition)], default: [] })
  conditions: Condition[];

  @Prop({ type: [SchemaFactory.createForClass(Action)], default: [] })
  actions: Action[];

  @Prop({ required: true, default: true })
  isActive: boolean;
}

export const RuleSchema = SchemaFactory.createForClass(Rule);
RuleSchema.index({ tenantId: 1, source: 1, eventType: 1 });
