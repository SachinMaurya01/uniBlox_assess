export interface DatabaseConfig {
  url: string;
}

export interface RedisConfig {
  url: string;
  idempotencyLockTtlMs: number;
  cartLockTtlMs: number;
  lockAcquireTimeoutMs: number;
  idempotencyRecordTtlSeconds: number;
}

export interface AuthConfig {
  adminApiKey: string;
  swaggerUser: string;
  swaggerPassword: string;
  swaggerEnabled: boolean;
}

export interface RewardsConfig {
  everyNOrders: number;
  discountPercent: number;
}

export interface HttpConfig {
  bodyLimitBytes: number;
  corsOrigins: string[];
}

export interface AppConfiguration {
  nodeEnv: string;
  port: number;
  host: string;
  database: DatabaseConfig;
  redis: RedisConfig;
  auth: AuthConfig;
  rewards: RewardsConfig;
  http: HttpConfig;
}

const toInt = (value: string | undefined, fallback: number): number => {
  if (value === undefined || value === '') {
    return fallback;
  }
  const parsed = Number(value);
  return Number.isInteger(parsed) ? parsed : fallback;
};

const toList = (value: string | undefined): string[] =>
  (value ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);

export default (): AppConfiguration => ({
  nodeEnv: process.env.NODE_ENV ?? 'development',
  port: toInt(process.env.PORT, 3000),
  host: process.env.HOST ?? '0.0.0.0',
  database: {
    url: process.env.DATABASE_URL ?? '',
  },
  redis: {
    url: process.env.REDIS_URL ?? '',
    idempotencyLockTtlMs: toInt(process.env.IDEMPOTENCY_LOCK_TTL_MS, 30_000),
    cartLockTtlMs: toInt(process.env.CART_LOCK_TTL_MS, 15_000),
    lockAcquireTimeoutMs: toInt(process.env.LOCK_ACQUIRE_TIMEOUT_MS, 5_000),
    idempotencyRecordTtlSeconds: toInt(process.env.IDEMPOTENCY_RECORD_TTL_SECONDS, 86_400),
  },
  auth: {
    adminApiKey: process.env.ADMIN_API_KEY ?? '',
    swaggerUser: process.env.SWAGGER_USER ?? '',
    swaggerPassword: process.env.SWAGGER_PASSWORD ?? '',
    swaggerEnabled: (process.env.SWAGGER_ENABLED ?? 'true') === 'true',
  },
  rewards: {
    everyNOrders: toInt(process.env.REWARD_EVERY_N_ORDERS, 5),
    discountPercent: toInt(process.env.REWARD_DISCOUNT_PERCENT, 10),
  },
  http: {
    bodyLimitBytes: toInt(process.env.HTTP_BODY_LIMIT_BYTES, 1_048_576),
    corsOrigins: toList(process.env.CORS_ORIGINS),
  },
});
