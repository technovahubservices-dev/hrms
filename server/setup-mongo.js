import { connectDatabase,ensureCollectionsAndIndexes,closeDatabase,COLLECTION_NAMES } from './db.js';
try {
  const connection=await connectDatabase();
  await ensureCollectionsAndIndexes();
  const names=(await connection.db.listCollections({}, {nameOnly:true}).toArray()).map(x=>x.name);
  console.log('MongoDB connected to hrms. Collections ready: '+COLLECTION_NAMES.length+'; indexes ensured.');
  console.log('Collections present: '+names.filter(x=>COLLECTION_NAMES.includes(x)).length+'/'+COLLECTION_NAMES.length);
  await closeDatabase();
} catch(error) {
  console.error('MongoDB setup failed:',error.message);
  await closeDatabase();
  process.exit(1);
}
