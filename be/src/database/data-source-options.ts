import { DataSourceOptions } from 'typeorm';

export const buildDataSourceOptions = (url: string): DataSourceOptions => ({
  type: 'postgres',
  url,
  entities: [
    `${__dirname}/entities/*.entity{.ts,.js}`,
  ],
  migrations: [`${__dirname}/migrations/*{.ts,.js}`],
  synchronize: false,
  migrationsRun: false,
  logging: false,
});
