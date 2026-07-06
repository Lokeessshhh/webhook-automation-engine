import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

@Schema()
export class ActionState {
  @Prop({ required: true })
  actionIndex: number;

  @Prop({ required: true, enum: ['success', 'failed', 'pending', 'running'] })
  status: string;

  @Prop({ required: false })
  error?: string;

  @Prop({ type: Object, required: false })
  result?: any;
}

@Schema({ timestamps: true })
export class JobRun extends Document {
  @Prop({ type: Types.ObjectId, ref: 'Tenant', required: true })
  tenantId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'WebhookEvent', required: true })
  eventId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'Rule', required: true })
  ruleId: Types.ObjectId;

  @Prop({ required: true, enum: ['running', 'success', 'failed'], default: 'running' })
  status: string;

  @Prop({ type: [SchemaFactory.createForClass(ActionState)], default: [] })
  actionStates: ActionState[];

  @Prop({ required: false })
  error?: string;
}

export const JobRunSchema = SchemaFactory.createForClass(JobRun);
JobRunSchema.index({ tenantId: 1 });
JobRunSchema.index({ eventId: 1, ruleId: 1 });
