import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

@Schema({ timestamps: true })
export class WebhookEvent extends Document {
  @Prop({ type: Types.ObjectId, ref: 'Tenant', required: true })
  tenantId: Types.ObjectId;

  @Prop({ required: true })
  externalEventId: string;

  @Prop({ required: true })
  source: string;

  @Prop({ required: true })
  eventType: string;

  @Prop({ type: Object, required: true })
  payload: Record<string, any>;

  @Prop({ required: true, default: 'received', enum: ['received', 'queued', 'processing', 'processed', 'failed'] })
  status: string;
}

export const WebhookEventSchema = SchemaFactory.createForClass(WebhookEvent);

// Enforce compound unique index for idempotency
WebhookEventSchema.index({ tenantId: 1, externalEventId: 1 }, { unique: true });
