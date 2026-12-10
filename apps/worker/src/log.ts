import pino from 'pino';
export const log = pino({ name: 'ams-worker', level: process.env.LOG_LEVEL ?? 'info' });
