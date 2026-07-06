import { Processor, WorkerHost } from '@nestjs/bullmq';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Job } from 'bullmq';
import axios from 'axios';
import { WebhookEvent } from '../schemas/webhook-event.schema';
import { Rule } from '../schemas/rule.schema';
import { JobRun, ActionState } from '../schemas/job-run.schema';

@Processor('webhook-processing')
export class WebhookProcessor extends WorkerHost {
  constructor(
    @InjectModel(WebhookEvent.name) private readonly webhookEventModel: Model<WebhookEvent>,
    @InjectModel(Rule.name) private readonly ruleModel: Model<Rule>,
    @InjectModel(JobRun.name) private readonly jobRunModel: Model<JobRun>,
  ) {
    super();
  }

  async process(job: Job<{ eventId: string; tenantId: string }>): Promise<any> {
    const { eventId, tenantId } = job.data;
    console.log(`>>> [Worker] Starting job ${job.id} for event ${eventId}`);

    // 1. Fetch Event
    const event = await this.webhookEventModel.findById(eventId);
    if (!event) {
      console.error(`>>> [Worker] Event ${eventId} not found!`);
      return;
    }

    event.status = 'processing';
    await event.save();

    // 2. Fetch Active Rules for this Tenant and Event Trigger
    const rules = await this.ruleModel.find({
      tenantId: new Types.ObjectId(tenantId),
      source: event.source,
      eventType: event.eventType,
      isActive: true,
    }).exec();

    console.log(`>>> [Worker] Found ${rules.length} matching rules for event type ${event.eventType}`);

    if (rules.length === 0) {
      event.status = 'processed';
      await event.save();
      return { status: 'no_rules' };
    }

    let overallSuccess = true;
    const ruleRunResults: any[] = [];

    // 3. Process each rule
    for (const rule of rules) {
      // Evaluate conditions
      const matches = this.evaluateRuleConditions(event.payload, rule.conditions);
      if (!matches) {
        console.log(`>>> [Worker] Rule "${rule.name}" conditions do not match.`);
        continue;
      }

      console.log(`>>> [Worker] Rule "${rule.name}" matches! Executing actions...`);

      // Retrieve or create JobRun (Recovery logic)
      let jobRun = await this.jobRunModel.findOne({
        eventId: event._id,
        ruleId: rule._id,
      });

      if (!jobRun) {
        jobRun = new this.jobRunModel({
          tenantId: new Types.ObjectId(tenantId),
          eventId: event._id,
          ruleId: rule._id,
          status: 'running',
          actionStates: rule.actions.map((_, idx) => ({
            actionIndex: idx,
            status: 'pending',
          })),
        });
        await jobRun.save();
      } else if (jobRun.status === 'success') {
        console.log(`>>> [Worker] [Recovery] Rule "${rule.name}" already ran successfully in a prior attempt.`);
        ruleRunResults.push({ ruleId: rule._id, status: 'success', note: 'already_succeeded' });
        continue;
      } else {
        // Job was failed or left running (crashed mid-way), reload it to execute pending actions
        jobRun.status = 'running';
        await jobRun.save();
        console.log(`>>> [Worker] [Recovery] Resuming rule "${rule.name}" from previous state. Action states:`, jobRun.actionStates);
      }

      let ruleSuccess = true;

      // Execute actions sequentially
      for (let i = 0; i < rule.actions.length; i++) {
        const action = rule.actions[i];
        const actionState = jobRun.actionStates.find(a => a.actionIndex === i);

        // State recovery: skip actions that have already succeeded!
        if (actionState && actionState.status === 'success') {
          console.log(`>>> [Worker] [Recovery] Action ${i} (${action.type}) already succeeded. Skipping.`);
          continue;
        }

        console.log(`>>> [Worker] Executing Action ${i}: type=${action.type}`);
        
        try {
          if (actionState) {
            actionState.status = 'running';
            await jobRun.save();
          }

          let actionResult: any = null;

          if (action.type === 'webhook') {
            actionResult = await this.executeWebhookAction(action.config, event.payload);
          } else if (action.type === 'slack') {
            actionResult = await this.executeSlackAction(action.config, event.payload);
          } else {
            throw new Error(`Unsupported action type: ${action.type}`);
          }

          // Save success state
          if (actionState) {
            actionState.status = 'success';
            actionState.result = actionResult;
            actionState.error = undefined;
          }
          await jobRun.save();
        } catch (err: any) {
          ruleSuccess = false;
          overallSuccess = false;
          console.error(`>>> [Worker] Action ${i} (${action.type}) failed:`, err.message);

          if (actionState) {
            actionState.status = 'failed';
            actionState.error = err.message || 'Unknown error';
          }
          await jobRun.save();
          break; // Stop execution of subsequent actions in this rule on failure
        }
      }

      // Update JobRun status
      jobRun.status = ruleSuccess ? 'success' : 'failed';
      if (!ruleSuccess) {
        jobRun.error = `Action execution failed`;
      }
      await jobRun.save();
      ruleRunResults.push({ ruleId: rule._id, status: jobRun.status });
    }

    // 4. Update Event Status
    event.status = overallSuccess ? 'processed' : 'failed';
    await event.save();

    console.log(`>>> [Worker] Finished job ${job.id}. Overall success: ${overallSuccess}`);
    return { overallSuccess, ruleRuns: ruleRunResults };
  }

  private evaluateRuleConditions(payload: any, conditions: any[]): boolean {
    if (!conditions || conditions.length === 0) return true; // No conditions = match-all

    for (const condition of conditions) {
      const { field, operator, value } = condition;
      const actualValue = this.getNestedValue(payload, field);

      console.log(`>>> [RuleEngine] Evaluating condition: ${field} (${actualValue}) ${operator} ${value}`);

      if (actualValue === undefined || actualValue === null) {
        return false;
      }

      let matches = false;
      switch (operator) {
        case 'equals':
          matches = String(actualValue) === String(value);
          break;
        case 'greater_than':
          matches = Number(actualValue) > Number(value);
          break;
        case 'less_than':
          matches = Number(actualValue) < Number(value);
          break;
        case 'contains':
          matches = String(actualValue)
            .toLowerCase()
            .includes(String(value).toLowerCase());
          break;
        default:
          matches = false;
      }

      if (!matches) return false; // Any failed condition fails the entire rule (AND logic)
    }

    return true;
  }

  private getNestedValue(obj: any, path: string): any {
    if (!path) return undefined;
    return path.split('.').reduce((acc, part) => {
      return acc && acc[part] !== undefined ? acc[part] : undefined;
    }, obj);
  }

  private async executeWebhookAction(config: Record<string, any>, payload: any): Promise<any> {
    const url = config.url;
    if (!url) {
      throw new Error('Webhook action requires a URL in its config');
    }

    console.log(`>>> [Action: Webhook] Dispatching payload to: ${url}`);
    const response = await axios.post(url, payload, {
      timeout: 5000,
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'Debales-Webhook-Engine/1.0',
      },
    });

    return {
      statusCode: response.status,
      statusText: response.statusText,
      data: typeof response.data === 'object' ? response.data : { text: String(response.data) },
    };
  }

  private async executeSlackAction(config: Record<string, any>, payload: any): Promise<any> {
    const channel = config.channel || '#general';
    const messageTemplate = config.messageTemplate || 'Webhook received!';

    // Replace templates in format {customer.name} or {total_price}
    let message = messageTemplate;
    const templateVarRegex = /\{([^}]+)\}/g;
    let match;
    while ((match = templateVarRegex.exec(messageTemplate)) !== null) {
      const path = match[1];
      const val = this.getNestedValue(payload, path) || '';
      message = message.replace(`{${path}}`, String(val));
    }

    // Log the simulation clearly
    console.log(`\n======================================================`);
    console.log(`>>> [SLACK SIMULATION STUB]`);
    console.log(`>>> Channel: ${channel}`);
    console.log(`>>> Message: ${message}`);
    console.log(`======================================================\n`);

    // Simulate potential failure for testing if configured
    if (config.simulateFailure === true) {
      throw new Error('Simulated Slack dispatch failure for testing recovery');
    }

    return {
      simulated: true,
      channel,
      message,
      dispatchedAt: new Date().toISOString(),
    };
  }
}
