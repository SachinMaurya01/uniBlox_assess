import Joi from 'joi';

export const validationSchema = Joi.object({
  NODE_ENV: Joi.string().valid('development', 'test', 'production').default('development'),
  PORT: Joi.number().integer().min(1).max(65535).default(3000),
  HOST: Joi.string().default('0.0.0.0'),
  DATABASE_URL: Joi.string()
    .uri({ scheme: ['postgres', 'postgresql'] })
    .required(),
  REDIS_URL: Joi.string()
    .uri({ scheme: ['redis', 'rediss'] })
    .required(),
  ADMIN_API_KEY: Joi.string().min(16).required(),
  SWAGGER_USER: Joi.string().min(1).required(),
  SWAGGER_PASSWORD: Joi.string().min(8).required(),
  REWARD_EVERY_N_ORDERS: Joi.number().integer().min(1).required(),
  REWARD_DISCOUNT_PERCENT: Joi.number().integer().min(1).max(100).required(),
  IDEMPOTENCY_LOCK_TTL_MS: Joi.number().integer().min(1000).default(30000),
  CART_LOCK_TTL_MS: Joi.number().integer().min(1000).default(15000),
  LOCK_ACQUIRE_TIMEOUT_MS: Joi.number().integer().min(100).default(5000),
  IDEMPOTENCY_RECORD_TTL_SECONDS: Joi.number().integer().min(60).default(86400),
  HTTP_BODY_LIMIT_BYTES: Joi.number().integer().min(1024).default(1048576),
  CORS_ORIGINS: Joi.string().allow('').optional(),
  SWAGGER_ENABLED: Joi.boolean().default(true),
});

export const validateEnv = (config: Record<string, unknown>): Record<string, unknown> => {
  const { error, value } = validationSchema.validate(config, {
    abortEarly: false,
    allowUnknown: true,
    convert: true,
  });

  if (error) {
    throw new Error(`Config validation error: ${error.message}`);
  }

  return value as Record<string, unknown>;
};
