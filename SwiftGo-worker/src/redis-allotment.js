import pool from './data-source.js';
import redisClient from './config/redis.js';

async function migrateToRedis() {
  const client = await pool.connect();
  
  try {
    const { rows } = await client.query('SELECT * FROM branch_bill_inv_docs');
    
    for (const row of rows) {
      const docType = row.doc_type.toLowerCase();
      const gstSuffix = row.gst ? 'gst' : 'non-gst';
      const key = `branch_bill_inv_docs:${docType}:${row.branch_id}:${gstSuffix}`;

      // ✅ Already exist karta hai to skip karo
      const exists = await redisClient.exists(key);
      if (exists) {
        console.log(`⏭️  Skipped (already exists): ${key}`);
        continue;
      }

      await redisClient.hset(key, {
        prefix: row.prefix,
        current_start: row.start_no.toString(),
        current_end: row.end_no.toString(),
        current: (row.start_no - 1).toString(), // ✅ 0 nahi, start_no - 1
        next_start: '',
        next_end: '',
        threshold_percent: '90',
        is_refilling: 'false'
      });

      console.log(`✅ Migrated: ${key}`);
    }
    
    console.log(`✅ Migration complete`);
  } catch (error) {
    console.error('❌ Migration error:', error.message);
    throw error;
  } finally {
    client.release();
    await pool.end();
    await redisClient.quit();
  }
}

migrateToRedis();

// import pool from './data-source.js';
// import redisClient from './config/redis.js';

// async function migrateToRedis() {
//   const client = await pool.connect();
  
//   try {
//     const { rows } = await client.query('SELECT * FROM branch_bill_inv_docs');
    
//     for (const row of rows) {
//       const docType = row.doc_type.toLowerCase();
//       const gstSuffix = row.gst ? 'gst' : 'non-gst';
//       const key = `branch_bill_inv_docs:${docType}:${row.branch_id}:${gstSuffix}`;
      
//       await redisClient.hset(key, {
//         prefix: row.prefix,
//         current_start: row.start_no.toString(),
//         current_end: row.end_no.toString(),
//         current: '0',
//         next_start: '',
//         next_end: '',
//         threshold_percent: '90',
//         is_refilling: 'false'
//       });
//     }
    
//     console.log(`✅ Migrated ${rows.length} records to Redis`);
//   } catch (error) {
//     console.error('❌ Migration error:', error.message);
//     throw error;
//   } finally {
//     client.release();
//     await pool.end();
//     await redisClient.quit();
//   }
// }

// migrateToRedis();