// PM2 process file for the VPS (aistudio.arggbd.com -> nginx -> 127.0.0.1:3000)
module.exports = {
  apps: [
    {
      name: 'aistudio-web',
      cwd: './apps/web',
      script: 'node_modules/next/dist/bin/next',
      args: 'start -p 3000 -H 127.0.0.1',
      env: { NODE_ENV: 'production' },
      max_memory_restart: '800M',
    },
    {
      name: 'aistudio-worker',
      cwd: './apps/worker',
      script: 'src/index.ts',
      node_args: '--import tsx --env-file=../../.env',
      env: { NODE_ENV: 'production' },
      max_memory_restart: '500M',
    },
  ],
};
