/** Upstash credentials. Accepts Upstash's own names and this project's older ones. */
export function redisCredentials(
  env: Record<string, string | undefined> = process.env,
): { url: string; token: string } | null {
  const url = env.UPSTASH_REDIS_REST_URL || env.UPSTASH_REDIS_URL;
  const token = env.UPSTASH_REDIS_REST_TOKEN || env.UPSTASH_REDIS_TOKEN;
  return url && token ? { url, token } : null;
}
