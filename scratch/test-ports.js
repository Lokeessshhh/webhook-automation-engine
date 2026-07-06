const mongoose = require('mongoose');

const ports = [42050, 49669, 58709, 62200, 62202, 62203];

async function run() {
  for (const port of ports) {
    const uri = `mongodb://127.0.0.1:${port}/debales`;
    try {
      console.log(`Trying port ${port}...`);
      const conn = await mongoose.createConnection(uri, { serverSelectionTimeoutMS: 800 }).asPromise();
      console.log(`SUCCESS: Connected on port ${port}`);
      const collections = await conn.db.listCollections().toArray();
      console.log(`Collections on port ${port}:`, collections.map(c => c.name));
      await conn.close();
    } catch (err) {
      console.log(`FAILED port ${port}: ${err.message}`);
    }
  }
  process.exit(0);
}

run();
