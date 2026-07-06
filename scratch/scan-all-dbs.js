const mongoose = require('mongoose');

const ports = [58709, 62200, 62202, 62203];
const targetId = 'wh_shp_oopyg7iaylk';

async function run() {
  for (const port of ports) {
    const baseUri = `mongodb://127.0.0.1:${port}`;
    try {
      console.log(`\nConnecting to port ${port}...`);
      const tempConn = await mongoose.createConnection(baseUri, { serverSelectionTimeoutMS: 500 }).asPromise();
      
      // List all databases
      const adminDb = tempConn.db.admin();
      const dbList = await adminDb.listDatabases();
      await tempConn.close();

      console.log(`Databases on port ${port}:`, dbList.databases.map(d => d.name));

      for (const db of dbList.databases) {
        if (db.name === 'admin' || db.name === 'local' || db.name === 'config') continue;

        const dbUri = `mongodb://127.0.0.1:${port}/${db.name}`;
        const conn = await mongoose.createConnection(dbUri).asPromise();
        const collections = await conn.db.listCollections().toArray();

        for (const col of collections) {
          const schema = new mongoose.Schema({}, { strict: false });
          const Model = conn.model(col.name, schema, col.name);
          const found = await Model.find({ externalEventId: targetId }).exec();

          if (found.length > 0) {
            console.log(`FOUND in Port ${port} -> DB "${db.name}" -> Collection "${col.name}":`, found);
            const delResult = await Model.deleteMany({ externalEventId: targetId });
            console.log('Deleted documents:', delResult);

            // Also delete associated JobRuns in jobruns collection
            const JobRunModel = conn.model('jobruns', schema, 'jobruns');
            const eventIds = found.map(f => f._id);
            const delRuns = await JobRunModel.deleteMany({ eventId: { $in: eventIds } });
            console.log('Deleted matching job runs:', delRuns);
          }
        }
        await conn.close();
      }
    } catch (err) {
      console.log(`Port ${port} failed: ${err.message}`);
    }
  }
  process.exit(0);
}

run();
