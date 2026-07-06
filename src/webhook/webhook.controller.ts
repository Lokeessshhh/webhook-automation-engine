import {
  Controller,
  Post,
  Req,
  Res,
  Param,
  NotFoundException,
  UnauthorizedException,
  BadRequestException,
  Inject,
  HttpStatus,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import Redis from 'ioredis';
import * as crypto from 'crypto';
import { Request } from 'express';
import type { Response } from 'express';
import { Tenant } from '../schemas/tenant.schema';
import { WebhookEvent } from '../schemas/webhook-event.schema';

@Controller('api/webhooks')
export class WebhookController {
  constructor(
    @InjectModel(Tenant.name) private readonly tenantModel: Model<Tenant>,
    @InjectModel(WebhookEvent.name) private readonly webhookEventModel: Model<WebhookEvent>,
    @Inject('REDIS_CLIENT') private readonly redis: Redis,
    @InjectQueue('webhook-processing') private readonly webhookQueue: Queue,
  ) {}

  @Post(':tenantId/:source')
  async handleWebhook(
    @Param('tenantId') tenantId: string,
    @Param('source') source: string,
    @Req() req: Request & { rawBody?: Buffer },
    @Res() res: Response,
  ) {
    console.log(`>>> [WebhookController] Received webhook for tenant ${tenantId}, source: ${source}`);

    // 1. Resolve and Validate Tenant
    const tenant = await this.tenantModel.findById(tenantId);
    if (!tenant) {
      throw new NotFoundException('Tenant not found');
    }

    // 2. Signature Verification
    const rawBody = req.rawBody || Buffer.from(JSON.stringify(req.body));
    this.verifySignature(source, req, rawBody, tenant);

    // 3. Extract event details
    const { externalEventId, eventType } = this.extractEventMetadata(source, req);

    console.log(`>>> [WebhookController] Processing event: extId=${externalEventId}, type=${eventType}`);

    // 4. Redis Fast Deduplication (SET NX)
    const redisLockKey = `webhook:dup:${tenantId}:${externalEventId}`;
    // Lock expires in 24 hours (86400 seconds)
    const acquired = await this.redis.set(redisLockKey, '1', 'EX', 86400, 'NX');

    if (!acquired) {
      console.warn(`>>> [Deduplication] [Redis] Duplicate event rejected: ${externalEventId}`);
      return res.status(HttpStatus.OK).json({
        status: 'deduplicated',
        level: 'redis',
        externalEventId,
      });
    }

    // 5. MongoDB Durable Deduplication (Unique Constraint fallback)
    let eventDocument: WebhookEvent;
    try {
      eventDocument = new this.webhookEventModel({
        tenantId: tenant._id,
        externalEventId,
        source,
        eventType,
        payload: req.body,
        status: 'received',
      });
      await eventDocument.save();
    } catch (err: any) {
      // MongoDB duplicate key error code is 11000
      if (err.code === 11000) {
        console.warn(`>>> [Deduplication] [MongoDB] Collision detected for event: ${externalEventId}`);
        return res.status(HttpStatus.OK).json({
          status: 'deduplicated',
          level: 'mongodb',
          externalEventId,
        });
      }
      // If some other database error occurred, delete the Redis lock and bubble it up
      await this.redis.del(redisLockKey);
      console.error('>>> [Database Error] Failed to write webhook event:', err);
      throw err;
    }

    // 6. Enqueue to BullMQ
    const jobId = `webhook-${tenantId}-${externalEventId}`;
    try {
      await this.webhookQueue.add(
        'process-webhook',
        {
          eventId: eventDocument._id.toString(),
          tenantId: tenant._id.toString(),
        },
        {
          jobId, // Native BullMQ job deduplication
        },
      );
      
      // Update status to queued
      eventDocument.status = 'queued';
      await eventDocument.save();

      console.log(`>>> [WebhookController] Enqueued job: ${jobId}`);

      return res.status(HttpStatus.OK).json({
        status: 'queued',
        eventId: eventDocument._id,
        externalEventId,
      });
    } catch (err) {
      console.error('>>> [Queue Error] Failed to enqueue job in BullMQ:', err);
      // Fallback: update status to failed in DB
      eventDocument.status = 'failed';
      await eventDocument.save();
      throw err;
    }
  }

  private verifySignature(source: string, req: Request, rawBody: Buffer, tenant: Tenant) {
    if (source === 'shopify') {
      const hmacHeader = req.headers['x-shopify-hmac-sha256'] as string;
      if (!hmacHeader) {
        throw new UnauthorizedException('Missing Shopify signature header');
      }
      const calculatedHmac = crypto
        .createHmac('sha256', tenant.shopifySecret)
        .update(rawBody)
        .digest('base64');

      if (!crypto.timingSafeEqual(Buffer.from(calculatedHmac), Buffer.from(hmacHeader))) {
        throw new UnauthorizedException('Invalid Shopify signature');
      }
    } else if (source === 'custom') {
      const signatureHeader = req.headers['x-debales-signature'] as string;
      if (!signatureHeader) {
        // If they want signature-free testing they can omit it, but let's require it if customSecret is set
        if (tenant.customSecret === 'none') return;
        throw new UnauthorizedException('Missing Custom signature header (x-debales-signature)');
      }
      const calculatedHmac = crypto
        .createHmac('sha256', tenant.customSecret)
        .update(rawBody)
        .digest('hex');

      if (calculatedHmac !== signatureHeader) {
        throw new UnauthorizedException('Invalid custom signature');
      }
    } else if (source === 'stripe') {
      // Stub Stripe validation: Stripe signature check requires stripe SDK or manual parsing.
      // Let's verify a mock header for Stripe for simplicity
      const stripeSig = req.headers['stripe-signature'] as string;
      if (!stripeSig) {
        throw new UnauthorizedException('Missing stripe-signature header');
      }
    }
  }

  private extractEventMetadata(source: string, req: Request): { externalEventId: string; eventType: string } {
    let externalEventId = '';
    let eventType = '';

    if (source === 'shopify') {
      externalEventId = req.headers['x-shopify-webhook-id'] as string;
      eventType = req.headers['x-shopify-topic'] as string; // e.g. "orders/create"
      if (!externalEventId) {
        throw new BadRequestException('Missing X-Shopify-Webhook-Id header');
      }
      if (!eventType) {
        throw new BadRequestException('Missing X-Shopify-Topic header');
      }
    } else if (source === 'stripe') {
      externalEventId = req.body.id;
      eventType = req.body.type; // e.g. "payment_intent.succeeded"
      if (!externalEventId || !eventType) {
        throw new BadRequestException('Invalid Stripe payload: missing id or type');
      }
    } else {
      // Custom or general webhooks
      externalEventId = (req.headers['x-idempotency-key'] as string) || req.body.id || req.body.eventId;
      eventType = (req.headers['x-event-type'] as string) || req.body.eventType || req.body.event;

      if (!externalEventId) {
        // Fallback: generate a sha256 hash of the payload
        const payloadStr = JSON.stringify(req.body);
        externalEventId = crypto.createHash('sha256').update(payloadStr).digest('hex');
      }
      if (!eventType) {
        eventType = 'custom.event';
      }
    }

    return { externalEventId, eventType };
  }
}
