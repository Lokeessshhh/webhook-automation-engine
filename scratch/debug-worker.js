const mongoose = require('mongoose');

const port = 58709;
const eventId = '6a48a03b8a7357e9cf8b2917';
const tenantId = '6a48918cab40fecb468dd4ae';

async function run() {
  const uri = `mongodb://127.0.0.1:${port}/test`;
  try {
    console.log('>>> [DebugWorker] Connecting to MongoDB...');
    await mongoose.connect(uri);
    console.log('SUCCESS: Connected to MongoDB.');

    const EventSchema = new mongoose.Schema({}, { strict: false });
    const RuleSchema = new mongoose.Schema({}, { strict: false });
    const JobRunSchema = new mongoose.Schema({}, { strict: false });

    const EventModel = mongoose.model('webhookevents', EventSchema);
    const RuleModel = mongoose.model('rules', RuleSchema);
    const JobRunModel = mongoose.model('jobruns', JobRunSchema);

    // 1. Fetch Event
    console.log(`>>> [DebugWorker] Fetching Event: ${eventId}`);
    const event = await EventModel.findById(eventId);
    if (!event) {
      console.log(`FAILED: Event ${eventId} not found!`);
      return;
    }
    console.log('Found event:', event);

    // 2. Fetch Rules
    console.log(`>>> [DebugWorker] Fetching Rules for Tenant: ${tenantId}, Source: ${event.source}, EventType: ${event.eventType}`);
    const rules = await RuleModel.find({
      tenantId: new mongoose.Types.ObjectId(tenantId),
      source: event.source,
      eventType: event.eventType,
      isActive: true,
    }).exec();
    console.log(`Found rules count: ${rules.length}`);
    console.log('Rules details:', JSON.stringify(rules, null, 2));

    for (const rule of rules) {
      console.log(`>>> [DebugWorker] Evaluating conditions for rule: ${rule.name}`);
      const conditions = rule.conditions || [];
      const payload = event.payload;

      for (const cond of conditions) {
        console.log(`Evaluating condition: field=${cond.field}, operator=${cond.operator}, value=${cond.value}`);
        // Let's check value type
        console.log(`Type of cond.value:`, typeof cond.value);
      }
    }

  } catch (err) {
    console.error('>>> [DebugWorker] CRITICAL ERROR:', err);
  } finally {
    await mongoose.disconnect();
    console.log('>>> [DebugWorker] Disconnected.');
  }
}

run();
