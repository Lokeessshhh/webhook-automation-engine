import { MongoMemoryServer } from 'mongodb-memory-server';
import * as fs from 'fs';
import * as path from 'path';

let mongoServerInstance: MongoMemoryServer | null = null;
let mongoUriPromise: Promise<string> | null = null;

export async function getMongoUri(): Promise<string> {
  if (mongoUriPromise) {
    return mongoUriPromise;
  }

  mongoUriPromise = (async () => {
    const dbPath = path.resolve(process.cwd(), '.mongodb-data');
    if (!fs.existsSync(dbPath)) {
      fs.mkdirSync(dbPath, { recursive: true });
    }

    try {
      mongoServerInstance = await MongoMemoryServer.create({
        instance: {
          dbName: 'debales',
          dbPath: dbPath,
          storageEngine: 'wiredTiger',
        },
      });
      const uri = mongoServerInstance.getUri();
      console.log(`\n>>> [MongoDB] Programmatic MongoDB Server started at: ${uri}`);
      return uri;
    } catch (err) {
      console.error('>>> [MongoDB] Failed to start programmatic MongoDB:', err);
      throw err;
    }
  })();

  return mongoUriPromise;
}

export async function stopMongoServer() {
  if (mongoServerInstance) {
    await mongoServerInstance.stop();
    mongoServerInstance = null;
    mongoUriPromise = null;
    console.log('>>> [MongoDB] Programmatic MongoDB Server stopped.');
  }
}
