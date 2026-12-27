import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { buildApp } from './app';
import { createDeps, loadConfig } from './core';
import { seedStickers } from './seed';

const config = loadConfig();
const boot = createDeps(config);
await migrate(boot.db, { migrationsFolder: new URL('../drizzle', import.meta.url).pathname });
await seedStickers(boot.db);
await boot.pool.end();
boot.redis.disconnect();

const app = await buildApp(config);
await app.listen({ port: config.port, host: '0.0.0.0' });
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => void app.close().then(() => process.exit(0)));
