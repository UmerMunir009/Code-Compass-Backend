import 'reflect-metadata';
import { config as loadEnv } from 'dotenv';
import { DataSource } from 'typeorm';
import { validateEnv } from '../config/env.validation';

loadEnv();
const env = validateEnv(process.env);

/** Used only by the TypeORM CLI (migrations). The running app uses AppModule's config. */
export default new DataSource({
  type: 'postgres',
  url: env.DATABASE_URL,
  ssl: env.DB_SSL,
  entities: [__dirname + '/../modules/**/*.entity.{ts,js}'],
  migrations: [__dirname + '/migrations/*.{ts,js}'],
  synchronize: false,
});
