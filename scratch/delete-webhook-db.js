const mongoose = require('mongoose');
const Redis = require('ioredis');

const ports = [42050, 49669, 58709, 62200, 62202, 62203];
const targetId = 'wh_shp_oopyg7iaylk';

async function tryConnect(port) {
  const uri = `mongodb://127.0.0.1:${port}/debales`;
  try {
    const conn = await mongoose.createConnection(uri, { serverSelectionTimeoutMS: 500 }).asPromise();
    console.log(`Connected to MongoDB on port ${port}`);
    return conn;
  } catch (err) {
    return null;
  }
}

async function run() {
  console.log(`>>> [CleanUp] Listing collections and search/delete for ID: ${targetId}`);

  let connected = false;
  for (const port of ports) {
    const conn = await tryConnect(port);
    if (conn) {
      connected = true;
      try {
        // List collections
        const admin = conn.db.admin();
        const dbInfo = await conn.db.listCollections().toArray();
        console.log(`Collections on port ${port}:`, dbInfo.map(c => c.name));

        const EventSchema = new mongoose.Schema({}, { strict: false });
        
        // Let's search in all collections that might represent webhooks
        for (const col of dbInfo) {
          const Model = conn.model(col.name, EventSchema, col.name);
          
          // Find document
          const found = await Model.find({ externalEventId: targetId }).exec();
          if (found.length > 0) {
            console.log(`Found ${found.length} documents in collection "${col.name}":`, found);
            const delResult = await Model.deleteMany({ externalEventId: targetId });
            console.log(`Deleted documents in "${col.name}":`, delResult);
          }
          
          // Also look for eventId if they are referenced
          const foundRuns = await Model.find({ eventId: { $exists: true } }).exec();
          // Filter runs that might have the matching eventId
          // (We will match by event ID string later if we find the event)
        }
        
      } catch (err) {
        console.error('MongoDB operation error:', err);
      } finally {
        await conn.close();
      }
    }
  }

  if (!connected) {
    console.warn('>>> [Warning] Could not find MongoDB port.');
  }

  console.log('>>> [CleanUp] Done.');
  process.exit(0);
}

run();
