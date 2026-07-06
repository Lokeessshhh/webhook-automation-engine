import {
  Controller,
  Get,
  Post,
  Delete,
  Param,
  Body,
  UseGuards,
  Req,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { TenantGuard } from '../tenant/tenant.guard';
import { Rule } from '../schemas/rule.schema';
import { WebhookEvent } from '../schemas/webhook-event.schema';
import { JobRun } from '../schemas/job-run.schema';
import { TenantService } from '../tenant/tenant.service';

@Controller('api/admin')
export class AdminController {
  constructor(
    private readonly tenantService: TenantService,
    @InjectModel(Rule.name) private readonly ruleModel: Model<Rule>,
    @InjectModel(WebhookEvent.name) private readonly webhookEventModel: Model<WebhookEvent>,
    @InjectModel(JobRun.name) private readonly jobRunModel: Model<JobRun>,
    @InjectQueue('webhook-processing') private readonly webhookQueue: Queue,
  ) {}

  @Get('tenants')
  async getTenants() {
    return this.tenantService.findAll();
  }

  @Post('tenants')
  async createTenant(@Body() body: { name: string; shopifySecret?: string; customSecret?: string }) {
    return this.tenantService.create(body.name, body.shopifySecret, body.customSecret);
  }

  @Get('rules')
  @UseGuards(TenantGuard)
  async getRules(@Req() req: any) {
    const tenantId = req.tenant._id;
    return this.ruleModel.find({ tenantId }).exec();
  }

  @Post('rules')
  @UseGuards(TenantGuard)
  async createRule(@Req() req: any, @Body() body: any) {
    const tenantId = req.tenant._id;
    const rule = new this.ruleModel({
      ...body,
      tenantId,
    });
    return rule.save();
  }

  @Delete('rules/:id')
  @UseGuards(TenantGuard)
  async deleteRule(@Req() req: any, @Param('id') id: string) {
    const tenantId = req.tenant._id;
    return this.ruleModel.findOneAndDelete({ _id: id, tenantId }).exec();
  }

  @Get('events')
  @UseGuards(TenantGuard)
  async getEvents(@Req() req: any) {
    const tenantId = req.tenant._id;
    return this.webhookEventModel.find({ tenantId }).sort({ createdAt: -1 }).limit(100).exec();
  }

  @Get('logs')
  @UseGuards(TenantGuard)
  async getLogs(@Req() req: any) {
    const tenantId = req.tenant._id;
    return this.jobRunModel
      .find({ tenantId })
      .populate({ path: 'ruleId', model: Rule.name })
      .populate({ path: 'eventId', model: WebhookEvent.name })
      .sort({ createdAt: -1 })
      .limit(100)
      .exec();
  }

  @Post('logs/:logId/replay')
  @UseGuards(TenantGuard)
  async replayJob(@Req() req: any, @Param('logId') logId: string) {
    const tenantId = req.tenant._id;

    // 1. Find the job run
    const jobRun = await this.jobRunModel.findOne({ _id: logId, tenantId }).exec();
    if (!jobRun) {
      throw new NotFoundException('Job run not found');
    }

    // 2. Find the associated event
    const event = await this.webhookEventModel.findOne({ _id: jobRun.eventId, tenantId }).exec();
    if (!event) {
      throw new NotFoundException('Associated webhook event not found');
    }

    console.log(`>>> [Replay] Triggered replay for job run: ${logId}`);

    // 3. Reset failed or running action states to pending
    jobRun.status = 'running';
    jobRun.error = undefined;

    // Use toObject() and modify to avoid Mongoose type assignment issues
    const actionStatesObj = jobRun.actionStates.map(action => {
      const actionObj = (action as any).toObject ? (action as any).toObject() : action;
      if (actionObj.status === 'failed' || actionObj.status === 'running') {
        return {
          ...actionObj,
          status: 'pending',
          error: undefined,
          result: undefined,
        };
      }
      return actionObj;
    });

    jobRun.actionStates = actionStatesObj;
    await jobRun.save();

    // 4. Enqueue to BullMQ
    // Add timestamp to replayJobId to avoid BullMQ duplicates blocker
    const replayJobId = `webhook-replay-${tenantId}-${event.externalEventId}-${Date.now()}`;
    await this.webhookQueue.add(
      'process-webhook',
      {
        eventId: event._id.toString(),
        tenantId: tenantId.toString(),
      },
      {
        jobId: replayJobId,
      },
    );

    console.log(`>>> [Replay] Enqueued replay job: ${replayJobId}`);

    return { success: true, replayJobId, jobRun };
  }
}
