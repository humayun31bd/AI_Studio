import createNextIntlPlugin from 'next-intl/plugin';

try {
  process.loadEnvFile('../../.env');
} catch {
  /* root .env optional */
}
const withNextIntl = createNextIntlPlugin('./i18n/request.ts');

/** @type {import('next').NextConfig} */
const nextConfig = {
  transpilePackages: ['@ams/domain', '@ams/db', '@ams/ai', '@ams/channels'],
  serverExternalPackages: ['@prisma/client'],
  experimental: { serverActions: { bodySizeLimit: process.env.UPLOAD_MAX_MB ? `${process.env.UPLOAD_MAX_MB}mb` : '200mb' } },
};

export default withNextIntl(nextConfig);
