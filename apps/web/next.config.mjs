import createNextIntlPlugin from 'next-intl/plugin';

try {
  process.loadEnvFile('../../.env');
} catch {
  /* root .env optional */
}
const withNextIntl = createNextIntlPlugin('./i18n/request.ts');

/** @type {import('next').NextConfig} */
const nextConfig = {
  transpilePackages: ['@ams/domain', '@ams/db', '@ams/ai'],
  serverExternalPackages: ['@prisma/client'],
};

export default withNextIntl(nextConfig);
