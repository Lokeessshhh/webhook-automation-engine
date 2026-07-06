const mongoose = require('mongoose');
const Redis = require('ioredis');

// Dynamically fetched listening ports
const ports = [49669, 42050, 63804, 62203, 62202, 62200];

async function run() {
  console.log('>>> [Reset] Starting dynamic system reset...');

  // 1. Flush Redis
  try {
    const redis = new Redis({ host: 'localhost', port: 6379 });
    await redis.flushall();
    console.log('>>> [Redis] Flushed all keys, queues, and locks.');
    redis.disconnect();
  } catch (err) {
    console.error('>>> [Redis] Flush error:', err.message);
  }

  // 2. Scan and clear MongoDB
  let connected = false;
  for (const port of ports) {
    const baseUri = `mongodb://127.0.0.1:${port}`;
    try {
      // Connect with short timeout
      const tempConn = await mongoose.createConnection(baseUri, { serverSelectionTimeoutMS: 500 }).asPromise();
      connected = true;
      console.log(`Connected to MongoDB on port ${port}`);

      const adminDb = tempConn.db.admin();
      const dbList = await adminDb.listDatabases();
      await tempConn.close();

      const dbs = dbList.databases.map(d => d.name);
      console.log(`Databases on port ${port}:`, dbs);

      for (const dbName of dbs) {
        if (dbName === 'admin' || dbName === 'local' || dbName === 'config') continue;

        const dbUri = `mongodb://127.0.0.1:${port}/${dbName}`;
        const conn = await mongoose.createConnection(dbUri).asPromise();
        
        const collections = await conn.db.listCollections().toArray();
        const colNames = collections.map(c => c.name);

        const toDelete = ['webhookevents', 'rules', 'jobruns'];
        for (const col of toDelete) {
          if (colNames.includes(col)) {
            const schema = new mongoose.Schema({}, { strict: false });
            const Model = conn.model(col, schema, col);
            const res = await Model.deleteMany({});
            console.log(`>>> [MongoDB] DB "${dbName}" -> Cleared collection "${col}":`, res);
          }
        }
        await conn.close();
      }
    } catch (err) {
      // Quietly ignore failed connections
    }
  }

  console.log('>>> [Reset] System reset complete. Please refresh your dashboard in the browser.');
  process.exit(0);
}

run();
